const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  searchOsm: (args) => ipcRenderer.invoke('search:osm', args),
  packStatus: (args) => ipcRenderer.invoke('search:packStatus', args),
  prefetch: (args) => ipcRenderer.invoke('search:prefetch', args),
  searchGoogle: (args) => ipcRenderer.invoke('search:google', args),
  onProgress: (fn) => {
    const h = (_e, p) => fn(p);
    ipcRenderer.on('search:progress', h);
    return () => ipcRenderer.removeListener('search:progress', h);
  },
  geocode: (q) => ipcRenderer.invoke('geo:search', q),
  ipLocate: () => ipcRenderer.invoke('geo:ip'),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  exportCsv: (filename, csv) => ipcRenderer.invoke('export:csv', { filename, csv }),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
});
