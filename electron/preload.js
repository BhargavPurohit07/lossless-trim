const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openVideo: (filePath) => ipcRenderer.invoke('open-video', filePath),
  saveFile: (options) => ipcRenderer.invoke('save-file', options),
  trim: (options) => ipcRenderer.invoke('trim', options),
  onTrimProgress: (callback) => {
    const handler = (_, progress) => callback(progress);
    ipcRenderer.on('trim-progress', handler);
    return () => ipcRenderer.removeListener('trim-progress', handler);
  },
  onPreviewProgress: (callback) => {
    const handler = (_, progress) => callback(progress);
    ipcRenderer.on('preview-progress', handler);
    return () => ipcRenderer.removeListener('preview-progress', handler);
  },
});
