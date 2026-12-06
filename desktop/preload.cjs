const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codexusDesktop', {
  platform: process.platform,
  saveFile: (name, bytes) => ipcRenderer.invoke('codexus:save-file', name, bytes),
  openExternal: (url) => ipcRenderer.invoke('codexus:open-external', url)
});
