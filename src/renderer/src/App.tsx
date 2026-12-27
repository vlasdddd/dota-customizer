import { useCallback, useEffect, useRef, useState, type JSX, type MouseEvent } from 'react'
import type { AppSettings, Bootstrap, CategoryId, CleanupReport, FavoritesPayload, InstallReport, ItemSummary, ModFolderChoice, PackConfig, UpdateCheckResult } from '@shared/types'
import { WindowBar } from './components/WindowBar'
import { Sidebar, type NavSection } from './components/Sidebar'
import { LoadingScreen } from './components/LoadingScreen'
import { StarfieldScene } from './components/Decor'
import { ClickPetals } from './components/ClickPetals'
import { ToastStack, type ToastItem } from './components/ui'
import { CreateCategories, HeroCatalog } from './pages/CreatePage'
import { HeroEditor } from './pages/HeroEditor'
import { CategoryEditor } from './pages/CategoryEditor'
import { PackPage } from './pages/PackPage'
import { FavoritesPage } from './pages/FavoritesPage'
import { SettingsPage } from './pages/SettingsPage'
import { errorText } from './lib/format'

type Route =
  | { page: 'create' }
  | { page: 'heroes' }
  | { page: 'hero'; heroId: string; editConfig: PackConfig | null; preselectSlot?: string; preselectItemId?: string; nonce: number }
  | { page: 'category'; categoryId: CategoryId; editConfig: PackConfig | null; preselectItemId?: string; nonce: number }
  | { page: 'pack' }
  | { page: 'favorites' }
  | { page: 'settings' }

const INITIAL_SYNC = { message: 'Поиск установленной Dota 2…', percent: 3, phase: 'detect' }

