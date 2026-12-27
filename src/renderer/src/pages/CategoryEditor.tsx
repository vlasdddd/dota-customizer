import { useEffect, useMemo, useState, type JSX } from 'react'
import { AlertTriangle, ArrowLeft, ArrowUpDown, ChevronLeft, Heart, PackagePlus, RotateCcw, Search, ShieldCheck } from 'lucide-react'
import type { CategoryDetail, CategoryId, ItemSummary } from '@shared/types'
import type { ApplySummary } from '../types'
import type { EditorProps } from './HeroEditor'
import { CategoryIcon } from '../lib/icons'
import { cn, compareByRarity, errorText, plural, rarityRank } from '../lib/format'
import { ApplyModal } from '../components/ApplyModal'
import { ItemCard } from '../components/ItemCard'
import { Callout, EmptyState, GameImage, Pill, SkeletonCard, SupportBadge } from '../components/ui'
import { SakuraBlossom, SakuraSprig } from '../components/Decor'

const PAGE_SIZE = 24
/** По умолчанию — по редкости: Immortal всегда первые. */
type CatSort = 'rarity' | 'catalog' | 'name'

export function CategoryEditor({
  categoryId,
  preselectItemId,
  editConfig,
  configs,
  favoriteIds,
  onBack,
  onSaved,
  onToggleItemFavorite,
  notifyError
}: EditorProps & { categoryId: CategoryId; preselectItemId?: string }): JSX.Element {
  const [detail, setDetail] = useState<CategoryDetail | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [rarity, setRarity] = useState('all')
  const [favOnly, setFavOnly] = useState(false)
  const [supportedOnly, setSupportedOnly] = useState(false)
  const [sort, setSort] = useState<CatSort>('rarity')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [applyOpen, setApplyOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    setDetail(null)
    setLoadError(null)
    setQuery('')
    setRarity('all')
    setFavOnly(false)
    setSupportedOnly(false)
    setSort('rarity')
    setVisible(PAGE_SIZE)
    window.dota.getCategory(categoryId)
      .then((d) => {
        if (!alive) return
        const wanted = editConfig?.selections[0]?.itemId || preselectItemId
        const valid = wanted && d.items.some((i) => i.id === wanted) ? wanted : null
        setSelectedId(valid)
        setDetail(d)
      })
      .catch((error) => { if (alive) setLoadError(errorText(error)) })
    return () => { alive = false }
  }, [categoryId])

  useEffect(() => { setVisible(PAGE_SIZE) }, [query, rarity, favOnly, supportedOnly, sort])

  const rarities = useMemo(() => {
    if (!detail) return [] as Array<{ id: string; label: string; count: number }>
    const map = new Map<string, { label: string; count: number }>()
    for (const item of detail.items) {
      const cur = map.get(item.rarity) || { label: item.rarityLabel, count: 0 }
      cur.count++
      map.set(item.rarity, cur)
    }
    return Array.from(map.entries()).map(([id, v]) => ({ id, ...v })).sort((a, b) => rarityRank(b.id) - rarityRank(a.id) || a.label.localeCompare(b.label, 'ru'))
  }, [detail])

  const filtered = useMemo(() => {
    if (!detail) return [] as ItemSummary[]
    const q = query.trim().toLowerCase()
    let list = detail.items.filter((item) => {
      if (rarity !== 'all' && item.rarity !== rarity) return false
      if (favOnly && !favoriteIds.has(item.id)) return false
      if (supportedOnly && item.installable === 'none') return false
      if (!q) return true
      const hay = `${item.name} ${item.description} ${item.itemType} ${item.sourceLabel || ''} ${item.rarityLabel}`.toLowerCase()
      return q.split(/\s+/).every((part) => hay.includes(part))
    })
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'ru')
      if (sort === 'rarity') return compareByRarity(a, b)
      return 0
    })
    return list
  }, [detail, query, rarity, favOnly, supportedOnly, sort, favoriteIds])

  const selectedItem = detail && selectedId ? detail.items.find((i) => i.id === selectedId) || null : null
  const existing = Boolean(detail && configs.some((c) => c.category === categoryId && c.targetId === selectedId))

  const buildSummary = (): ApplySummary | null => {
    if (!detail || !selectedItem) return null
    const warnings: string[] = []
    if (selectedItem.installable === 'none') warnings.push(selectedItem.supportNote)
    if (!detail.meta.installable) warnings.push('Категория пока доступна только для каталога и предпросмотра: при загрузке пака эта конфигурация будет пропущена.')
    return {
      category: categoryId,
      targetId: selectedItem.id,
      title: selectedItem.name,
      subtitle: `${detail.meta.title} · ${selectedItem.itemType}`,
      imageUrl: selectedItem.imageUrl,
      selections: [{ itemId: selectedItem.id, itemName: selectedItem.name, imageUrl: selectedItem.imageUrl, support: selectedItem.installable }],
      rows: [{ key: selectedItem.id, label: detail.meta.title, name: selectedItem.name, imageUrl: selectedItem.imageUrl, support: selectedItem.installable }],
      warnings,
      supportLevel: selectedItem.installable
    }
  }

  const summary = applyOpen ? buildSummary() : null

  const confirmSave = async (): Promise<void> => {
    const s = buildSummary()
    if (!s || !detail) return
    setSaving(true)
    try {
      const saved = await window.dota.saveConfig({
        category: categoryId,
        targetId: s.targetId,
        title: s.title,
        subtitle: s.subtitle,
        imageUrl: s.imageUrl,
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
        <EmptyState icon={<AlertTriangle className="h-7 w-7" />} title="Не удалось открыть категорию" description={loadError} action={<button type="button" onClick={onBack} className="btn btn-ghost"><ArrowLeft className="h-4 w-4" /> Назад</button>} />
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="mx-auto w-full max-w-[1480px] px-7 pt-6 xl:px-9">
        <div className="skeleton h-5 w-44" />
        <div className="skeleton mt-4 h-[138px] w-full rounded-[24px]" />
        <div className="mt-6 grid grid-cols-3 gap-4">{Array.from({ length: 6 }).map((_, i) => <SkeletonCard key={i} />)}</div>
      </div>
    )
  }

  const meta = detail.meta
  const filtersActive = Boolean(query || rarity !== 'all' || favOnly || supportedOnly)
  const reset = (): void => { setQuery(''); setRarity('all'); setFavOnly(false); setSupportedOnly(false) }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-8 pt-5 xl:px-9">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-500">
              <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white">
                <ChevronLeft className="h-4 w-4" /> Категории
              </button>
              <span className="text-slate-700">/</span>
              <span className="text-slate-300">{meta.title}</span>
              {editConfig && <span className="ml-2 rounded-md border border-sky-450/25 bg-sky-450/10 px-2 py-0.5 text-[10.5px] font-bold text-sky-450">Редактирование из пака</span>}
            </div>
          </div>

          <div className="glass-strong relative overflow-hidden rounded-[26px] border border-sakura-200/[0.14] p-6 shadow-[0_28px_60px_-38px_rgba(0,0,0,0.95)]">
            <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full opacity-30 blur-3xl" style={{ background: meta.accent }} />
            <div className="pointer-events-none absolute -bottom-24 left-1/3 h-52 w-52 rounded-full bg-sakura-500/15 blur-3xl" />
            <div className="pointer-events-none absolute inset-0 opacity-[0.13] [background-image:linear-gradient(rgba(255,255,255,0.14)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.14)_1px,transparent_1px)] [background-size:38px_38px] [mask-image:linear-gradient(90deg,transparent_10%,black)]" />
            <SakuraSprig className="pointer-events-none absolute -right-3 -top-4 h-36 w-36 text-sakura-200/45" />
            <div className="relative flex flex-wrap items-center gap-5">
              <div className="relative flex h-[78px] w-[78px] shrink-0 items-center justify-center rounded-[24px] border shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_16px_32px_-20px_rgba(0,0,0,0.9)]" style={{ color: meta.accent, background: `linear-gradient(145deg, ${meta.accent}2b, ${meta.accent}0d)`, borderColor: `${meta.accent}46` }}>
                <CategoryIcon name={meta.icon} className="h-9 w-9" />
                <SakuraBlossom className="absolute -right-2.5 -top-2.5 h-6 w-6 text-sakura-200/85 drop-shadow-[0_0_10px_rgba(255,134,180,0.55)]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="eyebrow flex items-center gap-2">Категория косметики <span className="h-px w-6 bg-sakura-300/40" /></div>
                <h1 className="text-gradient-sakura mt-1 text-[31px] font-black leading-tight tracking-[-0.04em]">{meta.title}</h1>
                <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-slate-400">{meta.description}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Pill>{detail.items.length.toLocaleString('ru-RU')} {plural(detail.items.length, ['предмет', 'предмета', 'предметов'])}</Pill>
                  <SupportBadge level={meta.installable ? 'full' : 'none'} short={false} />
                  {meta.installable && <span className="text-[11.5px] text-slate-500">{meta.supportNote}</span>}
                </div>
              </div>
              {(meta.previewUrls?.length || 0) > 0 && (
                <div className="pointer-events-none relative hidden h-[120px] w-[210px] shrink-0 lg:block">
                  {meta.previewUrls!.slice(0, 3).map((url, i) => (
                    <div
                      key={`${url}-${i}`}
                      className="absolute overflow-hidden rounded-[15px] border border-white/15 bg-ink-800 shadow-[0_18px_34px_-18px_rgba(0,0,0,0.95)]"
                      style={{ width: 82, height: 104, right: 12 + i * 38, top: 6 + (i === 1 ? 12 : i === 2 ? 24 : 0), transform: `rotate(${i === 0 ? -7 : i === 1 ? 2 : 8}deg)`, zIndex: 3 - i }}
                    >
                      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(255,179,209,0.22),rgba(24,14,44,0.9)_70%)]" />
                      <GameImage src={url} alt="" className="absolute inset-0 !bg-transparent" imgClassName="object-contain p-1.5 drop-shadow-[0_6px_8px_rgba(0,0,0,0.55)]" />
                    </div>
                  ))}
                </div>
              )}
              {selectedItem && (
                <div className="relative flex max-w-[280px] items-center gap-3 rounded-2xl border border-sakura-300/30 bg-gradient-to-r from-sakura-400/[0.14] to-moon-400/[0.07] px-3.5 py-3 shadow-[0_12px_28px_-20px_rgba(244,95,153,0.8)]">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sakura-200/25 bg-sakura-400/15 text-sakura-100">
                    <SakuraBlossom className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-[0.13em] text-sakura-200/85">Выбрано</div>
                    <div className="mt-0.5 truncate text-[12.5px] font-bold text-white">{selectedItem.name}</div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {!meta.installable && (
            <Callout tone="warn" className="mt-4">
              <span className="font-bold text-amber-200">{meta.title}: установка пока не поддерживается.</span> Каталог и превью строятся по реальным ресурсам игры. Конфигурацию можно сохранить в пак, но при загрузке она будет пропущена с понятным отчётом — оригиналы Dota 2 не изменятся.
            </Callout>
          )}

          <div className="panel mb-4 mt-5 flex flex-wrap items-center gap-2 p-3">
            <label className="field min-w-[220px] flex-1 !h-[38px]">
              <Search className="h-4 w-4 shrink-0 text-slate-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Поиск: ${meta.title.toLowerCase()}…`} aria-label="Поиск по категории" />
            </label>
            <select className="select-dark !h-[38px] !text-[12.5px]" value={rarity} onChange={(e) => setRarity(e.target.value)} aria-label="Фильтр по редкости">
              <option value="all">Любая редкость</option>
              {rarities.map((r) => <option key={r.id} value={r.id}>{r.label} ({r.count})</option>)}
            </select>
            {meta.installable && (
              <button type="button" onClick={() => setSupportedOnly((v) => !v)} className={cn('chip !h-[38px]', supportedOnly && 'chip-active')}>
                <ShieldCheck className="h-3.5 w-3.5" /> С поддержкой установки
              </button>
            )}
            <button type="button" onClick={() => setFavOnly((v) => !v)} className={cn('chip !h-[38px]', favOnly && 'chip-active')}>
              <Heart className={cn('h-3.5 w-3.5', favOnly && 'fill-current')} /> Избранные
            </button>
            <div className="relative flex items-center">
              <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500" />
              <select className="select-dark !h-[38px] !pl-8 !text-[12.5px]" value={sort} onChange={(e) => setSort(e.target.value as CatSort)} aria-label="Сортировка">
                <option value="rarity">Сначала Immortal</option>
                <option value="name">По названию</option>
                <option value="catalog">По каталогу</option>
              </select>
            </div>
          </div>

          <div className="mb-3.5 flex items-center justify-between px-1 text-[12px]">
            <span className="text-slate-500">
              Найдено <span className="font-bold text-slate-200">{filtered.length.toLocaleString('ru-RU')}</span> из {detail.items.length.toLocaleString('ru-RU')} {plural(detail.items.length, ['предмета', 'предметов', 'предметов'])}
            </span>
            {filtersActive && (
              <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-ember-400 transition-colors hover:bg-ember-500/10 hover:text-ember-300">
                <RotateCcw className="h-3.5 w-3.5" /> Сбросить фильтры
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Search className="h-7 w-7" />}
              title="Ничего не найдено"
              description="В этой категории нет предметов по выбранным условиям. Попробуйте изменить запрос или сбросить фильтры."
              action={<button type="button" onClick={reset} className="btn btn-ghost"><RotateCcw className="h-4 w-4" /> Сбросить фильтры</button>}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {filtered.slice(0, visible).map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    selected={selectedId === item.id}
                    favorite={favoriteIds.has(item.id)}
                    onSelect={() => setSelectedId((cur) => (cur === item.id ? null : item.id))}
                    onFavorite={(e) => onToggleItemFavorite(item.id, e)}
                  />
                ))}
              </div>
              {visible < filtered.length && (
                <div className="mt-6 flex justify-center">
                  <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="btn btn-ghost">
                    Показать ещё · осталось {(filtered.length - visible).toLocaleString('ru-RU')}
                  </button>
                </div>
              )}
              <div className="mt-4 text-center text-[11.5px] text-slate-600">
                Показано {Math.min(visible, filtered.length).toLocaleString('ru-RU')} из {filtered.length.toLocaleString('ru-RU')}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-white/[0.065] bg-ink-925/92 px-7 py-4 backdrop-blur-xl xl:px-9">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border', selectedItem ? 'border-ember-500/30 bg-ember-500/12 text-ember-400' : 'border-white/[0.06] bg-white/[0.03] text-slate-600')}>
            <CategoryIcon name={meta.icon} className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-extrabold text-slate-100">
              {selectedItem ? selectedItem.name : 'Предмет пока не выбран'}
            </div>
            <div className="mt-0.5 truncate text-[11.5px] text-slate-500">
              {selectedItem ? `${meta.title} · ${selectedItem.supportNote}` : `Выберите один предмет в категории «${meta.title}» и нажмите «Применить».`}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {editConfig && <button type="button" onClick={onBack} className="btn btn-ghost">Отмена</button>}
          <button
            type="button"
            disabled={!selectedItem}
            onClick={() => setApplyOpen(true)}
            className="btn btn-primary btn-lg min-w-[190px]"
            title={!selectedItem ? 'Сначала выберите предмет' : 'Открыть окно подтверждения'}
          >
            <PackagePlus className="h-[18px] w-[18px]" strokeWidth={2.4} /> Применить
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
