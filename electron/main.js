const { app, BrowserWindow, ipcMain, dialog, protocol, net } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { findBinary } = require('./ffmpeg-path');

const isDev = process.env.NODE_ENV === 'development';

const UNSUPPORTED_CODECS = new Set(['hevc', 'h265', 'prores', 'dnxhd', 'dvvideo', 'mpeg2video', 'av1']);
const UNSUPPORTED_EXTENSIONS = new Set(['mov', 'mxf', 'mts', 'm2ts']);

let activePreviewPath = null;

function cleanupPreview() {
  if (activePreviewPath && fs.existsSync(activePreviewPath)) {
    fs.unlinkSync(activePreviewPath);
  }
  activePreviewPath = null;
}

function needsPreviewProxy(videoStream, filePath) {
  const codec = (videoStream?.codec_name || '').toLowerCase();
  const ext = path.extname(filePath).toLowerCase().slice(1);
  if (UNSUPPORTED_CODECS.has(codec)) return true;
  if (UNSUPPORTED_EXTENSIONS.has(ext) && codec !== 'h264') return true;
  return false;
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      bypassCSP: true,
      corsEnabled: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

function toMediaUrl(filePath) {
  return `media://video/?path=${encodeURIComponent(filePath)}`;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 720,
    minHeight: 560,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#0f0f0f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function runCommand(binary, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr += d; });

    proc.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || `Process exited with code ${code}`));
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to run ${path.basename(binary)}: ${err.message}`));
    });
  });
}

function probeVideo(filePath) {
  const ffprobe = findBinary('ffprobe');
  const args = [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ];
  return runCommand(ffprobe, args).then(({ stdout }) => JSON.parse(stdout));
}

function generatePreview(inputPath, duration, onProgress) {
  const ffmpeg = findBinary('ffmpeg');
  cleanupPreview();

  const previewPath = path.join(
    app.getPath('temp'),
    `lossless-trim-preview-${Date.now()}.mp4`,
  );
  activePreviewPath = previewPath;

  const videoEncoder = process.platform === 'darwin'
    ? ['-c:v', 'h264_videotoolbox', '-b:v', '4M']
    : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28'];

  const args = [
    '-hide_banner',
    '-i', inputPath,
    '-vf', 'scale=min(1280\\,iw):-2',
    ...videoEncoder,
    '-c:a', 'aac',
    '-b:a', '128k',
    '-movflags', '+faststart',
    '-y',
    previewPath,
  ];

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';

    proc.stderr.on('data', (d) => {
      stderr += d;
      const match = d.toString().match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
      if (match && onProgress && duration > 0) {
        const h = parseInt(match[1], 10);
        const m = parseInt(match[2], 10);
        const s = parseFloat(match[3]);
        const current = h * 3600 + m * 60 + s;
        onProgress(Math.min(current / duration, 1));
      }
    });

    proc.on('close', (code) => {
      if (code === 0) resolve(previewPath);
      else reject(new Error(stderr.trim() || `Preview generation failed (code ${code})`));
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to generate preview: ${err.message}`));
    });
  });
}

function parseFfmpegError(stderr) {
  const lines = stderr.trim().split('\n');
  const errorLine = [...lines].reverse().find((line) => (
    /error|invalid|could not|unsupported/i.test(line)
  ));
  return errorLine?.trim() || 'Export failed. Try saving with the same file extension as the original (.mov).';
}

function trimVideo(inputPath, outputPath, startSec, endSec, onProgress) {
  const ffmpeg = findBinary('ffmpeg');
  const duration = endSec - startSec;
  const isMp4 = outputPath.toLowerCase().endsWith('.mp4');

  // Only copy video + audio. iPhone MOVs include metadata data streams (mebx)
  // that cannot be muxed into MP4 and cause "codec not currently supported in container".
  const args = [
    '-hide_banner',
    '-ss', String(startSec),
    '-i', inputPath,
    '-t', String(duration),
    '-map', '0:v:0',
    '-map', '0:a?',
    '-c', 'copy',
    '-avoid_negative_ts', 'make_zero',
    '-map_metadata', '0',
    '-y',
    outputPath,
  ];

  if (isMp4) {
    args.splice(args.length - 2, 0, '-movflags', '+faststart');
  }

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, args, { windowsHide: true });
    let stderr = '';

    proc.stderr.on('data', (d) => {
      stderr += d;
      const match = d.toString().match(/time=(\d{2}):(\d{2}):(\d{2}\.\d{2})/);
      if (match && onProgress) {
        const h = parseInt(match[1], 10);
        const m = parseInt(match[2], 10);
        const s = parseFloat(match[3]);
        const current = h * 3600 + m * 60 + s;
        onProgress(Math.min(current / duration, 1));
      }
    });

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath);
      else reject(new Error(parseFfmpegError(stderr)));
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to run ffmpeg: ${err.message}`));
    });
  });
}

async function loadVideoFile(filePath, onPreviewProgress) {
  const stats = fs.statSync(filePath);
  const probe = await probeVideo(filePath);
  const videoStream = probe.streams.find((s) => s.codec_type === 'video');
  const duration = parseFloat(probe.format.duration) || 0;

  const ext = path.extname(filePath).toLowerCase() || '.mp4';

  const info = {
    path: filePath,
    name: path.basename(filePath),
    extension: ext,
    size: stats.size,
    duration,
    width: videoStream?.width || 0,
    height: videoStream?.height || 0,
    codec: videoStream?.codec_name || 'unknown',
    bitrate: parseInt(probe.format.bit_rate, 10) || 0,
    mediaUrl: toMediaUrl(filePath),
    isPreview: false,
  };

  if (needsPreviewProxy(videoStream, filePath)) {
    const previewPath = await generatePreview(filePath, duration, onPreviewProgress);
    info.mediaUrl = toMediaUrl(previewPath);
    info.isPreview = true;
  }

  return info;
}

ipcMain.handle('open-video', async (event, filePath) => {
  cleanupPreview();

  let selectedPath = filePath;

  if (!selectedPath) {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'Video', extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v', 'ts', 'flv', 'wmv'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    selectedPath = result.filePaths[0];
  }

  const win = BrowserWindow.fromWebContents(event.sender);

  try {
    return await loadVideoFile(selectedPath, (progress) => {
      win?.webContents.send('preview-progress', progress);
    });
  } catch (err) {
    return {
      path: selectedPath,
      name: path.basename(selectedPath),
      error: err.message,
    };
  }
});

ipcMain.handle('save-file', async (_, { defaultName, extension }) => {
  const ext = (extension || '.mp4').replace(/^\./, '');
  const result = await dialog.showSaveDialog({
    defaultPath: defaultName,
    filters: [
      { name: ext.toUpperCase(), extensions: [ext] },
      { name: 'MP4', extensions: ['mp4'] },
      { name: 'MOV', extensions: ['mov'] },
      { name: 'MKV', extensions: ['mkv'] },
    ],
  });
  return result.canceled ? null : result.filePath;
});

ipcMain.handle('trim', async (event, { inputPath, outputPath, startSec, endSec }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return trimVideo(inputPath, outputPath, startSec, endSec, (progress) => {
    win?.webContents.send('trim-progress', progress);
  });
});

app.whenReady().then(async () => {
  protocol.handle('media', (request) => {
    const url = new URL(request.url);
    const filePath = decodeURIComponent(url.searchParams.get('path') || '');
    if (!filePath || !fs.existsSync(filePath)) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  createWindow();
});

app.on('window-all-closed', () => {
  cleanupPreview();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', cleanupPreview);

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
