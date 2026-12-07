const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codexusDesktop', {
  platform: process.platform,
  saveFiles: (files) => ipcRenderer.invoke('codexus:save-files', files),
  shareFiles: (files) => ipcRenderer.invoke('codexus:share-files', files),
  openExternal: (url) => ipcRenderer.invoke('codexus:open-external', url)
});
