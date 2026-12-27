import { useMemo, useState, type JSX, type MouseEvent } from 'react'
import {
  ArrowRight, ArrowUpDown, ChevronLeft, ChevronRight, Database, Filter, PackageOpen, RotateCcw, Search, ShieldCheck, SlidersHorizontal
} from 'lucide-react'
import type { Attr, CategoryId, CategoryMeta, HeroSummary } from '@shared/types'
import { ATTR_COLORS, ATTR_LABELS, COMPLEXITY_LABELS, ROLE_LABELS } from '@shared/categories'
import { CategoryIcon } from '../lib/icons'
import { cn, countLabel, plural } from '../lib/format'
import { EmptyState, FavoriteButton, GameImage } from '../components/ui'
import { SakuraBlossom, SakuraHeroArt, SakuraSprig, StarBurst, StarCluster } from '../components/Decor'

function CategoryArtwork({ urls, isHeroes }: { urls: string[]; isHeroes: boolean }): JSX.Element {
  const cards = urls.slice(0, 3)
  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 w-[64%] overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_44%)]">
      <div className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/[0.08] blur-3xl transition-opacity duration-500 group-hover:opacity-100" />
      <div className="absolute right-0 top-1/2 h-40 w-40 -translate-y-1/2 rounded-full border border-white/[0.06]" />
      <div className="absolute right-7 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full border border-dashed border-white/[0.08] transition-transform duration-700 group-hover:scale-105" />
      <StarCluster className="absolute -right-4 -top-5 h-32 w-32 text-white/40 transition-transform duration-700 group-hover:rotate-6 group-hover:scale-105" />
      <SakuraSprig className="absolute -right-3 -top-3 h-28 w-28 text-white/55 drop-shadow-[0_0_10px_rgba(255,255,255,0.18)] transition-transform duration-700 group-hover:rotate-6 group-hover:scale-105" />
      {cards.length > 0 && cards.map((url, i) => {
        const rotate = i === 0 ? -8 : i === 1 ? 2 : 9
        const right = 8 + i * 41
        const top = 36 + (i === 1 ? 20 : i === 2 ? 48 : 0)
        return (
          <div
            key={`${url}-${i}`}
            className="absolute overflow-hidden rounded-[15px] border border-white/15 bg-ink-800 shadow-[0_20px_36px_-18px_rgba(0,0,0,0.98),0_0_0_1px_rgba(255,255,255,0.04)] transition-all duration-500 ease-out group-hover:-translate-y-2 group-hover:border-white/40"
            style={{ width: 84, height: 112, right, top, zIndex: 3 - i, transform: `rotate(${rotate}deg)` }}
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,rgba(255,255,255,0.15),rgba(18,18,22,0.94)_72%)]" />
            <GameImage
              src={url}
              alt=""
              className="absolute inset-0 !bg-transparent"
              imgClassName={isHeroes ? 'object-cover object-top' : 'object-contain p-1.5 drop-shadow-[0_6px_8px_rgba(0,0,0,0.55)]'}
              fallback={<div className="flex h-full w-full items-center justify-center text-white/25"><SakuraBlossom className="h-8 w-8" /></div>}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/70 to-transparent" />
          </div>
        )
      })}
      {cards.length === 0 && (
        <div className="absolute right-12 top-1/2 flex h-28 w-28 -translate-y-1/2 items-center justify-center rounded-[26px] border border-white/10 bg-white/[0.04] text-white/25">
          <SakuraBlossom className="h-14 w-14" />
        </div>
      )}
    </div>
  )
}

