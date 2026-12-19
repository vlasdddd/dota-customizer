import { useMemo, useState, type JSX, type MouseEvent } from 'react'
import {
  ArrowRight, ArrowUpDown, ChevronLeft, ChevronRight, Database, Filter, PackageOpen, RotateCcw, Search, ShieldCheck, SlidersHorizontal, Sparkles
} from 'lucide-react'
import type { Attr, CategoryId, CategoryMeta, HeroSummary } from '@shared/types'
import { ATTR_COLORS, ATTR_LABELS, COMPLEXITY_LABELS, ROLE_LABELS } from '@shared/categories'
import { CategoryIcon } from '../lib/icons'
import { cn, countLabel, plural, supportMeta } from '../lib/format'
import { EmptyState, FavoriteButton, GameImage, Pill } from '../components/ui'

function CategoryHeroBanner({ heroes, onOpen, count }: { heroes: HeroSummary[]; onOpen: () => void; count: number }): JSX.Element {
  const picks = ['invoker', 'queenofpain', 'pudge', 'antimage']
    .map((id) => heroes.find((h) => h.id === id))
    .filter((h): h is HeroSummary => Boolean(h))
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative block w-full overflow-hidden rounded-[26px] border border-white/[0.1] bg-ink-875/80 text-left transition-all duration-300 hover:border-ember-400/45 hover:shadow-[0_34px_80px_-32px_rgba(234,180,90,0.42)]"
    >
      <div className="absolute inset-0 bg-[radial-gradient(620px_300px_at_10%_0%,rgba(234,180,90,0.19),transparent_62%),radial-gradient(560px_360px_at_92%_28%,rgba(139,108,255,0.24),transparent_66%),linear-gradient(115deg,#151d3c_0%,#0c132b_48%,#080d1d_100%)]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.28] [background-image:linear-gradient(rgba(188,205,255,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(188,205,255,0.08)_1px,transparent_1px)] [background-size:44px_44px] [mask-image:linear-gradient(90deg,transparent_30%,black)]" />

      <div className="relative flex min-h-[238px] flex-col justify-between gap-8 p-7 sm:flex-row sm:items-center sm:p-8">
        <div className="relative z-10 max-w-[520px]">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="ember"><Sparkles className="h-3.5 w-3.5" /> Главный раздел</Pill>
            <Pill>Установка в игру</Pill>
          </div>
          <h2 className="mt-4 text-[30px] font-black leading-[1.05] tracking-[-0.035em] text-white">Герои Dota 2</h2>
          <p className="mt-2.5 max-w-[440px] text-[13.5px] leading-relaxed text-slate-400">
            {countLabel(count, ['герой', 'героя', 'героев'])} и их реальные слоты из ресурсов игры. Собирайте образ по частям: от причёски и плаща до оружия и уникальных призывов.
          </p>
          <div className="mt-5 inline-flex items-center gap-2.5 rounded-[14px] bg-gradient-to-r from-ember-300 via-ember-400 to-ember-500 px-4 py-2.5 text-[13px] font-extrabold text-[#171326] shadow-[0_16px_34px_-12px_rgba(234,180,90,0.9),inset_0_1px_0_rgba(255,255,255,0.45)] transition-transform duration-200 group-hover:translate-x-0.5">
            Открыть каталог героев <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={2.4} />
          </div>
        </div>

        <div className="relative z-10 h-[180px] w-full max-w-[430px] shrink-0 sm:h-[200px]">
          <div className="absolute inset-0 flex items-end justify-end">
            {picks.map((hero, i) => (
              <div
                key={hero.id}
                className="relative overflow-hidden rounded-[20px] border border-white/15 bg-ink-800 shadow-[0_26px_54px_-20px_rgba(0,0,0,0.92),0_0_0_1px_rgba(255,255,255,0.04)] transition-transform duration-500"
                style={{
                  width: i === 0 ? 156 : 132,
                  height: i === 0 ? 200 : 172,
                  marginLeft: i === 0 ? 0 : -26,
                  zIndex: 10 - i,
                  transform: `rotate(${i === 0 ? -5 : i === 1 ? 2 : i === 2 ? -1 : 5}deg) translateY(${i === 0 ? 0 : i === 1 ? 6 : i === 2 ? 12 : 20}px)`,
                  order: i
                }}
              >
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,#2a3868,#111936_75%)]" />
                <GameImage src={hero.imageUrl} alt={hero.name} className="h-full w-full" imgClassName="object-cover object-top" eager />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950/80 via-transparent to-transparent" />
                <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/10" />
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute -inset-8 -z-0 rounded-full bg-violet-450/15 blur-3xl" />
        </div>
      </div>
    </button>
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
  const heroMeta = categories.find((c) => c.id === 'heroes')
  const rest = categories.filter((c) => c.id !== 'heroes')
  const totalItems = categories.filter((c) => c.id !== 'heroes').reduce((sum, c) => sum + c.count, 0)
  return (
    <div className="scroll-thin h-full overflow-y-auto overscroll-contain">
      <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-14 pt-7 xl:px-9">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Создать пак · Шаг 1</div>
          <h1 className="mt-1.5 text-[32px] font-black leading-tight tracking-[-0.035em] text-white">Что будем менять?</h1>
          <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-slate-400">
            Выберите категорию косметики. Для героев откроется каталог со слотами, для остальных — подборка предметов из установленной Dota 2.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-xl border border-white/[0.065] bg-white/[0.03] px-3.5 py-2.5 text-[12px] text-slate-400 md:flex">
            <Database className="h-4 w-4 text-ember-400" />
            <span><span className="font-bold text-slate-200">{heroes.length}</span> героев</span>
            <span className="text-slate-700">·</span>
            <span><span className="font-bold text-slate-200">{totalItems.toLocaleString('ru-RU')}</span> предметов</span>
          </div>
          {packCount > 0 && (
            <button type="button" onClick={onOpenPack} className="btn btn-outline">
              <PackageOpen className="h-4 w-4" /> В паке: {packCount}
            </button>
          )}
        </div>
      </div>

      <CategoryHeroBanner heroes={heroes} onOpen={onOpenHeroes} count={heroMeta?.count ?? heroes.length} />

      <div className="mb-4 mt-8 flex items-center justify-between">
        <div>
          <h2 className="text-[18px] font-extrabold tracking-[-0.025em] text-white">Другие категории</h2>
          <p className="mt-0.5 text-[12.5px] text-slate-500">Эффекты и косметика, которые не привязаны к конкретному герою</p>
        </div>
        <div className="hidden items-center gap-2 text-[11.5px] text-slate-500 lg:flex">
          <ShieldCheck className="h-4 w-4 text-mint-400" /> Ресурсы читаются только из вашей Dota 2
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {rest.map((cat, index) => {
          const meta = supportMeta(cat.installable ? 'full' : 'none')
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onOpenCategory(cat.id)}
              style={{ animationDelay: `${60 + index * 35}ms` }}
              className="group animate-fade-up relative flex min-h-[196px] flex-col overflow-hidden rounded-[22px] border border-white/[0.085] bg-ink-875/85 p-5 text-left transition-all duration-250 hover:-translate-y-1 hover:border-ember-400/30 hover:bg-ink-850 hover:shadow-[0_28px_54px_-28px_rgba(0,0,0,0.95),0_0_0_1px_rgba(234,180,90,0.08)]"
            >
              <div className="pointer-events-none absolute inset-x-5 top-0 h-px opacity-50 transition-opacity duration-300 group-hover:opacity-100" style={{ background: `linear-gradient(90deg, transparent, ${cat.accent}, transparent)` }} />
              <div
                className="pointer-events-none absolute -right-14 -top-14 h-36 w-36 rounded-full opacity-0 blur-3xl transition-opacity duration-300 group-hover:opacity-30"
                style={{ background: cat.accent }}
              />
              <div className="relative flex items-start justify-between gap-3">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-[13px] border transition-transform duration-300 group-hover:scale-105"
                  style={{ color: cat.accent, background: `${cat.accent}16`, borderColor: `${cat.accent}30` }}
                >
                  <CategoryIcon name={cat.icon} className="h-[21px] w-[21px]" />
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-bold"
                  style={{ color: meta.text, background: meta.bg, borderColor: meta.border }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.dot }} />
                  {cat.installable ? 'Установка доступна' : 'Скоро'}
                </span>
              </div>
              <div className="relative mt-4 flex-1">
                <h3 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">{cat.title}</h3>
                <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-slate-500">{cat.description}</p>
              </div>
              <div className="relative mt-4 flex items-center justify-between border-t border-white/[0.055] pt-3.5">
                <span className="text-[11.5px] font-bold text-slate-500">
                  {countLabel(cat.count, ['предмет', 'предмета', 'предметов'])}
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.035] text-slate-400 transition-all duration-200 group-hover:border-ember-500/35 group-hover:bg-ember-500/15 group-hover:text-ember-400">
                  <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
                </span>
              </div>
            </button>
          )
        })}
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[11.5px] text-slate-600">
        <span className="inline-flex items-center gap-1.5"><Database className="h-3.5 w-3.5" /> Только ресурсы установленной Dota 2</span>
        <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5" /> Без изменения Steam и исполняемых файлов игры</span>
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
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white">
              <ChevronLeft className="h-4 w-4" /> Категории
            </button>
            <ChevronRight className="h-3.5 w-3.5 text-slate-700" />
            <span className="text-slate-300">Герои</span>
          </div>
          <div className="flex items-center gap-3">
            <h1 className="text-[30px] font-black leading-tight tracking-[-0.035em] text-white">Герои Dota 2</h1>
            <span className="rounded-full border border-white/[0.07] bg-white/[0.04] px-2.5 py-1 text-[11.5px] font-bold text-slate-400">{heroes.length}</span>
          </div>
          <p className="mt-1.5 text-[13.5px] text-slate-400">Выберите героя, чтобы открыть его слоты и собрать косметику из ресурсов игры.</p>
        </div>
        <div className="flex items-center gap-2 text-[11.5px] text-slate-500">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2">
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
        <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.05] pt-3 text-[12px]">
          <span className="text-slate-500">
            Найдено <span className="font-bold text-slate-200">{filtered.length}</span> {plural(filtered.length, ['герой', 'героя', 'героев'])}
          </span>
          {filtersActive && (
            <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-ember-400 transition-colors hover:bg-ember-500/10 hover:text-ember-300">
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
                className="group animate-fade-up relative aspect-[164/218] overflow-hidden rounded-[18px] border border-white/[0.07] bg-ink-850 text-left transition-all duration-250 hover:-translate-y-1.5 hover:border-white/[0.2] hover:shadow-[0_26px_50px_-24px_rgba(0,0,0,0.95)]"
              >
                <GameImage
                  src={hero.imageUrl}
                  alt={hero.name}
                  className="absolute inset-0 h-full w-full"
                  imgClassName="object-cover object-top transition-transform duration-500 group-hover:scale-[1.06]"
                  fallback={<div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_50%_30%,#26345f,#070c18)]"><span className="text-4xl font-black text-white/15">{hero.name.slice(0, 1)}</span></div>}
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/25 to-black/25" />
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-45 mix-blend-screen"
                  style={{ background: `radial-gradient(120px 80px at 20% 0%, ${color}, transparent 72%)` }}
                />

                <span
                  className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-extrabold leading-none backdrop-blur-md"
                  style={{ color, background: 'rgba(8,12,28,0.55)', borderColor: `${color}45` }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
                  {hero.attrLabel}
                </span>
                <FavoriteButton active={favoriteIds.has(hero.id)} onClick={(e) => onToggleFavorite(hero, e)} size="sm" className="absolute right-2.5 top-2.5" />

                <div className="absolute inset-x-0 bottom-0 p-3.5">
                  <div className="mb-1.5 flex items-center gap-1" title={`Сложность: ${COMPLEXITY_LABELS[hero.complexity]}`}>
                    {[1, 2, 3].map((n) => (
                      <span key={n} className={cn('h-1 w-4 rounded-full', n <= hero.complexity ? 'bg-ember-400' : 'bg-white/15')} />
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
