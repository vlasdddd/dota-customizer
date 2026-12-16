import { contextBridge, ipcRenderer } from 'electron'
import type { AppEvent, DotaApi, WindowAction } from '../shared/types'

const api: DotaApi = {
  initialize: () => ipcRenderer.invoke('app:initialize'),
  rescan: () => ipcRenderer.invoke('app:rescan'),
  checkUpdates: () => ipcRenderer.invoke('game:checkUpdates'),
  onEvent: (listener) => {
    const handler = (_event: unknown, payload: AppEvent): void => listener(payload)
    ipcRenderer.on('app:event', handler)
    return () => ipcRenderer.removeListener('app:event', handler)
  },
  getHero: (heroId) => ipcRenderer.invoke('catalog:hero', heroId),
  getCategory: (categoryId) => ipcRenderer.invoke('catalog:category', categoryId),
  toggleFavorite: (kind, id) => ipcRenderer.invoke('favorites:toggle', kind, id),
  getFavorites: () => ipcRenderer.invoke('favorites:get'),
  saveConfig: (draft) => ipcRenderer.invoke('pack:save', draft),
  deleteConfig: (id) => ipcRenderer.invoke('pack:delete', id),
  getPackState: () => ipcRenderer.invoke('pack:state'),
  loadPack: () => ipcRenderer.invoke('pack:load'),
  restorePack: () => ipcRenderer.invoke('pack:restore'),
  cleanupPaks: () => ipcRenderer.invoke('pack:cleanup'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  windowControl: (action: WindowAction) => ipcRenderer.send('window:control', action),
  openPath: (target) => ipcRenderer.invoke('shell:openPath', target)
}

contextBridge.exposeInMainWorld('dota', api)
