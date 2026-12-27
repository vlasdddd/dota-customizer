import fs from 'node:fs'
import path from 'node:path'
import type { Db } from '../db'
import {
  detectGame,
  gameBuildStamp,
  listModPaks,
  dotaIsRunning,
  type DetectResult
} from '../game/detect'
import { VpkArchive } from '../game/vpk'
import { CATEGORY_BY_ID, CATEGORY_DEFS, itemImageUrl } from '../../shared/categories'
import {
  DISCLAIMER,
  type AppEvent,
  type Bootstrap,
  type CategoryDetail,
  type CategoryId,
  type CategoryMeta,
  type FavoritesPayload,
  type GameInfo,
  type HeroDetail,
  type HeroSummary,
  type ItemSummary,
  type PackConfig,
  type UpdateReport
} from '../../shared/types'
import {
  buildCatalog,
  evaluateCategoryItemSupport,
  evaluateHeroItemSupport,
  heroSummaryFrom,
  makeItemSummary
} from './build'
import { CATALOG_SCHEMA_VERSION, type CatalogData, type CatalogHero, type CatalogItem } from './types'

interface CacheEnvelope {
  schemaVersion: number
  stamp: string
  data: CatalogData
}

/** До трёх самых статусных предметов категории с готовыми иконками — для обложки раздела. */
export function selectCategoryPreviewItems(data: CatalogData, categoryId: CategoryId): CatalogItem[] {
  if (categoryId === 'heroes') return []
  const ids = data.categories[categoryId]?.itemIds ?? []
  const weight: Record<string, number> = {
    immortal: 10, arcana: 9, ancient: 8, legendary: 7, mythical: 6, rare: 5,
    unusual: 5, seasonal: 4, uncommon: 3, common: 2, standard: 2, base: 1, valentine: 4
  }
  const withImage = ids
    .map((id) => data.items[id])
    .filter((item): item is CatalogItem => Boolean(item?.imageInventory))
  const ordered = [...withImage].sort((a, b) =>
    (weight[b.rarity] ?? 0) - (weight[a.rarity] ?? 0) || a.name.localeCompare(b.name, 'ru'))
  const picked = ordered.slice(0, 3)
  if (picked.length < 3) {
    for (const item of withImage) {
      if (picked.length >= 3) break
      if (!picked.includes(item)) picked.push(item)
    }
  }
  return picked
}

export class CatalogService {
  readonly dataDir: string
  readonly db: Db
  private readonly emit: (event: AppEvent) => void
  private readonly overrideDir: string | null
  archive: VpkArchive | null = null
  data: CatalogData | null = null
  gameInfo!: GameInfo
  detect: DetectResult | null = null
  lastUpdateReport: UpdateReport | null = null
  loadedFromCache = false
  rebuiltOnLastInit = false
  previousStamp: string | null = null
  previousVersion: string | null = null
  private syncing: Promise<void> | null = null

  constructor(opts: { dataDir: string; db: Db; emit: (event: AppEvent) => void; overrideDir?: string | null }) {
    this.dataDir = opts.dataDir
    this.db = opts.db
    this.emit = opts.emit
    this.overrideDir = opts.overrideDir ?? null
    this.gameInfo = this.detectOnly().info
  }

  private get cacheFile(): string {
    return path.join(this.dataDir, 'cache', 'catalog.json')
  }

  private detectOnly(): DetectResult {
    return detectGame(this.overrideDir, this.db.getSettings().modFolder)
  }

  private stampFor(detect: DetectResult, archive: VpkArchive | null): string {
    // Язык озвучки намеренно не входит в отпечаток: каталог от него не зависит,
    // а переключение AudioLanguage при установке/восстановлении не должно выглядеть обновлением игры.
    return `${gameBuildStamp(detect.steam)}|${archive?.indexHash ?? 'no-index'}`
  }

  /** Отпечаток текущей сборки на диске — сравнивается с отпечатком загруженного каталога. */
  currentStamp(): string | null {
    if (!this.detect) return null
    return this.stampFor(this.detect, this.archive)
  }

  /** Изменился ли файл индекса pak01_dir.vpk после открытия архива. */
  archiveIsStale(): boolean {
    if (!this.archive) return false
    try {
      const stat = fs.statSync(this.archive.dirPath)
      return stat.size !== this.archive.dirFileSize || stat.mtimeMs !== this.archive.dirMtimeMs
    } catch {
      return true
    }
  }

