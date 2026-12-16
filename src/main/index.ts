import path from 'node:path'
import { app, BrowserWindow, protocol, session } from 'electron'
import { AssetService } from './assets'
import { CatalogService } from './catalog/service'
import { Db } from './db'
import { registerIpc } from './ipc'
import { PackInstaller } from './pack/installer'
import type { AppEvent } from '../shared/types'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'dota-asset',
    privileges: { standard: true, secure: true, supportFetchAPI: true, bypassCSP: true, stream: true }
  }
])

let mainWindow: BrowserWindow | null = null
let db: Db | null = null
let catalog: CatalogService | null = null
let assets: AssetService | null = null
let installer: PackInstaller | null = null

function broadcast(event: AppEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('app:event', event)
  }
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 760,
    show: false,
    frame: false,
    backgroundColor: '#07080b',
    title: 'Dota Customizer',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  mainWindow = win
  win.setMenu(null)
  win.once('ready-to-show', () => {
    win.show()
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file://')) return
    event.preventDefault()
  })

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.dotacustomizer.app')
    const dataDir = process.env.DOTA_CUSTOMIZER_DATA_DIR
      ? path.resolve(process.env.DOTA_CUSTOMIZER_DATA_DIR)
      : app.getPath('userData')

    db = new Db(path.join(dataDir, 'dota-customizer.db'))
    catalog = new CatalogService({
      dataDir,
      db,
      emit: broadcast,
      overrideDir: process.env.DOTA_CUSTOMIZER_GAME_DIR || null
    })
    assets = new AssetService(catalog)
    installer = new PackInstaller({ dataDir, db, catalog, emit: broadcast })

    const recoveryNotes = installer.recoverPending()
    for (const note of recoveryNotes) db.addHistory('recover', 'info', note)

    const currentAssets = assets
    protocol.handle('dota-asset', (request) => currentAssets.handle(request))
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

    registerIpc({ db, catalog, assets, installer })
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    try { catalog?.closeArchive() } catch { /* ignore */ }
    try { db?.close() } catch { /* ignore */ }
  })
}
