import { useEffect, useMemo, useState, type JSX, type MouseEvent } from 'react'
import {
  AlertTriangle, ArrowLeft, ArrowUpDown, Check, ChevronLeft, Heart, Layers, PackagePlus, RotateCcw, Search, ShieldCheck, SlidersHorizontal, Sparkles
} from 'lucide-react'
import type { HeroDetail, HeroSlot, ItemSummary, PackConfig } from '@shared/types'
import { ATTR_COLORS, COMPLEXITY_LABELS, ROLE_LABELS } from '@shared/categories'
import type { ApplySummary } from '../types'
import { CategoryIcon, SlotIcon } from '../lib/icons'
import { cn, compareByRarity, errorText, plural } from '../lib/format'
import { ApplyModal } from '../components/ApplyModal'
import { ItemCard } from '../components/ItemCard'
import { Callout, EmptyState, FavoriteButton, GameImage, Pill, SkeletonCard, Spinner, SupportBadge } from '../components/ui'

const PAGE_SIZE = 24

/** По умолчанию предметы сортируются по редкости: Immortal всегда первые. */
type ItemSort = 'rarity' | 'catalog' | 'name' | 'support'

export interface EditorProps {
  editConfig: PackConfig | null
  configs: PackConfig[]
  favoriteIds: Set<string>
  onBack: () => void
  onSaved: (config: PackConfig, wasEdit: boolean) => void
  onToggleHeroFavorite: (heroId: string) => void
  onToggleItemFavorite: (itemId: string, e: MouseEvent) => void
  notifyError: (message: string) => void
}