  /** Перечитывает сведения об игре и папке модов; VPK-индекс не трогает. */
  refreshDetection(): DetectResult {
    const detect = this.detectOnly()
    if (detect.installDir && this.archive) {
      detect.info.indexHash = this.archive.indexHash
      detect.info.indexEntries = this.archive.size
    }
    detect.info.dotaRunning = dotaIsRunning()
    detect.info.modFolderFiles = listModPaks(detect.info.modFolderPath)
    this.detect = detect
    this.gameInfo = detect.info
    return detect
  }

  /** Загружает каталог из кэша или собирает его из установленной игры. */
  async initialize(force = false): Promise<void> {
    if (this.syncing) return this.syncing
    this.syncing = this.loadOrSync(force).finally(() => { this.syncing = null })
    return this.syncing
  }

  private async loadOrSync(force: boolean): Promise<void> {
    const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
    this.emit({ type: 'sync:progress', phase: 'detect', message: 'Поиск установленной Dota 2…', percent: 3 })
    await tick()
    const detect = this.refreshDetection()
    if (!detect.installDir) {
      this.closeArchive()
      this.data = null
      return
    }
    const indexPath = path.join(detect.info.gameDir!, 'pak01_dir.vpk')
    if (this.archive && (this.archive.dirPath.toLowerCase() !== indexPath.toLowerCase() || this.archiveIsStale())) {
      // Dota обновилась, пока приложение было открыто: переоткрываем индекс и тома
      this.closeArchive()
    }
    if (!this.archive) {
      this.emit({ type: 'sync:progress', phase: 'index', message: 'Чтение индекса pak01_dir.vpk…', percent: 5 })
      await tick()
      this.archive = new VpkArchive(path.join(detect.info.gameDir!, 'pak01_dir.vpk'))
      detect.info.indexHash = this.archive.indexHash
      detect.info.indexEntries = this.archive.size
    }
    const stamp = this.stampFor(detect, this.archive)

    if (!force) {
      const cached = this.readCache()
      if (cached && cached.schemaVersion === CATALOG_SCHEMA_VERSION && cached.stamp === stamp && cached.data.indexHash === this.archive.indexHash) {
        this.data = cached.data
        this.loadedFromCache = true
        this.emit({ type: 'sync:progress', phase: 'cache', message: 'Каталог загружен из кэша', percent: 100 })
        this.emit({ type: 'catalog:updated', catalog: this.catalogState()! })
        return
      }
    }

    this.emit({ type: 'sync:progress', phase: 'items', message: 'Анализ ресурсов Dota 2…', percent: 12 })
    await tick()
    this.previousStamp = this.db.getMeta('catalogStamp')
    this.previousVersion = this.db.getMeta('lastGameVersion')
    this.rebuiltOnLastInit = true
    const data = buildCatalog({
      archive: this.archive,
      gameVersion: detect.steam?.clientVersion || 'unknown',
      stamp,
      onProgress: (phase, message, percent) => this.emit({ type: 'sync:progress', phase, message, percent })
    })
    this.data = data
    this.loadedFromCache = false
    this.writeCache({ schemaVersion: CATALOG_SCHEMA_VERSION, stamp, data })
    this.db.setMeta('catalogStamp', stamp)
    this.db.setMeta('catalogBuiltAt', String(data.builtAt))
    this.db.setMeta('lastGameVersion', data.gameVersion)
    this.db.setMeta('lastSync', String(Date.now()))
    this.emit({ type: 'catalog:updated', catalog: this.catalogState()! })
  }

