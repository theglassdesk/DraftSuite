const { contextBridge, ipcRenderer } = require('electron');

// Expose safe, selected Electron APIs to the renderer process
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,

  // App & System info
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  getPlatformInfo: () => ipcRenderer.invoke('app:getPlatformInfo'),

  // Native File Dialogs & Filesystem operations
  showOpenDialog: (options) => ipcRenderer.invoke('dialog:openFile', options),
  showSaveDialog: (options) => ipcRenderer.invoke('dialog:saveFile', options),
  showMessageBox: (options) => ipcRenderer.invoke('dialog:showMessageBox', options),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, data) => ipcRenderer.invoke('fs:writeFile', filePath, data),

  // Shell operations
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  showItemInFolder: (fullPath) => ipcRenderer.invoke('shell:showItemInFolder', fullPath),

  // Native Desktop App State Persistence
  loadAppState: () => ipcRenderer.invoke('app:loadState'),
  saveAppState: (state) => ipcRenderer.invoke('app:saveState', state),

  // Window Controls (useful for custom titlebars or borderless windows)
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  moveToNextDisplay: () => ipcRenderer.invoke('window:moveToNextDisplay'),
  getDisplays: () => ipcRenderer.invoke('window:getDisplays'),

  // Event Listeners from Main Process
  onMenuAction: (callback) => {
    const subscription = (_event, action, data) => callback(action, data);
    ipcRenderer.on('menu:action', subscription);
    return () => ipcRenderer.removeListener('menu:action', subscription);
  },
  onDisplaysChanged: (callback) => {
    const subscription = () => callback();
    ipcRenderer.on('displays:changed', subscription);
    return () => ipcRenderer.removeListener('displays:changed', subscription);
  }
});
