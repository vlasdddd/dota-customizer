import type { JSX, KeyboardEvent, MouseEvent } from 'react'
import { Check, Plus } from 'lucide-react'
import type { ItemSummary } from '@shared/types'
import { RARITY_COLORS } from '@shared/categories'
import { cn } from '../lib/format'
import { FavoriteButton, GameImage, SupportBadge } from './ui'

export function ItemCard({
  item,
  selected,
  favorite,
  onSelect,
  onFavorite,
  showContext = true,
  className
}: {
  item: ItemSummary
  selected: boolean
  favorite: boolean
  onSelect: () => void
  onFavorite: (e: MouseEvent) => void
  showContext?: boolean
  className?: string
}): JSX.Element {
  const rarityColor = RARITY_COLORS[item.rarity] || '#9aa3b5'
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect()
    }
  }
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${item.name}${selected ? ' — выбрано' : ''}`}
      data-item-id={item.id}
      data-rarity={item.rarity}
      onClick={onSelect}
      onKeyDown={onKey}
      className={cn(
        'group sheen-on-hover relative flex cursor-pointer flex-col overflow-hidden rounded-[20px] border bg-[linear-gradient(160deg,rgba(30,30,36,0.86),rgba(12,12,15,0.96))] text-left outline-none card-lift',
        selected
          ? 'border-white/60 shadow-[0_0_0_1px_rgba(255,255,255,0.22),0_22px_46px_-24px_rgba(255,255,255,0.35),0_0_32px_-18px_rgba(255,255,255,0.45)]'
          : 'border-white/[0.08] hover:-translate-y-1.5 hover:border-white/[0.24] hover:shadow-[0_26px_52px_-26px_rgba(0,0,0,0.98),0_0_30px_-18px_rgba(255,255,255,0.28)]',
        className
      )}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[radial-gradient(circle_at_50%_36%,#2a2a32_0%,#17171c_58%,#0a0a0c_100%)]">
        <GameImage
          src={item.imageUrl}
          alt={item.name}
          className="absolute inset-0"
          imgClassName="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
          fallback={<div className="flex h-full w-full items-center justify-center"><span className="text-2xl font-black text-white/10">{item.name.slice(0, 1)}</span></div>}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950/75 via-transparent to-black/20" />

        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          {selected ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/70 bg-gradient-to-r from-white to-zinc-200 px-2 py-1 text-[10.5px] font-extrabold leading-none text-[#0a0a0c] shadow-[0_4px_16px_-4px_rgba(255,255,255,0.5)] backdrop-blur">
              <Check className="h-3 w-3" strokeWidth={3} /> Выбрано
            </span>
          ) : (
            <span
              className="inline-flex items-center rounded-lg border border-white/10 bg-black/45 px-2 py-1 text-[10.5px] font-bold leading-none backdrop-blur-md"
              style={{ color: rarityColor }}
            >
              {item.rarityLabel}
            </span>
          )}
        </div>

        <FavoriteButton active={favorite} onClick={onFavorite} size="sm" className="absolute right-2.5 top-2.5" />
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-[13.5px] font-extrabold leading-snug tracking-[-0.015em] text-slate-50">{item.name}</h3>
          {selected && <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.95)]" />}
        </div>
        {showContext && item.sourceLabel && (
          <div className="mt-1 truncate text-[11px] font-semibold text-slate-500">{item.sourceLabel}</div>
        )}
        <p className="mt-1.5 line-clamp-2 min-h-[32px] text-[11.5px] leading-relaxed text-slate-500">{item.description}</p>

        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
          <SupportBadge level={item.installable} />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onSelect()
            }}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-extrabold transition-all duration-200',
              selected
                ? 'bg-gradient-to-r from-white to-zinc-200 text-[#0a0a0c] shadow-[0_8px_20px_-8px_rgba(255,255,255,0.5)] hover:brightness-105'
                : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.14] hover:text-white'
            )}
          >
            {selected ? <Check className="h-3.5 w-3.5" strokeWidth={2.8} /> : <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />}
            {selected ? 'Выбрано' : 'Выбрать'}
          </button>
        </div>
      </div>
    </div>
  )
}