  private readCache(): CacheEnvelope | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) as CacheEnvelope
      if (!parsed || typeof parsed !== 'object' || !parsed.data) return null
      return parsed
    } catch {
      return null
    }
  }

  private writeCache(envelope: CacheEnvelope): void {
    fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true })
    const tmp = `${this.cacheFile}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(envelope))
    fs.renameSync(tmp, this.cacheFile)
  }

  closeArchive(): void {
    if (this.archive) {
      this.archive.close()
      this.archive = null
    }
  }

  cacheSizeBytes(): number {
    try {
      return fs.statSync(this.cacheFile).size
    } catch {
      return 0
    }
  }

  clearCache(): void {
    for (const file of [this.cacheFile, `${this.cacheFile}-wal`, `${this.cacheFile}-shm`]) {
      try { if (fs.existsSync(file)) fs.unlinkSync(file) } catch { /* кэш пересоберётся */ }
    }
  }

  catalogState(): Bootstrap['catalog'] {
    if (!this.data) return null
    return {
      builtAt: this.data.builtAt,
      gameVersion: this.data.gameVersion,
      stamp: this.data.stamp,
      itemCount: Object.keys(this.data.items).length,
      heroCount: this.data.heroOrder.length
    }
  }

  requireData(): { data: CatalogData; archive: VpkArchive } {
    if (!this.data || !this.archive) throw new Error('Каталог Dota 2 ещё не готов. Проверьте путь к игре в настройках.')
    return { data: this.data, archive: this.archive }
  }

  heroSummary(hero: CatalogHero): HeroSummary {
    return heroSummaryFrom(hero)
  }

  allHeroes(): HeroSummary[] {
    if (!this.data) return []
    return this.data.heroOrder.map((id) => heroSummaryFrom(this.data!.heroes[id])).filter(Boolean)
  }

  /** Обложки для карточки категории: до трёх самых статусных предметов с иконками. */
  private categoryPreviews(categoryId: CategoryId): string[] {
    if (!this.data) return []
    return selectCategoryPreviewItems(this.data, categoryId).map((item) => itemImageUrl(item.id))
  }

  private categoryMeta(categoryId: CategoryId): CategoryMeta {
    const base = this.data!.categories[categoryId].meta
    return { ...base, previewUrls: this.categoryPreviews(categoryId) }
  }

  categories(): CategoryMeta[] {
    if (!this.data) {
      return CATEGORY_DEFS.map((d) => ({ ...d, count: 0, previewUrls: [] }))
    }
    return (Object.keys(CATEGORY_BY_ID) as CategoryId[]).map((id) => this.categoryMeta(id))
  }

  getBootstrap(updateReport: UpdateReport | null = this.lastUpdateReport): Bootstrap {
    const detect = this.refreshDetection()
    const fav = this.db.favoriteIds()
    const configs = this.db.listConfigs()
    return {
      game: detect.info,
      categories: this.categories(),
      heroes: this.allHeroes(),
      favorites: fav,
      pack: { configs, installed: this.db.getInstalled(), count: configs.length },
      catalog: this.catalogState(),
      updateReport,
      settings: this.db.getSettings(),
      disclaimer: DISCLAIMER,
      paths: { dataDir: this.dataDir, dbFile: this.db.filePath, cacheFile: this.cacheFile },
      history: this.db.listHistory(10)
    }
  }

  getHeroDetail(heroId: string): HeroDetail {
    const { data, archive } = this.requireData()
    const hero = data.heroes[heroId]
    if (!hero) throw new Error(`Герой ${heroId} не найден в каталоге`)
    const summary = heroSummaryFrom(hero)
    const slots = hero.slots.map((slot) => {
      const items: ItemSummary[] = []
      for (const itemId of slot.itemIds) {
        const item = data.items[itemId]
        if (!item) continue
        const ev = evaluateHeroItemSupport(archive, hero, slot, item, data.unitModels)
        const note = ev.level === 'full'
          ? slot.id.startsWith('summon') ? 'Модель призыва подключается в игру' : 'Модель и эффекты подключаются в игру'
          : ev.level === 'partial' ? ev.notes.join(' · ') : ev.notes[0] || 'Файловая установка недоступна'
        items.push(makeItemSummary(item, {
          installable: ev.level,
          supportNote: note,
          slot: slot.id,
          slotLabel: slot.label,
          heroId: hero.id,
          heroName: hero.name
        }))
      }
      return {
        id: slot.id,
        label: slot.label,
        icon: slot.icon,
        isPersona: slot.isPersona,
        defaultItemId: slot.defaultItemId,
        defaultItemName: slot.defaultItemName,
        items
      }
    })
    return { ...summary, slots }
  }

  private categoryContext(item: CatalogItem, category: CategoryId): Partial<ItemSummary> {
    const data = this.data!
    let heroId: string | undefined
    let heroName: string | undefined
    let slotLabel: string | undefined
    for (const hid of item.heroIds) {
      const hero = data.heroes[hid]
      if (!hero) continue
      const slot = hero.slots.find((s) => s.id === item.slot)
      if (slot) {
        heroId = hero.id
        heroName = hero.name
        slotLabel = slot.label
        break
      }
    }
    const typeLabel = item.prefab === 'loading_screen'
      ? 'Экран загрузки'
      : item.prefab === 'emblem'
        ? 'Эмблема · эффект атаки'
        : item.itemType
    return {
      categoryId: category,
      heroId,
      heroName,
      slot: item.slot || undefined,
      slotLabel,
      sourceLabel: heroName ? `${heroName} · ${slotLabel || typeLabel}` : typeLabel
    }
  }

  getCategoryDetail(categoryId: CategoryId): CategoryDetail {
    const def = CATEGORY_BY_ID[categoryId]
    if (!def) throw new Error(`Неизвестная категория: ${categoryId}`)
    const { data, archive } = this.requireData()
    const cat = data.categories[categoryId]
    const items: ItemSummary[] = []
    for (const id of cat.itemIds) {
      const item = data.items[id]
      if (!item) continue
      const ev = evaluateCategoryItemSupport(archive, categoryId, item, data.unitModels, Object.values(data.items))
      const note = ev.level === 'full'
        ? (categoryId === 'terrains' ? 'Ландшафт подключается вместе с навигацией'
          : categoryId === 'weather' ? 'Погода и настройки света и тумана карты; звуки игры не меняются'
            : categoryId === 'attack-effects' || categoryId === 'other-effects' ? 'Эффект подключается в игру'
              : def.installable ? 'Косметика подключается в игру' : def.supportNote)
        : ev.level === 'partial'
          ? ev.notes.join(' · ')
          : def.installable ? (ev.notes[0] || 'Установка недоступна') : def.supportNote
      items.push(makeItemSummary(item, {
        installable: ev.level,
        supportNote: note,
        ...this.categoryContext(item, categoryId)
      }))
    }
    return { meta: { ...this.categoryMeta(categoryId), count: items.length }, items }
  }

  findCategoryForItem(itemId: string): CategoryId | null {
    if (!this.data) return null
    const preferred: CategoryId[] = ['attack-effects', 'other-effects', 'weather', 'structures', 'couriers', 'wards', 'terrains']
    for (const cat of preferred) {
      if (this.data.categories[cat].itemIds.includes(itemId)) return cat
    }
    return null
  }

  itemSummary(itemId: string): ItemSummary | null {
    if (!this.data || !this.archive) return null
    const item = this.data.items[itemId]
    if (!item) return null
    const cat = this.findCategoryForItem(itemId)
    if (cat) {
      const def = CATEGORY_BY_ID[cat]
      const ev = evaluateCategoryItemSupport(this.archive, cat, item, this.data.unitModels, Object.values(this.data.items))
      return makeItemSummary(item, {
        installable: ev.level,
        supportNote: ev.level === 'full'
          ? cat === 'weather' ? 'Погода и настройки света и тумана карты; звуки игры не меняются'
            : def.installable && cat !== 'attack-effects' && cat !== 'other-effects' ? 'Косметика подключается в игру' : 'Эффект подключается в игру'
          : ev.level === 'partial' ? ev.notes.join(' · ') : def.installable ? ev.notes[0] || 'Установка недоступна' : def.supportNote,
        ...this.categoryContext(item, cat)
      })
    }
    for (const heroId of item.heroIds) {
      const hero = this.data.heroes[heroId]
      if (!hero) continue
      const slot = hero.slots.find((s) => s.id === item.slot)
      if (!slot) continue
      const ev = evaluateHeroItemSupport(this.archive, hero, slot, item, this.data.unitModels)
      return makeItemSummary(item, {
        installable: ev.level,
        supportNote: ev.level === 'full' ? 'Модель и эффекты подключаются в игру' : ev.notes.join(' · ') || 'Установка недоступна',
        heroId: hero.id,
        heroName: hero.name,
        slot: slot.id,
        slotLabel: slot.label
      })
    }
    return makeItemSummary(item, { installable: 'none', supportNote: 'Предмет не привязан к доступному слоту' })
  }

  getFavorites(): FavoritesPayload {
    const ids = this.db.favoriteIds()
    const data = this.data
    const heroes: HeroSummary[] = []
    for (const id of ids.heroIds) {
      const hero = data?.heroes[id]
      if (hero) heroes.push(heroSummaryFrom(hero))
    }
    const items: ItemSummary[] = []
    for (const id of ids.itemIds) {
      const summary = this.itemSummary(id)
      if (summary) items.push(summary)
    }
    return { heroIds: ids.heroIds, itemIds: ids.itemIds, heroes, items }
  }

  toggleFavorite(kind: 'hero' | 'item', id: string): boolean {
    return this.db.toggleFavorite(kind, id)
  }

  saveConfig(draft: Parameters<Db['saveConfig']>[0]): PackConfig {
    return this.db.saveConfig(draft)
  }
}
