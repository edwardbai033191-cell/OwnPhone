const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ownPhone', {
  reloadPhone: () => ipcRenderer.invoke('reload-phone'),
  openPhone: () => ipcRenderer.invoke('open-phone'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  updateSettings: (settings) => ipcRenderer.invoke('update-settings', settings),
  setSettingsOpen: (isSettingsOpen) => ipcRenderer.invoke('set-settings-open', isSettingsOpen),
  onSmallWindowState: (callback) => {
    ipcRenderer.on('small-window-state', (_event, isSmallWindow) => callback(isSmallWindow));
  },
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  smallWindow: () => ipcRenderer.invoke('small-window'),
  closeWindow: () => ipcRenderer.invoke('close-window')
});