function DefaultSlotCard({ slot, selected, onSelect }: { slot: HeroSlot; selected: boolean; onSelect: () => void }): JSX.Element {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect() } }}
      className={cn(
        'group relative flex cursor-pointer flex-col overflow-hidden rounded-[18px] border bg-ink-875 text-left transition-all duration-250',
        selected ? 'border-ember-500/55 shadow-[0_0_0_1px_rgba(255,107,61,0.28),0_18px_40px_-22px_rgba(255,107,61,0.55)]' : 'border-white/[0.065] hover:-translate-y-1 hover:border-white/[0.15] hover:bg-ink-850'
      )}
    >
      <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_35%,#252c3a_0%,#141923_58%,#0c0f16_100%)]">
        <div className="absolute inset-0 opacity-[0.18] [background-image:linear-gradient(rgba(255,255,255,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.1)_1px,transparent_1px)] [background-size:24px_24px]" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.055] text-slate-300 shadow-xl transition-transform duration-300 group-hover:scale-105">
          <SlotIcon name={slot.icon} className="h-6 w-6" />
        </div>
        <div className="absolute left-2.5 top-2.5">
          {selected ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-ember-400/50 bg-ember-500/90 px-2 py-1 text-[10.5px] font-extrabold leading-none text-[#1c0d07]">
              <Check className="h-3 w-3" strokeWidth={3} /> Стандарт
            </span>
          ) : (
            <span className="inline-flex items-center rounded-lg border border-white/10 bg-black/35 px-2 py-1 text-[10.5px] font-bold leading-none text-slate-400 backdrop-blur">Dota 2</span>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        <h3 className="line-clamp-2 text-[13.5px] font-extrabold leading-snug tracking-[-0.015em] text-slate-50">{slot.defaultItemName}</h3>
        <div className="mt-1 text-[11px] font-semibold text-slate-500">Стандартный предмет слота</div>
        <p className="mt-1.5 line-clamp-2 min-h-[32px] text-[11.5px] leading-relaxed text-slate-500">Вернуть исходный вид из установленной Dota 2 — без модификаций.</p>
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.055] pt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400"><span className="h-1.5 w-1.5 rounded-full bg-slate-500" /> Оригинал</span>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onSelect() }}
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-extrabold transition-all', selected ? 'bg-white/[0.09] text-white' : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white')}
          >
            <RotateCcw className="h-3.5 w-3.5" /> {selected ? 'Стандарт' : 'Сбросить'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function HeroEditor({ heroId, editConfig, preselectSlot, preselectItemId, configs, favoriteIds, onBack, onSaved, onToggleHeroFavorite, onToggleItemFavorite, notifyError }: EditorProps & { heroId: string; preselectSlot?: string; preselectItemId?: string }): JSX.Element {
  const [detail, setDetail] = useState<HeroDetail | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [activeSlotId, setActiveSlotId] = useState('')
  const [selections, setSelections] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [supportedOnly, setSupportedOnly] = useState(false)
  const [sort, setSort] = useState<ItemSort>('rarity')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [applyOpen, setApplyOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    setDetail(null)
    setLoadError(null)
    window.dota.getHero(heroId)
      .then((d) => {
        if (!alive) return
        const initial: Record<string, string> = {}
        for (const sel of editConfig?.selections || []) {
          if (!sel.slot) continue
          const slot = d.slots.find((s) => s.id === sel.slot)
          if (slot?.items.some((i) => i.id === sel.itemId)) initial[sel.slot] = sel.itemId
        }
        if (preselectSlot && preselectItemId) {
          const slot = d.slots.find((s) => s.id === preselectSlot)
          if (slot?.items.some((i) => i.id === preselectItemId)) initial[preselectSlot] = preselectItemId
        }
        const firstSelectedSlot = d.slots.find((s) => initial[s.id])?.id
        const preferred = preselectSlot && d.slots.some((s) => s.id === preselectSlot)
          ? preselectSlot
          : firstSelectedSlot || d.slots.find((s) => !s.isPersona && s.items.length > 0)?.id || d.slots[0]?.id || ''
        setSelections(initial)
        setActiveSlotId(preferred)
        setDetail(d)
      })
      .catch((error) => { if (alive) setLoadError(errorText(error)) })
    return () => { alive = false }
  }, [heroId])

  const activeSlot = detail?.slots.find((s) => s.id === activeSlotId) || detail?.slots[0] || null

  useEffect(() => {
    setVisible(PAGE_SIZE)
  }, [activeSlotId, query, favOnly, supportedOnly, sort])

  const filteredItems = useMemo(() => {
    if (!activeSlot) return []
    const q = query.trim().toLowerCase()
    let items = activeSlot.items.filter((item) => {
      if (favOnly && !favoriteIds.has(item.id)) return false
      if (supportedOnly && item.installable === 'none') return false
      if (!q) return true
      const hay = `${item.name} ${item.description} ${item.itemType} ${item.rarityLabel}`.toLowerCase()
      return q.split(/\s+/).every((part) => hay.includes(part))
    })
    items = [...items].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'ru')
      if (sort === 'rarity') return compareByRarity(a, b)
      if (sort === 'support') {
        const rank = (i: ItemSummary): number => (i.installable === 'full' ? 0 : i.installable === 'partial' ? 1 : 2)
        return rank(a) - rank(b) || a.name.localeCompare(b.name, 'ru')
      }
      return 0
    })
    return items
  }, [activeSlot, query, favOnly, supportedOnly, sort, favoriteIds])

  const selectedCount = Object.keys(selections).length
  const existing = configs.some((c) => c.category === 'heroes' && c.targetId === heroId)

  const toggleItem = (itemId: string): void => {
    if (!activeSlot) return
    setSelections((prev) => {
      const next = { ...prev }
      if (next[activeSlot.id] === itemId) delete next[activeSlot.id]
      else next[activeSlot.id] = itemId
      return next
    })
  }

  const buildSummary = (): ApplySummary | null => {
    if (!detail) return null
    const rows: ApplySummary['rows'] = []
    const selectionsOut: ApplySummary['selections'] = []
    const warnings: string[] = []
    let hasNone = false
    let hasPartial = false
    for (const slot of detail.slots) {
      const itemId = selections[slot.id]
      if (!itemId) continue
      const item = slot.items.find((i) => i.id === itemId)
      if (!item) continue
      rows.push({ key: slot.id, label: slot.label, name: item.name, imageUrl: item.imageUrl, support: item.installable })
      selectionsOut.push({ slot: slot.id, slotLabel: slot.label, itemId: item.id, itemName: item.name, imageUrl: item.imageUrl, support: item.installable })
      if (item.installable === 'none') {
        hasNone = true
        warnings.push(`${slot.label}: «${item.name}» — ${item.supportNote}`)
      } else if (item.installable === 'partial') {
        hasPartial = true
        warnings.push(`${slot.label}: «${item.name}» — ${item.supportNote}`)
      }
    }
    if (rows.length === 0) return null
    const labels = rows.map((r) => r.label).filter(Boolean) as string[]
    const subtitle = `${rows.length} ${plural(rows.length, ['слот', 'слота', 'слотов'])} · ${labels.slice(0, 4).join(', ')}${labels.length > 4 ? '…' : ''}`
    const supportLevel = hasNone ? (rows.every((r) => r.support === 'none') ? 'none' : 'partial') : hasPartial ? 'partial' : 'full'
    return {
      category: 'heroes',
      targetId: detail.id,
      title: detail.name,
      subtitle,
      imageUrl: detail.imageUrl,
      selections: selectionsOut,
      rows,
      warnings,
      supportLevel
    }
  }

  const summary = applyOpen ? buildSummary() : null

  const confirmSave = async (): Promise<void> => {
    const s = buildSummary()
    if (!s || !detail) return
    setSaving(true)
    try {
      const saved = await window.dota.saveConfig({
        category: 'heroes',
        targetId: detail.id,
        title: detail.name,
        subtitle: s.subtitle,
        imageUrl: detail.imageUrl,
        selections: s.selections
      })
      setApplyOpen(false)
      onSaved(saved, Boolean(editConfig))
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-[1200px] px-8 py-10">
        <EmptyState icon={<AlertTriangle className="h-7 w-7" />} title="Не удалось открыть героя" description={loadError} action={<button type="button" onClick={onBack} className="btn btn-ghost"><ArrowLeft className="h-4 w-4" /> Назад к героям</button>} />
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="mx-auto w-full max-w-[1480px] px-7 pt-6 xl:px-9">
        <div className="skeleton h-5 w-40" />
        <div className="panel mt-4 flex h-[156px] items-center gap-5 p-6">
          <div className="skeleton h-[112px] w-[88px] rounded-2xl" />
          <div className="space-y-3"><div className="skeleton h-7 w-52" /><div className="skeleton h-4 w-72" /><div className="skeleton h-4 w-44" /></div>
        </div>
        <div className="mt-6 grid grid-cols-[248px_minmax(0,1fr)] gap-6">
          <div className="space-y-2">{Array.from({ length: 7 }).map((_, i) => <div key={i} className="skeleton h-[58px] w-full" />)}</div>
          <div className="grid grid-cols-3 gap-4">{Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}</div>
        </div>
      </div>
    )
  }

  const attrColor = ATTR_COLORS[detail.attr]
  const activeSelectedId = activeSlot ? selections[activeSlot.id] : undefined
  const filteredCount = activeSlot?.items.length ?? 0

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-8 pt-5 xl:px-9">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500">
              <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white">
                <ChevronLeft className="h-4 w-4" /> Герои
              </button>
              <span className="text-slate-700">/</span>
              <span className="text-slate-300">{detail.name}</span>
              {editConfig && <span className="ml-2 rounded-md border border-sky-450/25 bg-sky-450/10 px-2 py-0.5 text-[10.5px] font-bold text-sky-450">Редактирование из пака</span>}
            </div>
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={() => setSelections({})}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-semibold text-slate-500 transition-colors hover:bg-white/[0.05] hover:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Сбросить все слоты
              </button>
            )}
          </div>

          {/* Карточка героя */}
          <div className="relative overflow-hidden rounded-[24px] border border-white/[0.075] bg-ink-875">
            <div className="absolute inset-0">
              <GameImage src={detail.imageUrl} alt="" className="h-full w-full" imgClassName="object-cover object-top opacity-25 blur-[1px] scale-110" eager />
              <div className="absolute inset-0 bg-gradient-to-r from-ink-950 via-ink-950/92 to-ink-950/45" />
              <div className="absolute inset-0" style={{ background: `radial-gradient(520px 200px at 10% 0%, ${attrColor}24, transparent 70%)` }} />
            </div>
            <div className="relative flex flex-wrap items-center gap-5 p-5 sm:flex-nowrap sm:p-6">
              <GameImage src={detail.imageUrl} alt={detail.name} className="h-[128px] w-[102px] shrink-0 rounded-[18px] border border-white/10 shadow-[0_20px_40px_-18px_rgba(0,0,0,0.9)]" imgClassName="object-cover object-top" eager fallback={<div className="flex h-full w-full items-center justify-center bg-ink-800 text-3xl font-black text-white/15">{detail.name.slice(0, 1)}</div>} />
              <div className="min-w-0 flex-1">
                <div className="eyebrow">Редактор героя</div>
                <h1 className="mt-1 text-[32px] font-black leading-tight tracking-[-0.04em] text-white">{detail.name}</h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-bold" style={{ color: attrColor, borderColor: `${attrColor}3d`, background: `${attrColor}14` }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: attrColor }} /> {detail.attrLabel}
                  </span>
                  {detail.roles.map((role) => <Pill key={role}>{ROLE_LABELS[role] || role}</Pill>)}
                  <Pill tone="default">Сложность: {COMPLEXITY_LABELS[detail.complexity]}</Pill>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="hidden flex-col items-end pr-2 md:flex">
                  <span className="text-[11px] font-semibold text-slate-500">Слотов у героя</span>
                  <span className="text-[19px] font-black leading-tight text-white">{detail.slots.length}</span>
                </div>
                <FavoriteButton active={favoriteIds.has(detail.id)} onClick={() => onToggleHeroFavorite(detail.id)} className="!h-10 !w-10" />
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 items-start gap-5 lg:grid-cols-[254px_minmax(0,1fr)]">
            {/* Слоты */}
            <aside className="panel p-2.5 lg:sticky lg:top-0">
              <div className="flex items-center justify-between px-2.5 pb-2 pt-1.5">
                <span className="text-[10.5px] font-extrabold uppercase tracking-[0.15em] text-slate-500">Слоты героя</span>
                <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] font-bold text-slate-400">{detail.slots.length}</span>
              </div>
              <div className="scroll-thin flex max-h-[calc(100vh-420px)] min-h-[280px] flex-col gap-1 overflow-y-auto pr-1">
                {detail.slots.map((slot) => {
                  const selId = selections[slot.id]
                  const selItem = selId ? slot.items.find((i) => i.id === selId) : null
                  const isActive = slot.id === activeSlot?.id
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => { setActiveSlotId(slot.id); setQuery(''); setFavOnly(false); setSupportedOnly(false) }}
                      className={cn(
                        'group flex w-full items-center gap-2.5 rounded-[13px] border px-2.5 py-2 text-left transition-all duration-180',
                        isActive ? 'border-ember-500/35 bg-ember-500/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]' : 'border-transparent hover:border-white/[0.06] hover:bg-white/[0.035]'
                      )}
                    >
                      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border transition-colors', isActive ? 'border-ember-500/30 bg-ember-500/15 text-ember-400' : 'border-white/[0.06] bg-white/[0.03] text-slate-400 group-hover:text-slate-200')}>
                        <SlotIcon name={slot.icon} className="h-[17px] w-[17px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-[12.5px] font-bold leading-tight', isActive ? 'text-white' : 'text-slate-300')}>{slot.label}</span>
                        <span className={cn('mt-0.5 block truncate text-[10.5px] leading-tight', selItem ? 'font-semibold text-ember-300/85' : 'text-slate-600')}>
                          {selItem ? selItem.name : `Стандарт · ${slot.items.length}`}
                        </span>
                      </span>
                      {selItem && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ember-500 shadow-[0_0_8px_rgba(255,107,61,0.9)]" />}
                    </button>
                  )
                })}
              </div>
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-white/[0.05] bg-black/20 px-2.5 py-2 text-[10.5px] leading-relaxed text-slate-500">
                <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-600" />
                Слоты и стандартные модели взяты из стандартных предметов героя в items_game.
              </div>
            </aside>

            {/* Каталог слота */}
            <section className="min-w-0">
              {activeSlot && (
                <>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-[13px] border border-ember-500/25 bg-ember-500/10 text-ember-400">
                        <SlotIcon name={activeSlot.icon} className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-[19px] font-extrabold leading-tight tracking-[-0.025em] text-white">{activeSlot.label}</h2>
                          {activeSelectedId && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-ember-500/25 bg-ember-500/10 px-2 py-0.5 text-[10.5px] font-bold text-ember-300">
                              <Check className="h-3 w-3" /> выбран предмет
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[12px] text-slate-500">
                          {activeSlot.items.length} {plural(activeSlot.items.length, ['предмет', 'предмета', 'предметов'])} для слота · стандарт: {activeSlot.defaultItemName}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="panel mb-4 flex flex-wrap items-center gap-2 p-3">
                    <label className="field min-w-[190px] flex-1 !h-[38px]">
                      <Search className="h-4 w-4 shrink-0 text-slate-500" />
                      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Поиск в слоте «${activeSlot.label}»…`} aria-label="Поиск по предметам слота" />
                    </label>
                    <button type="button" onClick={() => setFavOnly((v) => !v)} className={cn('chip !h-[38px]', favOnly && 'chip-active')}>
                      <Heart className={cn('h-3.5 w-3.5', favOnly && 'fill-current')} /> Избранные
                    </button>
                    <button type="button" onClick={() => setSupportedOnly((v) => !v)} className={cn('chip !h-[38px]', supportedOnly && 'chip-active')}>
                      <ShieldCheck className="h-3.5 w-3.5" /> С поддержкой установки
                    </button>
                    <div className="relative flex items-center">
                      <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500" />
                      <select className="select-dark !h-[38px] !pl-8 !text-[12.5px]" value={sort} onChange={(e) => setSort(e.target.value as ItemSort)} aria-label="Сортировка предметов">
                        <option value="rarity">Сначала Immortal</option>
                        <option value="name">По названию</option>
                        <option value="support">Сначала поддерживаемые</option>
                        <option value="catalog">По каталогу</option>
                      </select>
                    </div>
                  </div>

                  {activeSlot.items.length === 0 ? (
                    <Callout tone="info">
                      Для слота «{activeSlot.label}» в текущей сборке игры нет косметических предметов, кроме стандартного.
                    </Callout>
                  ) : filteredItems.length === 0 ? (
                    <EmptyState
                      icon={<Search className="h-7 w-7" />}
                      title="Ничего не найдено"
                      description="В этом слоте нет предметов по заданным условиям. Измените запрос или отключите фильтры."
                      action={<button type="button" onClick={() => { setQuery(''); setFavOnly(false); setSupportedOnly(false) }} className="btn btn-ghost"><RotateCcw className="h-4 w-4" /> Сбросить фильтры</button>}
                    />
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        <DefaultSlotCard slot={activeSlot} selected={!activeSelectedId} onSelect={() => { if (activeSlot) setSelections((prev) => { const next = { ...prev }; delete next[activeSlot.id]; return next }) }} />
                        {filteredItems.slice(0, visible).map((item) => (
                          <ItemCard
                            key={item.id}
                            item={item}
                            selected={activeSelectedId === item.id}
                            favorite={favoriteIds.has(item.id)}
                            onSelect={() => toggleItem(item.id)}
                            onFavorite={(e) => onToggleItemFavorite(item.id, e)}
                          />
                        ))}
                      </div>
                      {visible < filteredItems.length && (
                        <div className="mt-5 flex justify-center">
                          <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="btn btn-ghost">
                            Показать ещё · осталось {filteredItems.length - visible}
                          </button>
                        </div>
                      )}
                      <div className="mt-4 text-center text-[11.5px] text-slate-600">
                        Показано {Math.min(visible, filteredItems.length)} из {filteredItems.length} {plural(filteredItems.length, ['предмета', 'предметов', 'предметов'])} слота
                      </div>
                    </>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Нижняя панель применения */}
      <div className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-white/[0.065] bg-ink-925/92 px-7 py-4 backdrop-blur-xl xl:px-9">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border', selectedCount > 0 ? 'border-ember-500/30 bg-ember-500/12 text-ember-400' : 'border-white/[0.06] bg-white/[0.03] text-slate-600')}>
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-extrabold text-slate-100">
              {selectedCount > 0 ? `Выбрано ${selectedCount} ${plural(selectedCount, ['слот', 'слота', 'слотов'])}` : 'Косметика пока не выбрана'}
            </div>
            <div className="mt-0.5 max-w-[640px] truncate text-[11.5px] text-slate-500">
              {selectedCount > 0
                ? detail.slots.filter((s) => selections[s.id]).map((s) => `${s.label}: ${s.items.find((i) => i.id === selections[s.id])?.name || ''}`).join(' · ')
                : 'Выберите предмет в любом слоте — затем нажмите «Применить», чтобы проверить изменения.'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {editConfig && (
            <button type="button" onClick={onBack} className="btn btn-ghost">Отмена</button>
          )}
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() => setApplyOpen(true)}
            className="btn btn-primary btn-lg min-w-[190px]"
            title={selectedCount === 0 ? 'Сначала выберите хотя бы один предмет' : 'Открыть окно подтверждения'}
          >
            <PackagePlus className="h-[18px] w-[18px]" strokeWidth={2.4} />
            Применить
            {selectedCount > 0 && <span className="ml-1 inline-flex h-6 min-w-6 items-center justify-center rounded-lg bg-black/20 px-1.5 text-[12px] font-black">{selectedCount}</span>}
          </button>
        </div>
      </div>

      {applyOpen && summary && (
        <ApplyModal
          summary={summary}
          existing={existing}
          isEdit={Boolean(editConfig)}
          saving={saving}
          onClose={() => { if (!saving) setApplyOpen(false) }}
          onConfirm={() => { void confirmSave() }}
        />
      )}
    </div>
  )
}
