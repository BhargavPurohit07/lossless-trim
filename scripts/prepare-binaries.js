const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const target = process.argv[2] || process.platform;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
  if (process.platform !== 'win32' && !dest.endsWith('.exe')) {
    fs.chmodSync(dest, 0o755);
  }
}

const binDir = path.join(root, 'bin');

function copyFfprobe(platform, arch = 'x64') {
  const name = platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  const src = path.join(root, 'node_modules/ffprobe-static/bin', platform, arch, name);
  if (!fs.existsSync(src)) {
    throw new Error(`ffprobe not found for ${platform}/${arch}: ${src}`);
  }
  copyFile(src, path.join(binDir, name));
  console.log(`Copied ffprobe for ${platform}/${arch}`);
}

function copyDevFfmpeg(platform) {
  const name = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const src = require('ffmpeg-static');
  copyFile(src, path.join(binDir, name));
  console.log(`Copied ffmpeg for ${platform}`);
}

function downloadWinFfmpeg() {
  const dest = path.join(binDir, 'ffmpeg.exe');
  if (fs.existsSync(dest)) {
    console.log('Windows ffmpeg already present');
    return;
  }

  const tmpDir = path.join(root, '.tmp-ffmpeg');
  ensureDir(tmpDir);

  try {
    execSync('npm pack @ffmpeg-installer/win32-x64 --pack-destination .tmp-ffmpeg', {
      cwd: root,
      stdio: 'inherit',
    });

    const tarball = fs.readdirSync(tmpDir).find((f) => f.endsWith('.tgz'));
    if (!tarball) throw new Error('Failed to download @ffmpeg-installer/win32-x64');

    execSync(`tar -xzf "${path.join(tmpDir, tarball)}" -C "${tmpDir}"`, { cwd: root });
    const src = path.join(tmpDir, 'package', 'ffmpeg.exe');
    if (!fs.existsSync(src)) throw new Error('ffmpeg.exe missing from downloaded package');

    copyFile(src, dest);
    console.log('Downloaded Windows ffmpeg.exe');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (target === 'win32') {
  fs.rmSync(binDir, { recursive: true, force: true });
  downloadWinFfmpeg();
  copyFfprobe('win32');
} else if (target === 'darwin') {
  fs.rmSync(binDir, { recursive: true, force: true });
  copyDevFfmpeg('darwin');
  copyFfprobe('darwin', process.arch === 'arm64' ? 'arm64' : 'x64');
} else if (target === 'linux') {
  fs.rmSync(binDir, { recursive: true, force: true });
  copyDevFfmpeg('linux');
  copyFfprobe('linux');
} else {
  console.error(`Unsupported target platform: ${target}`);
  process.exit(1);
}
