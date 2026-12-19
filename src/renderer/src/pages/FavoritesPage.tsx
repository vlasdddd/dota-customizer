import { useState, type JSX, type MouseEvent } from 'react'
import { ArrowRight, Heart, PackagePlus, Star } from 'lucide-react'
import type { FavoritesPayload, ItemSummary } from '@shared/types'
import { ATTR_COLORS } from '@shared/categories'
import { cn, plural } from '../lib/format'
import { EmptyState, FavoriteButton, GameImage, Spinner } from '../components/ui'
import { ItemCard } from '../components/ItemCard'

export function FavoritesPage({
  favorites,
  loading,
  onOpenHero,
  onOpenItem,
  onToggleHero,
  onToggleItem,
  onGoCreate
}: {
  favorites: FavoritesPayload | null
  loading: boolean
  onOpenHero: (heroId: string) => void
  onOpenItem: (item: ItemSummary) => void
  onToggleHero: (heroId: string) => void
  onToggleItem: (itemId: string, e: MouseEvent) => void
  onGoCreate: () => void
}): JSX.Element {
  const [tab, setTab] = useState<'items' | 'heroes'>('items')
  const items = favorites?.items || []
  const heroes = favorites?.heroes || []
  const total = items.length + heroes.length

  return (
    <div className="scroll-thin h-full overflow-y-auto overscroll-contain">
      <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-14 pt-6 xl:px-9">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Избранное</div>
          <h1 className="mt-1.5 text-[32px] font-black leading-tight tracking-[-0.035em] text-white">Сохранённое</h1>
          <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-slate-400">
            Предметы и герои, отмеченные звёздочкой. Избранное хранится локально в базе SQLite и доступно без интернета.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-2xl border border-white/[0.065] bg-white/[0.03] p-1.5">
          <button
            type="button"
            onClick={() => setTab('items')}
            className={cn('inline-flex h-9 items-center gap-2 rounded-xl px-4 text-[12.5px] font-bold transition-all', tab === 'items' ? 'bg-ember-500 text-[#171326] shadow-[0_8px_20px_-10px_rgba(234,180,90,0.8)]' : 'text-slate-400 hover:bg-white/[0.055] hover:text-white')}
          >
            <Star className="h-4 w-4" /> Предметы <span className={cn('rounded-md px-1.5 py-0.5 text-[10.5px]', tab === 'items' ? 'bg-black/15' : 'bg-white/[0.06]')}>{items.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('heroes')}
            className={cn('inline-flex h-9 items-center gap-2 rounded-xl px-4 text-[12.5px] font-bold transition-all', tab === 'heroes' ? 'bg-ember-500 text-[#171326] shadow-[0_8px_20px_-10px_rgba(234,180,90,0.8)]' : 'text-slate-400 hover:bg-white/[0.055] hover:text-white')}
          >
            <Heart className="h-4 w-4" /> Герои <span className={cn('rounded-md px-1.5 py-0.5 text-[10.5px]', tab === 'heroes' ? 'bg-black/15' : 'bg-white/[0.06]')}>{heroes.length}</span>
          </button>
        </div>
      </div>

      {loading && !favorites ? (
        <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-slate-500"><Spinner /> Загружаем избранное…</div>
      ) : total === 0 ? (
        <EmptyState
          icon={<Star className="h-7 w-7" />}
          title="В избранном пока пусто"
          description="Нажимайте на звёздочку у косметических предметов и героев — они появятся здесь, чтобы быстро вернуться к ним при сборке следующего пака."
          action={<button type="button" onClick={onGoCreate} className="btn btn-primary"><PackagePlus className="h-4 w-4" /> Перейти к косметике</button>}
        />
      ) : tab === 'items' ? (
        items.length === 0 ? (
          <EmptyState icon={<Star className="h-7 w-7" />} title="Избранных предметов нет" description="Отмечайте звёздочкой предметы в каталогах героев и категорий — они появятся на этой вкладке." action={<button type="button" onClick={onGoCreate} className="btn btn-ghost">К косметике <ArrowRight className="h-4 w-4" /></button>} />
        ) : (
          <>
            <div className="mb-4 text-[12px] text-slate-500">Сохранено <span className="font-bold text-slate-200">{items.length}</span> {plural(items.length, ['предмет', 'предмета', 'предметов'])}</div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {items.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  selected={false}
                  favorite
                  onSelect={() => onOpenItem(item)}
                  onFavorite={(e) => onToggleItem(item.id, e)}
                />
              ))}
            </div>
          </>
        )
      ) : heroes.length === 0 ? (
        <EmptyState icon={<Heart className="h-7 w-7" />} title="Избранных героев нет" description="Отмечайте звёздочкой героев в каталоге — здесь они всегда будут под рукой." action={<button type="button" onClick={onGoCreate} className="btn btn-ghost">К героям <ArrowRight className="h-4 w-4" /></button>} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(186px,1fr))] gap-4">
          {heroes.map((hero) => {
            const color = ATTR_COLORS[hero.attr]
            return (
              <div
                key={hero.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenHero(hero.id)}
                onKeyDown={(e) => { if (e.key === 'Enter') onOpenHero(hero.id) }}
                className="group relative aspect-[164/218] cursor-pointer overflow-hidden rounded-[18px] border border-white/[0.07] bg-ink-850 text-left transition-all duration-250 hover:-translate-y-1.5 hover:border-white/[0.2] hover:shadow-[0_26px_50px_-24px_rgba(0,0,0,0.95)]"
              >
                <GameImage src={hero.imageUrl} alt={hero.name} className="absolute inset-0 h-full w-full" imgClassName="object-cover object-top transition-transform duration-500 group-hover:scale-[1.06]" eager />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/25 to-black/25" />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-45 mix-blend-screen" style={{ background: `radial-gradient(120px 80px at 20% 0%, ${color}, transparent 72%)` }} />
                <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-extrabold leading-none backdrop-blur-md" style={{ color, background: 'rgba(8,12,28,0.55)', borderColor: `${color}45` }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> {hero.attrLabel}
                </span>
                <FavoriteButton active onClick={(e) => { e.stopPropagation(); onToggleHero(hero.id) }} size="sm" className="absolute right-2.5 top-2.5" />
                <div className="absolute inset-x-0 bottom-0 p-3.5">
                  <h3 className="truncate text-[17px] font-black leading-tight tracking-[-0.025em] text-white">{hero.name}</h3>
                  <p className="mt-1 truncate text-[11.5px] font-medium text-slate-400">Открыть слоты героя →</p>
                </div>
              </div>
            )
          })}
        </div>
      )}
      </div>
    </div>
  )
}
