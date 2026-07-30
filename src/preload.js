const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  closeWindow: () => ipcRenderer.invoke('window:close'),
  openTextFile: () => ipcRenderer.invoke('file:open-text'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  onMaximizedState: (callback) => {
    ipcRenderer.on('window:maximized-state', (_event, isMaximized) => callback(isMaximized));
  },
  onOpenUrlInTab: (callback) => {
    ipcRenderer.on('open-url-in-tab', (_event, url) => callback(url));
  },
  refreshCaptureProtection: () => ipcRenderer.send('capture:refresh'),
  saveTextFile: (file) => ipcRenderer.invoke('file:save-text', file)
});
