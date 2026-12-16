import { BrowserWindow, ipcMain, shell } from 'electron'
import type { AssetService } from './assets'
import type { CatalogService } from './catalog/service'
import type { Db } from './db'
import type { PackInstaller } from './pack/installer'
import { CATEGORY_BY_ID } from '../shared/categories'
import { resolveModFolder } from './game/detect'
import type {
  AppSettings,
  Bootstrap,
  CategoryId,
  DotaApi,
  FavoriteKind,
  ModFolderChoice,
  PackConfigDraft,
  PackSelection,
  WindowAction
} from '../shared/types'

export interface IpcContext {
  db: Db
  catalog: CatalogService
  assets: AssetService
  installer: PackInstaller
}

const CATEGORY_IDS = new Set(Object.keys(CATEGORY_BY_ID))

function asString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Некорректный аргумент: ${name}`)
  return value
}

function validateDraft(raw: unknown): PackConfigDraft {
  if (!raw || typeof raw !== 'object') throw new Error('Некорректная конфигурация')
  const draft = raw as Partial<PackConfigDraft>
  if (typeof draft.category !== 'string' || !CATEGORY_IDS.has(draft.category)) throw new Error('Неизвестная категория конфигурации')
  if (typeof draft.targetId !== 'string' || !/^[a-z0-9_]+$/i.test(draft.targetId)) throw new Error('Некорректный идентификатор объекта')
  if (typeof draft.title !== 'string' || !draft.title.trim()) throw new Error('Не указано название конфигурации')
  if (!Array.isArray(draft.selections) || draft.selections.length === 0) throw new Error('Конфигурация не содержит выбранных предметов')
  if (draft.selections.length > 64) throw new Error('Слишком много выбранных предметов')
  const selections: PackSelection[] = draft.selections.map((rawSel) => {
    const s = rawSel as Partial<PackSelection>
    if (!s || typeof s.itemId !== 'string' || !/^[0-9]+$/.test(s.itemId)) throw new Error('Некорректный идентификатор предмета')
    return {
      slot: typeof s.slot === 'string' ? s.slot : undefined,
      slotLabel: typeof s.slotLabel === 'string' ? s.slotLabel : undefined,
      itemId: s.itemId,
      itemName: typeof s.itemName === 'string' ? s.itemName : `Item ${s.itemId}`,
      imageUrl: typeof s.imageUrl === 'string' ? s.imageUrl : '',
      support: s.support === 'full' || s.support === 'partial' || s.support === 'none' ? s.support : undefined
    }
  })
  return {
    category: draft.category as CategoryId,
    targetId: draft.targetId,
    title: draft.title.trim().slice(0, 120),
    subtitle: typeof draft.subtitle === 'string' ? draft.subtitle.slice(0, 240) : '',
    imageUrl: typeof draft.imageUrl === 'string' ? draft.imageUrl : '',
    selections
  }
}

export function registerIpc(ctx: IpcContext): void {
  const { db, catalog, assets, installer } = ctx

  const initializeFlow = async (force: boolean): Promise<Bootstrap> => {
    await catalog.initialize(force)
    const data = catalog.data
    if (!data) {
      catalog.rebuiltOnLastInit = false
      return catalog.getBootstrap(null)
    }
    if (force) assets.clear()
    const previousStamp = catalog.previousStamp
    if (catalog.rebuiltOnLastInit && previousStamp && previousStamp !== data.stamp) {
      assets.clear()
      const res = await installer.reconcileUpdate(catalog.previousVersion || data.gameVersion, true)
      return res.bootstrap
    }
    catalog.rebuiltOnLastInit = false
    return catalog.getBootstrap(null)
  }

  ipcMain.handle('app:initialize', () => initializeFlow(false))
  ipcMain.handle('app:rescan', () => initializeFlow(true))

  ipcMain.handle('game:checkUpdates', async () => {
    const result = await installer.checkUpdates()
    return result
  })

  ipcMain.handle('catalog:hero', (_e, heroId: unknown) => catalog.getHeroDetail(asString(heroId, 'heroId')))
  ipcMain.handle('catalog:category', (_e, categoryId: unknown) => {
    const id = asString(categoryId, 'categoryId') as CategoryId
    if (!CATEGORY_IDS.has(id)) throw new Error('Неизвестная категория')
    return catalog.getCategoryDetail(id)
  })

  ipcMain.handle('favorites:toggle', (_e, kind: unknown, id: unknown) => {
    if (kind !== 'hero' && kind !== 'item') throw new Error('Неизвестный тип избранного')
    const favorite = catalog.toggleFavorite(kind as FavoriteKind, asString(id, 'id'))
    return { favorite }
  })
  ipcMain.handle('favorites:get', () => catalog.getFavorites())

  ipcMain.handle('pack:state', () => {
    const configs = db.listConfigs()
    return { configs, installed: db.getInstalled(), count: configs.length }
  })
  ipcMain.handle('pack:save', (_e, raw: unknown) => {
    const draft = validateDraft(raw)
    return catalog.saveConfig(draft)
  })
  ipcMain.handle('pack:delete', (_e, id: unknown) => db.deleteConfig(asString(id, 'id')))
  ipcMain.handle('pack:load', () => installer.install())
  ipcMain.handle('pack:restore', () => installer.restore())
  ipcMain.handle('pack:cleanup', () => installer.cleanupPaks())

  ipcMain.handle('settings:update', (_e, rawPatch: unknown) => {
    const patch = (rawPatch && typeof rawPatch === 'object' ? rawPatch : {}) as Partial<AppSettings>
    if (patch.modFolder !== undefined) {
      const allowed: ModFolderChoice[] = ['auto', 'russian', 'koreana', 'schinese']
      if (!allowed.includes(patch.modFolder)) throw new Error('Некорректный выбор языковой папки')
      const installed = db.getInstalled()
      if (installed) {
        const detect = catalog.refreshDetection()
        const currentChoice = db.getSettings().modFolder
        const before = resolveModFolder(detect.info.audioLanguage, currentChoice).suffix
        const after = resolveModFolder(detect.info.audioLanguage, patch.modFolder).suffix
        if (before !== after) {
          throw new Error('Пак установлен. Сначала восстановите оригиналы Dota 2, затем меняйте языковую папку.')
        }
      }
    }
    db.updateSettings(patch)
    catalog.refreshDetection()
    return catalog.getBootstrap(catalog.lastUpdateReport)
  })

  ipcMain.handle('shell:openPath', async (_e, target: unknown) => {
    const info = catalog.refreshDetection().info
    let folder: string | null = null
    if (target === 'game') folder = info.gameDir
    else if (target === 'mods') folder = info.modFolderPath
    else if (target === 'data') folder = catalog.dataDir
    if (!folder) throw new Error('Папка ещё не определена')
    const error = await shell.openPath(folder)
    if (error) throw new Error(error)
    return folder
  })

  ipcMain.on('window:control', (event, action: WindowAction) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') win.close()
  })
}

export type RegisteredApi = DotaApi
