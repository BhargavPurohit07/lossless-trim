const path = require('path');
const fs = require('fs');
const { app } = require('electron');

function findBinary(name) {
  const isWin = process.platform === 'win32';
  const ext = isWin ? '.exe' : '';
  const binaryName = name + ext;

  if (app.isPackaged) {
    const bundled = path.join(process.resourcesPath, 'bin', binaryName);
    if (fs.existsSync(bundled)) return bundled;

    // ffprobe-static layout in older builds
    const arch = process.arch === 'arm64' ? 'arm64' : process.arch;
    const nested = path.join(process.resourcesPath, name, process.platform, arch, binaryName);
    if (fs.existsSync(nested)) return nested;
  }

  // Development: bundled bin/ folder or node_modules
  const devBundled = path.join(__dirname, '..', 'bin', binaryName);
  if (fs.existsSync(devBundled)) return devBundled;

  if (name === 'ffmpeg') {
    return require('ffmpeg-static');
  }
  return require('ffprobe-static').path;
}

module.exports = { findBinary };