export default function App(): JSX.Element {
  const [boot, setBoot] = useState<Bootstrap | null>(null)
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState<string | null>(null)
  const [sync, setSync] = useState(INITIAL_SYNC)
  const [resyncing, setResyncing] = useState(false)
  const [route, setRoute] = useState<Route>({ page: 'create' })
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [favorites, setFavorites] = useState<FavoritesPayload | null>(null)
  const [favoritesLoading, setFavoritesLoading] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const toastId = useRef(0)
  const routeNonce = useRef(0)

  const nextNonce = (): number => {
    routeNonce.current += 1
    return routeNonce.current
  }

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toast = useCallback((tone: ToastItem['tone'], title: string, message?: string, actionLabel?: string, onAction?: () => void) => {
    const id = ++toastId.current
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, message, actionLabel, onAction }])
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), tone === 'error' ? 7000 : 5200)
  }, [])

  const refreshFavorites = useCallback(async (): Promise<void> => {
    try {
      const payload = await window.dota.getFavorites()
      setFavorites(payload)
    } catch { /* избранное обновится при следующем действии */ }
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFatal(null)
    setSync(INITIAL_SYNC)
    const unsubscribe = window.dota.onEvent((event) => {
      if (!alive) return
      if (event.type === 'sync:progress') setSync({ message: event.message, percent: event.percent, phase: event.phase })
    })
    window.dota.initialize()
      .then((b) => {
        if (!alive) return
        setBoot(b)
        setSync({ message: 'Готово', percent: 100, phase: 'done' })
        setLoading(false)
        void refreshFavorites()
      })
      .catch((error) => {
        if (!alive) return
        setFatal(errorText(error))
        setLoading(false)
      })
    return () => { alive = false; unsubscribe() }
  }, [retryNonce, refreshFavorites])

  useEffect(() => {
    if (route.page === 'favorites') {
      setFavoritesLoading(true)
      refreshFavorites().finally(() => setFavoritesLoading(false))
    }
  }, [route.page, refreshFavorites])

  const refreshPackState = useCallback(async (): Promise<void> => {
    try {
      const state = await window.dota.getPackState()
      setBoot((prev) => (prev ? { ...prev, pack: state } : prev))
    } catch { /* состояние обновится при следующем действии */ }
  }, [])

  const refreshAfterPackChange = useCallback(async (report?: InstallReport): Promise<void> => {
    try {
      const fresh = await window.dota.initialize()
      setBoot((prev) => ({
        ...fresh,
        // не теряем баннер обновления, если он был показан до установки
        updateReport: fresh.updateReport ?? (report?.action === 'install' && report.ok ? null : prev?.updateReport ?? null)
      }))
    } catch {
      await refreshPackState()
    }
    if (report) {
      if (report.action === 'install') {
        if (report.ok) {
          toast('success', 'Пак загружен в Dota 2', `${report.pakName} · файлов: ${report.fileCount} · слот pak${String(report.slot).padStart(2, '0')}${report.warnings.length ? ` · замечаний: ${report.warnings.length}` : ''}`)
        } else {
          toast('error', 'Не удалось загрузить пак', report.error || report.summary)
        }
      } else if (report.action === 'restore') {
        if (report.ok) toast('success', 'Оригиналы восстановлены', report.summary)
        else toast('error', 'Не удалось восстановить оригиналы', report.error || report.summary)
      }
    }
  }, [refreshPackState, toast])

  const toggleHeroFavorite = useCallback(async (heroId: string): Promise<void> => {
    try {
      const res = await window.dota.toggleFavorite('hero', heroId)
      setBoot((prev) => {
        if (!prev) return prev
        const ids = res.favorite ? [heroId, ...prev.favorites.heroIds.filter((id) => id !== heroId)] : prev.favorites.heroIds.filter((id) => id !== heroId)
        return { ...prev, favorites: { ...prev.favorites, heroIds: ids } }
      })
      void refreshFavorites()
    } catch (error) {
      toast('error', 'Не удалось обновить избранное', errorText(error))
    }
  }, [refreshFavorites, toast])

  const toggleItemFavorite = useCallback(async (itemId: string, _e?: MouseEvent): Promise<void> => {
    try {
      const res = await window.dota.toggleFavorite('item', itemId)
      setBoot((prev) => {
        if (!prev) return prev
        const ids = res.favorite ? [itemId, ...prev.favorites.itemIds.filter((id) => id !== itemId)] : prev.favorites.itemIds.filter((id) => id !== itemId)
        return { ...prev, favorites: { ...prev.favorites, itemIds: ids } }
      })
      void refreshFavorites()
    } catch (error) {
      toast('error', 'Не удалось обновить избранное', errorText(error))
    }
  }, [refreshFavorites, toast])

  const handleRescan = useCallback(async (): Promise<void> => {
    setResyncing(true)
    setSync({ ...INITIAL_SYNC, message: 'Пересканируем ресурсы Dota 2…' })
    try {
      const b = await window.dota.rescan()
      setBoot(b)
      void refreshFavorites()
      toast('success', 'Каталог обновлён', `${b.catalog?.heroCount ?? 0} героев · ${b.catalog?.itemCount.toLocaleString('ru-RU') ?? 0} записей каталога`)
    } catch (error) {
      toast('error', 'Не удалось пересканировать ресурсы', errorText(error))
    } finally {
      setResyncing(false)
    }
  }, [refreshFavorites, toast])

  const handleCheckUpdates = useCallback(async (): Promise<UpdateCheckResult | null> => {
    try {
      const res = await window.dota.checkUpdates()
      setBoot(res.bootstrap)
      void refreshFavorites()
      if (res.report.changed) {
        const rebuilt = res.report.rebuilt ? 'Пак пересобран автоматически.' : ''
        toast(res.report.incompatible.length > 0 ? 'info' : 'success', 'Dota 2 обновилась', `Совместимо: ${res.report.compatible.length} · несовместимо: ${res.report.incompatible.length}. ${rebuilt}`.trim())
      } else {
        toast('info', 'Обновлений Dota 2 нет', res.report.notes[0] || 'Сборка игры не изменилась.')
      }
      return res
    } catch (error) {
      toast('error', 'Ошибка проверки обновлений', errorText(error))
      return null
    }
  }, [refreshFavorites, toast])

  const handleCleanupPaks = useCallback(async (): Promise<CleanupReport> => {
    const report = await window.dota.cleanupPaks()
    try {
      const fresh = await window.dota.initialize()
      setBoot((prev) => ({ ...fresh, updateReport: fresh.updateReport ?? prev?.updateReport ?? null }))
    } catch { /* папки обновятся при следующем действии */ }
    if (report.ok) toast('success', 'Лишние паки очищены', report.summary)
    else toast('error', 'Не удалось очистить лишние паки', report.error || report.summary)
    return report
  }, [toast])

  const handleUpdateSettings = useCallback(async (patch: Partial<AppSettings>): Promise<void> => {
    try {
      const b = await window.dota.updateSettings(patch)
      setBoot(b)
      toast('success', 'Настройки сохранены', patch.modFolder ? 'Папка модов обновлена' : undefined)
    } catch (error) {
      toast('error', 'Не удалось сохранить настройки', errorText(error))
    }
  }, [toast])

  const handleSaved = useCallback((config: PackConfig, wasEdit: boolean): void => {
    // Сразу отражаем сохранение в интерфейсе, чтобы повторное «Применить» видело существующую конфигурацию.
    setBoot((prev) => {
      if (!prev) return prev
      const others = prev.pack.configs.filter((c) => !(c.category === config.category && c.targetId === config.targetId))
      const configs = [config, ...others]
      return { ...prev, pack: { ...prev.pack, configs, count: configs.length } }
    })
    void refreshPackState()
    if (wasEdit) {
      setRoute({ page: 'pack' })
      toast('success', 'Конфигурация сохранена в паке', `${config.title} · изменения уже в общем паке`)
    } else {
      toast('success', 'Конфигурация добавлена в пак', `${config.title} · при повторном добавлении обновится, а не создаст дубликат`, 'Открыть пак', () => setRoute({ page: 'pack' }))
    }
  }, [refreshPackState, toast])

  const handleDeleteConfig = useCallback(async (id: string): Promise<void> => {
    try {
      const removed = await window.dota.deleteConfig(id)
      const state = await window.dota.getPackState()
      setBoot((prev) => (prev ? { ...prev, pack: state } : prev))
      if (removed) {
        if (state.installed) toast('info', 'Конфигурация удалена', 'Пак в игре не изменился — загрузите пак заново, чтобы обновить изменения.')
        else toast('success', 'Конфигурация удалена из пака')
      }
    } catch (error) {
      toast('error', 'Не удалось удалить конфигурацию', errorText(error))
    }
  }, [toast])

  const navigateSection = (section: NavSection): void => {
    if (section === 'create') setRoute({ page: 'create' })
    else if (section === 'pack') setRoute({ page: 'pack' })
    else if (section === 'favorites') setRoute({ page: 'favorites' })
    else setRoute({ page: 'settings' })
  }

  const openConfig = (config: PackConfig): void => {
    if (config.category === 'heroes') {
      setRoute({ page: 'hero', heroId: config.targetId, editConfig: config, nonce: nextNonce() })
    } else {
      setRoute({ page: 'category', categoryId: config.category, editConfig: config, nonce: nextNonce() })
    }
  }

  const openFavoriteItem = (item: ItemSummary): void => {
    if (item.categoryId && item.categoryId !== 'heroes') {
      setRoute({ page: 'category', categoryId: item.categoryId, editConfig: null, preselectItemId: item.id, nonce: nextNonce() })
    } else if (item.heroId && item.slot) {
      setRoute({ page: 'hero', heroId: item.heroId, editConfig: null, preselectSlot: item.slot, preselectItemId: item.id, nonce: nextNonce() })
    }
  }

  const activeSection: NavSection = route.page === 'pack' ? 'pack' : route.page === 'favorites' ? 'favorites' : route.page === 'settings' ? 'settings' : 'create'

  if (loading || fatal) {
    return (
      <div className="app-backdrop flex h-screen w-screen flex-col overflow-hidden">
        <StarfieldScene compact />
        <WindowBar />
        <div className="relative z-10 min-h-0 flex-1">
          <LoadingScreen message={sync.message} percent={sync.percent} error={fatal} onRetry={() => setRetryNonce((n) => n + 1)} />
        </div>
      </div>
    )
  }

  if (!boot) return <div className="app-backdrop h-screen w-screen" />

  const favHeroIds = new Set(boot.favorites.heroIds)
  const favItemIds = new Set(boot.favorites.itemIds)
  const editorProps = {
    configs: boot.pack.configs,
    favoriteIds: favItemIds,
    onSaved: handleSaved,
    onToggleHeroFavorite: (id: string) => { void toggleHeroFavorite(id) },
    onToggleItemFavorite: (id: string, e: MouseEvent) => { void toggleItemFavorite(id, e) },
    notifyError: (message: string) => toast('error', 'Ошибка', message)
  }

  let content: JSX.Element
  if (!boot.game.found) {
    content = (
      <div className="flex h-full items-center justify-center p-8">
        <div className="panel max-w-xl p-8 text-center">
          <div className="eyebrow">Dota 2 не найдена</div>
          <h1 className="mt-2 text-[26px] font-black tracking-[-0.03em] text-white">Не удалось обнаружить установленную игру</h1>
          <p className="mt-3 text-[13.5px] leading-relaxed text-slate-400">
            Dota Customizer строит каталог только из файлов установленной Dota 2. Установите игру через Steam или запустите приложение с переменной окружения <span className="font-mono text-[12px] text-slate-300">DOTA_CUSTOMIZER_GAME_DIR</span>, указывающей на папку установки, затем повторите сканирование.
          </p>
          <div className="mt-6 flex justify-center gap-2.5">
            <button type="button" className="btn btn-primary" onClick={() => { void handleRescan() }}>Повторить поиск</button>
            <button type="button" className="btn btn-ghost" onClick={() => navigateSection('settings')}>Настройки</button>
          </div>
          <p className="mt-4 break-all text-[11.5px] text-slate-600">{boot.game.modFolderReason}</p>
        </div>
      </div>
    )
  } else if (resyncing) {
    content = <LoadingScreen message={sync.message} percent={sync.percent} />
  } else if (route.page === 'create') {
    content = (
      <CreateCategories
        categories={boot.categories}
        heroes={boot.heroes}
        packCount={boot.pack.count}
        onOpenPack={() => navigateSection('pack')}
        onOpenHeroes={() => setRoute({ page: 'heroes' })}
        onOpenCategory={(id) => setRoute({ page: 'category', categoryId: id, editConfig: null, nonce: nextNonce() })}
      />
    )
  } else if (route.page === 'heroes') {
    content = (
      <HeroCatalog
        heroes={boot.heroes}
        favoriteIds={favHeroIds}
        onBack={() => setRoute({ page: 'create' })}
        onOpenHero={(id) => setRoute({ page: 'hero', heroId: id, editConfig: null, nonce: nextNonce() })}
        onToggleFavorite={(hero, e) => { e.stopPropagation(); void toggleHeroFavorite(hero.id) }}
      />
    )
  } else if (route.page === 'hero') {
    content = (
      <HeroEditor
        key={`hero-${route.heroId}-${route.editConfig?.id || 'new'}-${route.nonce}`}
        heroId={route.heroId}
        editConfig={route.editConfig}
        preselectSlot={route.preselectSlot}
        preselectItemId={route.preselectItemId}
        onBack={() => { if (route.editConfig) setRoute({ page: 'pack' }); else setRoute({ page: 'heroes' }) }}
        {...editorProps}
      />
    )
  } else if (route.page === 'category') {
    content = (
      <CategoryEditor
        key={`cat-${route.categoryId}-${route.editConfig?.id || 'new'}-${route.nonce}`}
        categoryId={route.categoryId}
        editConfig={route.editConfig}
        preselectItemId={route.preselectItemId}
        onBack={() => { if (route.editConfig) setRoute({ page: 'pack' }); else setRoute({ page: 'create' }) }}
        {...editorProps}
      />
    )
  } else if (route.page === 'pack') {
    content = (
      <PackPage
        configs={boot.pack.configs}
        installed={boot.pack.installed}
        updateReport={boot.updateReport}
        onGoCreate={() => setRoute({ page: 'create' })}
        onOpenConfig={openConfig}
        onDeleteConfig={handleDeleteConfig}
        onCheckUpdates={async () => { await handleCheckUpdates() }}
        onDismissUpdate={() => setBoot((prev) => (prev ? { ...prev, updateReport: null } : prev))}
        onPackChanged={(report) => { void refreshAfterPackChange(report) }}
      />
    )
  } else if (route.page === 'favorites') {
    content = (
      <FavoritesPage
        favorites={favorites}
        loading={favoritesLoading}
        onGoCreate={() => setRoute({ page: 'create' })}
        onOpenHero={(id) => setRoute({ page: 'hero', heroId: id, editConfig: null, nonce: nextNonce() })}
        onOpenItem={openFavoriteItem}
        onToggleHero={(id) => { void toggleHeroFavorite(id) }}
        onToggleItem={(id, e) => { void toggleItemFavorite(id, e) }}
      />
    )
  } else {
    content = (
      <SettingsPage
        boot={boot}
        onRescan={handleRescan}
        onCheckUpdates={async () => { await handleCheckUpdates() }}
        onUpdateSettings={handleUpdateSettings}
        onPackChanged={(report) => { void refreshAfterPackChange(report) }}
        onCleanupPaks={handleCleanupPaks}
        notify={toast}
      />
    )
  }

  const routeKey = route.page === 'hero'
    ? `hero-${route.heroId}-${route.nonce}`
    : route.page === 'category'
      ? `cat-${route.categoryId}-${route.nonce}`
      : route.page

  return (
    <div className="app-backdrop flex h-screen w-screen flex-col overflow-hidden">
      <StarfieldScene />
      <WindowBar />
      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar
          active={activeSection}
          onNavigate={navigateSection}
          packCount={boot.pack.count}
          installed={boot.pack.installed}
          game={boot.game}
          favoritesCount={boot.favorites.heroIds.length + boot.favorites.itemIds.length}
        />
        <main className="relative min-w-0 flex-1 overflow-hidden">
          <div className="pointer-events-none absolute inset-0 opacity-[0.55] noise-overlay" />
          <div key={routeKey} className="relative z-[1] h-full animate-fade-in">{content}</div>
        </main>
      </div>
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <ClickPetals />
    </div>
  )
}
