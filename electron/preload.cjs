// Exposes a narrow, typed file API to the app (see src/store/fileSave.ts DesktopBridge).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  defaultSavePath: () => ipcRenderer.invoke('desktop:defaultSavePath'),
  readFile: (p) => ipcRenderer.invoke('desktop:readFile', p),
  writeFile: (p, text) => ipcRenderer.invoke('desktop:writeFile', p, text),
  chooseSavePath: (name) => ipcRenderer.invoke('desktop:chooseSavePath', name),
  chooseOpenPath: () => ipcRenderer.invoke('desktop:chooseOpenPath'),
  saveAs: (name, text) => ipcRenderer.invoke('desktop:saveAs', name, text),
  saveAsBytes: (name, bytes) => ipcRenderer.invoke('desktop:saveAsBytes', name, bytes),
  showInFolder: (p) => ipcRenderer.invoke('desktop:showInFolder', p),
  version: () => ipcRenderer.invoke('desktop:version'),
  updateState: () => ipcRenderer.invoke('desktop:updateState'),
  checkForUpdates: () => ipcRenderer.invoke('desktop:checkForUpdates'),
  installUpdate: () => ipcRenderer.invoke('desktop:installUpdate'),
  postponeUpdate: () => ipcRenderer.invoke('desktop:postponeUpdate'),
  setAutoUpdate: (on) => ipcRenderer.invoke('desktop:setAutoUpdate', on),
  onUpdate: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('desktop:update', h);
    return () => ipcRenderer.removeListener('desktop:update', h);
  },
});
