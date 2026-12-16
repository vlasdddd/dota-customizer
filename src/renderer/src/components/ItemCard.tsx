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
        'group relative flex cursor-pointer flex-col overflow-hidden rounded-[18px] border bg-ink-875 text-left transition-all duration-250 outline-none',
        selected
          ? 'border-ember-500/55 shadow-[0_0_0_1px_rgba(255,107,61,0.28),0_18px_40px_-22px_rgba(255,107,61,0.55)]'
          : 'border-white/[0.065] hover:-translate-y-1 hover:border-white/[0.15] hover:bg-ink-850 hover:shadow-[0_22px_44px_-24px_rgba(0,0,0,0.95)]',
        className
      )}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[radial-gradient(circle_at_50%_38%,#2a3140_0%,#151a24_58%,#0c0f16_100%)]">
        <GameImage
          src={item.imageUrl}
          alt={item.name}
          className="absolute inset-0"
          imgClassName="object-cover transition-transform duration-500 group-hover:scale-[1.045]"
          fallback={<div className="flex h-full w-full items-center justify-center"><span className="text-2xl font-black text-white/10">{item.name.slice(0, 1)}</span></div>}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-950/75 via-transparent to-black/20" />

        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          {selected ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-ember-400/50 bg-ember-500/90 px-2 py-1 text-[10.5px] font-extrabold leading-none text-[#1c0d07] shadow-lg backdrop-blur">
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
          {selected && <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-ember-500 shadow-[0_0_10px_rgba(255,107,61,0.95)]" />}
        </div>
        {showContext && item.sourceLabel && (
          <div className="mt-1 truncate text-[11px] font-semibold text-slate-500">{item.sourceLabel}</div>
        )}
        <p className="mt-1.5 line-clamp-2 min-h-[32px] text-[11.5px] leading-relaxed text-slate-500">{item.description}</p>

        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.055] pt-3">
          <SupportBadge level={item.installable} />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onSelect()
            }}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-extrabold transition-all duration-180',
              selected
                ? 'bg-ember-500 text-[#1c0d07] shadow-[0_8px_20px_-8px_rgba(255,107,61,0.8)] hover:bg-ember-400'
                : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white'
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