export function CreateCategories({
  categories,
  heroes,
  onOpenCategory,
  onOpenHeroes,
  packCount,
  onOpenPack
}: {
  categories: CategoryMeta[]
  heroes: HeroSummary[]
  onOpenCategory: (id: CategoryId) => void
  onOpenHeroes: () => void
  packCount: number
  onOpenPack: () => void
}): JSX.Element {
  const totalItems = categories.filter((c) => c.id !== 'heroes').reduce((sum, c) => sum + c.count, 0)
  const picks = ['invoker', 'queenofpain', 'pudge']
    .map((id) => heroes.find((h) => h.id === id))
    .filter((h): h is HeroSummary => Boolean(h))
  return (
    <div className="scroll-thin h-full overflow-y-auto overscroll-contain">
      <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-14 pt-6 xl:px-9">
        {/* Hero-баннер в духе монохромной ночной сакуры */}
        <section className="relative mb-7 overflow-hidden rounded-[28px] border border-white/[0.09] bg-[linear-gradient(115deg,#111115_0%,#0a0a0d_46%,#070709_100%)] shadow-[0_36px_84px_-46px_rgba(0,0,0,0.98),inset_0_1px_0_rgba(255,255,255,0.07)]">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
          <div className="pointer-events-none absolute -left-24 top-1/2 h-80 w-80 -translate-y-1/2 rounded-full bg-white/[0.06] blur-3xl" />
          <StarCluster className="pointer-events-none absolute right-4 top-2 h-40 w-40 text-white/25" />
          <div className="pointer-events-none absolute right-10 top-6 hidden h-32 w-32 rounded-full border border-dashed border-white/[0.08] [animation:orbit_50s_linear_infinite] lg:block" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-[0.18] [background-image:linear-gradient(rgba(255,255,255,0.12)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.12)_1px,transparent_1px)] [background-size:42px_42px] [mask-image:linear-gradient(90deg,transparent,black)]" />

          <div className="relative flex min-h-[272px] flex-col md:flex-row md:items-stretch">
            <div className="relative h-[248px] w-full shrink-0 overflow-hidden md:h-auto md:w-[330px] lg:w-[380px]">
              <SakuraHeroArt className="sakura-art absolute inset-0 h-full w-full" />
              <div className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-[#0b0b0e]/55 to-transparent" />
              <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-24 bg-gradient-to-r from-transparent to-[#0a0a0d] md:block" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0a0a0d] via-[#0a0a0d]/55 to-transparent md:hidden" />
            </div>

            <div className="relative z-10 flex flex-1 flex-col justify-center px-6 py-6 md:-ml-6 md:pl-0 lg:px-9">
              <div className="eyebrow flex items-center gap-2">
                <SakuraBlossom className="h-4 w-4 text-white" /> Создать пак
              </div>
              <div className="mt-2.5 select-none">
                <span className="wordmark block text-[36px] leading-[0.95] lg:text-[44px]">Dota</span>
                <span className="block bg-gradient-to-r from-white via-white to-white/45 bg-clip-text text-[36px] font-black uppercase leading-[0.95] tracking-[0.16em] text-transparent lg:text-[44px]">Customizer</span>
              </div>
              <p className="mt-3.5 max-w-lg text-[13px] leading-relaxed text-slate-400">
                Ночная коллекция косметики героев и мира Dota 2. Соберите свой образ из ресурсов установленной игры и добавьте его в общий пак.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-[11.5px] text-slate-400">
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2">
                  <Database className="h-3.5 w-3.5 text-white/70" />
                  <span><span className="font-bold text-white">{heroes.length}</span> героев</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2">
                  <SakuraBlossom className="h-3.5 w-3.5 text-white/75" />
                  <span><span className="font-bold text-white">{totalItems.toLocaleString('ru-RU')}</span> предметов</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-mint-400/90" /> Только клиентская косметика
                </span>
              </div>
            </div>
          </div>
        </section>

        <div className="mb-4 flex flex-wrap items-end justify-between gap-4 px-1">
          <div>
            <div className="eyebrow flex items-center gap-2">
              Каталог <span className="h-px w-8 bg-gradient-to-r from-white/40 to-transparent" />
            </div>
            <h1 className="text-gradient-star mt-1 text-[30px] font-black leading-tight tracking-[-0.04em]">Выберите категорию</h1>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] font-semibold text-slate-400">{categories.length} разделов</span>
            {packCount > 0 && (
              <button type="button" onClick={onOpenPack} className="btn btn-outline btn-sm !h-[34px]">
                <PackageOpen className="h-4 w-4" /> В паке: {packCount}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {categories.map((cat, index) => {
            const isHeroes = cat.id === 'heroes'
            const count = isHeroes ? heroes.length : cat.count
            const artworkUrls = isHeroes ? picks.map((h) => h.imageUrl) : (cat.previewUrls || [])
            return (
              <button
                key={cat.id}
                type="button"
                aria-label={isHeroes ? 'Открыть каталог героев' : `Открыть категорию ${cat.title}`}
                onClick={() => (isHeroes ? onOpenHeroes() : onOpenCategory(cat.id))}
                style={{ animationDelay: `${60 + index * 45}ms` }}
                className="group card-lift sheen-on-hover relative flex min-h-[238px] animate-fade-up flex-col overflow-hidden rounded-[24px] border border-white/[0.085] bg-[linear-gradient(155deg,rgba(32,32,38,0.85)_0%,rgba(17,17,21,0.95)_46%,rgba(8,8,10,0.98)_100%)] p-5 text-left hover:-translate-y-1.5 hover:border-white/[0.26] hover:shadow-[0_30px_60px_-28px_rgba(0,0,0,0.98),0_0_36px_-18px_rgba(255,255,255,0.35)]"
              >
                <div className="pointer-events-none absolute inset-x-5 top-0 h-px opacity-80" style={{ background: `linear-gradient(90deg, transparent, ${cat.accent}cc, rgba(255,255,255,0.75), transparent)` }} />
                <div className="pointer-events-none absolute -left-12 -top-16 h-40 w-40 rounded-full opacity-[0.14] blur-3xl transition-opacity duration-500 group-hover:opacity-30" style={{ background: cat.accent }} />
                <CategoryIcon name={cat.icon} className="pointer-events-none absolute -bottom-6 right-2 h-32 w-32 text-white/[0.035] transition-transform duration-700 group-hover:-rotate-6 group-hover:scale-110" />
                <CategoryArtwork urls={artworkUrls} isHeroes={isHeroes} />

                <div className="relative flex items-start justify-between gap-3">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-[15px] border shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_24px_-16px_rgba(0,0,0,0.9)] backdrop-blur-md transition-all duration-300 group-hover:rotate-[-4deg] group-hover:scale-105"
                    style={{ color: cat.accent, background: `linear-gradient(145deg, ${cat.accent}2e, ${cat.accent}10)`, borderColor: `${cat.accent}44` }}
                  >
                    <CategoryIcon name={cat.icon} className="h-[22px] w-[22px]" />
                  </div>
                </div>
                <div className="relative mt-4 max-w-[60%] flex-1">
                  <h3 className="text-[17px] font-extrabold leading-tight tracking-[-0.025em] text-white transition-colors duration-200">{cat.title}</h3>
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-slate-400/95">{cat.description}</p>
                </div>
                <div className="relative mt-3.5 flex items-center justify-between border-t border-white/[0.08] pt-3">
                  <span className="text-[11.5px] font-bold text-slate-300">
                    {countLabel(count, isHeroes ? ['герой', 'героя', 'героев'] : ['предмет', 'предмета', 'предметов'])}
                  </span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05] text-white/80 transition-all duration-200 group-hover:border-white group-hover:bg-white group-hover:text-[#0a0a0c] group-hover:shadow-[0_0_20px_-4px_rgba(255,255,255,0.55)]">
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={2.2} />
                  </span>
                </div>
              </button>
            )
          })}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3 text-[11.5px] text-slate-500">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-mint-400/85" /> Только клиентская косметика</span>
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-mint-400/85" /> Steam и файлы игры не изменяются</span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-white/45"><SakuraBlossom className="h-4 w-4 text-white/70" /> Ночная сакура</span>
        </div>
      </div>
    </div>
  )
}

type SortKey = 'order' | 'name' | 'easy' | 'hard'
const ATTRS: Array<{ id: Attr | 'all-attrs'; label: string }> = [
  { id: 'all-attrs', label: 'Все' },
  { id: 'str', label: 'Сила' },
  { id: 'agi', label: 'Ловкость' },
  { id: 'int', label: 'Интеллект' },
  { id: 'all', label: 'Универсальные' }
]

export function HeroCatalog({
  heroes,
  favoriteIds,
  onBack,
  onOpenHero,
  onToggleFavorite
}: {
  heroes: HeroSummary[]
  favoriteIds: Set<string>
  onBack: () => void
  onOpenHero: (id: string) => void
  onToggleFavorite: (hero: HeroSummary, e: MouseEvent) => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [attr, setAttr] = useState<Attr | 'all-attrs'>('all-attrs')
  const [role, setRole] = useState('all')
  const [complexity, setComplexity] = useState('all')
  const [sort, setSort] = useState<SortKey>('order')
  const [onlyFavorites, setOnlyFavorites] = useState(false)

  const roles = useMemo(() => Array.from(new Set(heroes.flatMap((h) => h.roles))), [heroes])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = heroes.filter((hero) => {
      if (onlyFavorites && !favoriteIds.has(hero.id)) return false
      if (attr !== 'all-attrs' && hero.attr !== attr) return false
      if (role !== 'all' && !hero.roles.includes(role)) return false
      if (complexity !== 'all' && String(hero.complexity) !== complexity) return false
      if (!q) return true
      const haystack = [hero.name, hero.id, hero.key, ATTR_LABELS[hero.attr], ...hero.roles.map((r) => `${r} ${ROLE_LABELS[r] || ''}`)].join(' ').toLowerCase()
      return q.split(/\s+/).every((part) => haystack.includes(part))
    })
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'ru')
      if (sort === 'easy') return a.complexity - b.complexity || a.name.localeCompare(b.name, 'ru')
      if (sort === 'hard') return b.complexity - a.complexity || a.name.localeCompare(b.name, 'ru')
      return a.heroId - b.heroId
    })
    return list
  }, [heroes, query, attr, role, complexity, sort, onlyFavorites, favoriteIds])

  const filtersActive = Boolean(query || attr !== 'all-attrs' || role !== 'all' || complexity !== 'all' || onlyFavorites)
  const reset = (): void => {
    setQuery('')
    setAttr('all-attrs')
    setRole('all')
    setComplexity('all')
    setOnlyFavorites(false)
  }

  return (
    <div className="scroll-thin h-full overflow-y-auto overscroll-contain">
      <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-14 pt-6 xl:px-9">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-3 flex items-center gap-1.5 text-[12px] font-semibold text-slate-500">
              <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
                <ChevronLeft className="h-4 w-4" /> Категории
              </button>
              <ChevronRight className="h-3.5 w-3.5 text-slate-700" />
              <span className="text-slate-300">Герои</span>
            </div>
            <div className="flex items-center gap-3">
              <h1 className="text-gradient-star text-[31px] font-black leading-tight tracking-[-0.04em]">Герои Dota 2</h1>
              <span className="rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-bold text-white/70">{heroes.length}</span>
            </div>
            <p className="mt-1.5 text-[13.5px] text-slate-400">Выберите героя, чтобы открыть его слоты и собрать косметику из ресурсов игры.</p>
          </div>
          <div className="flex items-center gap-2 text-[11.5px] text-slate-400">
            <span className="glass-strong inline-flex items-center gap-1.5 rounded-xl border border-white/[0.09] px-3 py-2 shadow-[0_12px_28px_-20px_rgba(0,0,0,0.9)]">
              <ShieldCheck className="h-4 w-4 text-mint-400" /> Слоты подбираются под героя
            </span>
          </div>
        </div>

        <div className="panel mb-6 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="field min-w-[240px] flex-1">
              <Search className="h-4 w-4 shrink-0 text-slate-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск героя по имени или роли…" aria-label="Поиск героя" />
              {query && (
                <button type="button" onClick={() => setQuery('')} className="rounded-md px-1 text-[11px] font-bold text-slate-500 hover:text-white">Сброс</button>
              )}
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {ATTRS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAttr(a.id)}
                  className={cn('chip', attr === a.id && 'chip-active')}
                >
                  {a.id !== 'all-attrs' && <span className="h-2 w-2 rounded-full" style={{ background: ATTR_COLORS[a.id as Attr] }} />}
                  {a.label}
                </button>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-slate-500"><SlidersHorizontal className="h-4 w-4" /></div>
              <select className="select-dark !h-[38px] !text-[12.5px]" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Фильтр по роли">
                <option value="all">Все роли</option>
                {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}
              </select>
              <select className="select-dark !h-[38px] !text-[12.5px]" value={complexity} onChange={(e) => setComplexity(e.target.value)} aria-label="Фильтр по сложности">
                <option value="all">Любая сложность</option>
                <option value="1">Простой</option>
                <option value="2">Средний</option>
                <option value="3">Сложный</option>
              </select>
              <div className="relative flex items-center">
                <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500" />
                <select className="select-dark !h-[38px] !pl-8 !text-[12.5px]" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Сортировка">
                  <option value="order">Порядок Dota</option>
                  <option value="name">По имени</option>
                  <option value="easy">Сначала простые</option>
                  <option value="hard">Сначала сложные</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => setOnlyFavorites((v) => !v)}
                className={cn('chip !h-[38px]', onlyFavorites && 'chip-active')}
                title="Только избранные герои"
              >
                <Filter className="h-3.5 w-3.5" /> Избранные
              </button>
            </div>
          </div>
          <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[12px]">
            <span className="text-slate-500">
              Найдено <span className="font-bold text-slate-200">{filtered.length}</span> {plural(filtered.length, ['герой', 'героя', 'героев'])}
            </span>
            {filtersActive && (
              <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-white/70 transition-colors hover:bg-white/[0.08] hover:text-white">
                <RotateCcw className="h-3.5 w-3.5" /> Сбросить фильтры
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="h-7 w-7" />}
            title="Герои не найдены"
            description="Попробуйте изменить запрос или сбросить фильтры — в каталоге есть все герои из установленной Dota 2."
            action={<button type="button" onClick={reset} className="btn btn-ghost"><RotateCcw className="h-4 w-4" /> Сбросить фильтры</button>}
          />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(186px,1fr))] gap-4">
            {filtered.map((hero, index) => {
              const color = ATTR_COLORS[hero.attr]
              return (
                <button
                  key={hero.id}
                  type="button"
                  onClick={() => onOpenHero(hero.id)}
                  style={{ animationDelay: `${Math.min(index, 16) * 22}ms` }}
                  className="group animate-fade-up relative aspect-[164/218] overflow-hidden rounded-[18px] border border-white/[0.08] bg-ink-850 text-left transition-all duration-250 hover:-translate-y-1.5 hover:border-white/[0.26] hover:shadow-[0_26px_52px_-24px_rgba(0,0,0,0.98),0_0_28px_-16px_rgba(255,255,255,0.4)]"
                >
                  <GameImage
                    src={hero.imageUrl}
                    alt={hero.name}
                    className="absolute inset-0 h-full w-full"
                    imgClassName="object-cover object-top transition-transform duration-500 group-hover:scale-[1.06]"
                    fallback={<div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#24242b,#08080a)]"><span className="text-4xl font-black text-white/15">{hero.name.slice(0, 1)}</span></div>}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/25 to-black/25" />
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-40 mix-blend-screen"
                    style={{ background: `radial-gradient(120px 80px at 20% 0%, ${color}, transparent 72%)` }}
                  />

                  <span
                    className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-extrabold leading-none backdrop-blur-md"
                    style={{ color, background: 'rgba(8,8,10,0.6)', borderColor: `${color}45` }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
                    {hero.attrLabel}
                  </span>
                  <FavoriteButton active={favoriteIds.has(hero.id)} onClick={(e) => onToggleFavorite(hero, e)} size="sm" className="absolute right-2.5 top-2.5" />

                  <div className="absolute inset-x-0 bottom-0 p-3.5">
                    <div className="mb-1.5 flex items-center gap-1" title={`Сложность: ${COMPLEXITY_LABELS[hero.complexity]}`}>
                      {[1, 2, 3].map((n) => (
                        <span key={n} className={cn('h-1 w-4 rounded-full', n <= hero.complexity ? 'bg-white' : 'bg-white/20')} />
                      ))}
                      <span className="ml-1 text-[10px] font-semibold text-slate-400">{COMPLEXITY_LABELS[hero.complexity]}</span>
                    </div>
                    <h3 className="truncate text-[17px] font-black leading-tight tracking-[-0.025em] text-white">{hero.name}</h3>
                    <p className="mt-1 truncate text-[11.5px] font-medium text-slate-400">
                      {hero.roles.slice(0, 2).map((r) => ROLE_LABELS[r] || r).join(' · ')}
                      {hero.roles.length > 2 ? ` +${hero.roles.length - 2}` : ''}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
