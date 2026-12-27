export type CategoryId =
  | 'heroes'
  | 'attack-effects'
  | 'other-effects'
  | 'weather'
  | 'structures'
  | 'couriers'
  | 'wards'
  | 'terrains'

export type SupportLevel = 'full' | 'partial' | 'none'
export type Attr = 'str' | 'agi' | 'int' | 'all'
export type FavoriteKind = 'hero' | 'item'
export type ModFolderChoice = 'auto' | 'russian' | 'koreana' | 'schinese'

export interface AppSettings {
  modFolder: ModFolderChoice
}

export interface GameInfo {
  found: boolean
  installDir: string | null
  gameDir: string | null
  version: string | null
  versionDate: string | null
  build: string | null
  indexHash: string | null
  indexEntries: number
  audioLanguage: string | null
  uiLanguage: string | null
  modFolder: string | null
  modFolderPath: string | null
  modFolderReason: string
  dotaRunning: boolean
  modFolderFiles: string[]
}

export interface ItemSummary {
  id: string
  name: string
  description: string
  itemType: string
  rarity: string
  rarityLabel: string
  imageUrl: string
  slot?: string
  slotLabel?: string
  heroId?: string
  heroName?: string
  categoryId?: CategoryId
  installable: SupportLevel
  supportNote: string
  isDefault?: boolean
  sourceLabel?: string
}

export interface HeroSummary {
  id: string
  key: string
  heroId: number
  name: string
  model: string
  roles: string[]
  complexity: number
  attr: Attr
  attrLabel: string
  imageUrl: string
  iconUrl: string
}

export interface HeroSlot {
  id: string
  label: string
  icon: string
  isPersona: boolean
  defaultItemId: string
  defaultItemName: string
  items: ItemSummary[]
}

export interface HeroDetail extends HeroSummary {
  slots: HeroSlot[]
}

export interface CategoryMeta {
  id: CategoryId
  title: string
  tagline: string
  description: string
  icon: string
  count: number
  installable: boolean
  supportNote: string
  accent: string
  /** До трёх обложек предметов категории для карточки раздела. */
  previewUrls?: string[]
}

export interface CategoryDetail {
  meta: CategoryMeta
  items: ItemSummary[]
}

export interface PackSelection {
  slot?: string
  slotLabel?: string
  itemId: string
  itemName: string
  imageUrl: string
  support?: SupportLevel
}

export interface PackConfigDraft {
  category: CategoryId
  targetId: string
  title: string
  subtitle: string
  imageUrl: string
  selections: PackSelection[]
}

export interface PackConfig extends PackConfigDraft {
  id: string
  createdAt: number
  updatedAt: number
}

export interface ConfigInstallOutcome {
  configId: string
  title: string
  category: CategoryId
  status: 'applied' | 'partial' | 'skipped' | 'failed'
  appliedFiles: number
  note: string
}

export interface InstalledInfo {
  pakName: string
  pakPath: string
  slot: number
  fileCount: number
  sizeBytes: number
  entries: string[]
  /** Дополнительные файлы вне pakNN (например, maps/dota.vpk для ландшафта) */
  extraFiles?: Array<{ path: string; role: 'terrain-map'; sizeBytes: number; entryCount: number }>
  /** CRC заменённых стоковых файлов на момент установки — для инкрементальной проверки обновлений */
  targetCrcs?: Record<string, number>
  backupId: string
  gameVersion: string
  buildStamp: string
  installedAt: number
  configOutcomes: ConfigInstallOutcome[]
}

export interface CheckItem {
  id: string
  label: string
  status: 'ok' | 'warn' | 'error' | 'pending'
  detail: string
}

export interface InstallReport {
  ok: boolean
  action: 'install' | 'restore' | 'check'
  summary: string
  error?: string
  checks: CheckItem[]
  configs: ConfigInstallOutcome[]
  warnings: string[]
  pakName?: string
  pakPath?: string
  slot?: number
  fileCount?: number
  totalBytes?: number
  backupId?: string
  finishedAt: number
}

export interface CleanupReport {
  ok: boolean
  action: 'cleanup'
  summary: string
  error?: string
  checks: CheckItem[]
  removed: Array<{ path: string; name: string; sizeBytes: number }>
  kept: string[]
  freedBytes: number
  finishedAt: number
}

export interface ConfigCompatibility {
  configId: string
  title: string
  compatible: boolean
  reason: string
  support: SupportLevel
}

export interface UpdateReport {
  checkedAt: number
  changed: boolean
  fromVersion: string | null
  toVersion: string | null
  rebuilt: boolean
  compatible: ConfigCompatibility[]
  incompatible: ConfigCompatibility[]
  notes: string[]
}

export interface PackState {
  configs: PackConfig[]
  installed: InstalledInfo | null
  count: number
}

export interface FavoritesPayload {
  heroIds: string[]
  itemIds: string[]
  heroes: HeroSummary[]
  items: ItemSummary[]
}

export interface CatalogState {
  builtAt: number
  gameVersion: string
  stamp: string
  itemCount: number
  heroCount: number
}

export interface HistoryEntry {
  id: number
  action: string
  status: string
  summary: string
  createdAt: number
}

export interface Bootstrap {
  game: GameInfo
  categories: CategoryMeta[]
  heroes: HeroSummary[]
  favorites: { heroIds: string[]; itemIds: string[] }
  pack: PackState
  catalog: CatalogState | null
  updateReport: UpdateReport | null
  settings: AppSettings
  disclaimer: string
  paths: { dataDir: string; dbFile: string; cacheFile: string }
  history: HistoryEntry[]
}

export type AppEvent =
  | { type: 'sync:progress'; phase: string; message: string; percent: number }
  | { type: 'install:step'; step: CheckItem }
  | { type: 'catalog:updated'; catalog: CatalogState }

export interface UpdateCheckResult {
  report: UpdateReport
  bootstrap: Bootstrap
}

export type WindowAction = 'minimize' | 'maximize' | 'close'

export const DISCLAIMER =
  'Dota Customizer изменяет только клиентские файлы косметики в папке языкового пакета. Приложение не трогает Steam, исполняемые файлы и сеть игры. Даже визуальные модификации могут подпадать под ограничения Valve: отсутствие блокировки не гарантируется, перед использованием сверьтесь с актуальными правилами Dota 2.'

export interface DotaApi {
  initialize(): Promise<Bootstrap>
  rescan(): Promise<Bootstrap>
  checkUpdates(): Promise<UpdateCheckResult>
  onEvent(listener: (event: AppEvent) => void): () => void
  getHero(heroId: string): Promise<HeroDetail>
  getCategory(categoryId: CategoryId): Promise<CategoryDetail>
  toggleFavorite(kind: FavoriteKind, id: string): Promise<{ favorite: boolean }>
  getFavorites(): Promise<FavoritesPayload>
  saveConfig(draft: PackConfigDraft): Promise<PackConfig>
  deleteConfig(id: string): Promise<boolean>
  getPackState(): Promise<PackState>
  loadPack(): Promise<InstallReport>
  restorePack(): Promise<InstallReport>
  cleanupPaks(): Promise<CleanupReport>
  updateSettings(patch: Partial<AppSettings>): Promise<Bootstrap>
  windowControl(action: WindowAction): void
  openPath(target: 'game' | 'mods' | 'data'): Promise<string>
}
