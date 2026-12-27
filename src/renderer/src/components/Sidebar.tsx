import type { JSX } from 'react'
import { CircleAlert, LibraryBig, PackageCheck, PackagePlus, Settings, Star, type LucideIcon } from 'lucide-react'
import type { GameInfo, InstalledInfo } from '@shared/types'
import { cn } from '../lib/format'
import { SakuraBlossom, SakuraSidebarArt, StarCluster } from './Decor'

export type NavSection = 'create' | 'pack' | 'favorites' | 'settings'

const NAV: Array<{ id: NavSection; label: string; icon: LucideIcon }> = [
  { id: 'create', label: 'Создать пак', icon: PackagePlus },
  { id: 'pack', label: 'Пак Dota 2', icon: LibraryBig },
  { id: 'favorites', label: 'Избранное', icon: Star },
  { id: 'settings', label: 'Настройки', icon: Settings }
]

export function Sidebar({
  active,
  onNavigate,
  packCount,
  installed,
  game,
  favoritesCount
}: {
  active: NavSection
  onNavigate: (section: NavSection) => void
  packCount: number
  installed: InstalledInfo | null
  game: GameInfo
  favoritesCount: number
}): JSX.Element {
  return (
    <aside className="glass relative z-30 flex w-[230px] shrink-0 flex-col overflow-hidden border-r border-white/[0.07] px-3 pb-4 pt-5">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.045),transparent_30%,rgba(255,255,255,0.02)_100%)]" />
      <StarCluster className="pointer-events-none absolute -right-5 top-3 h-28 w-28 text-white/[0.11]" />

      <div className="relative px-3 pb-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-white/35">Меню</div>
      <nav className="relative flex flex-col gap-1.5">
        {NAV.map((item) => {
          const Icon = item.icon
          const isActive = active === item.id
          const badge = item.id === 'pack' ? packCount : item.id === 'favorites' ? favoritesCount : 0
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={cn(
                'group relative flex h-11 w-full items-center gap-3 overflow-hidden rounded-[13px] border px-3 text-left transition-all duration-200',
                isActive
                  ? 'border-white/[0.13] bg-gradient-to-r from-white/[0.13] via-white/[0.06] to-transparent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_12px_26px_-18px_rgba(255,255,255,0.5)]'
                  : 'border-transparent text-slate-400 hover:translate-x-0.5 hover:border-white/[0.06] hover:bg-white/[0.045] hover:text-white'
              )}
            >
              {isActive && (
                <>
                  <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.9)]" />
                  <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(100deg,transparent,rgba(255,255,255,0.09),transparent)] [background-size:200%_100%] [animation:shimmer_5.5s_linear_infinite]" />
                </>
              )}
              <Icon
                className={cn('relative h-[18px] w-[18px] shrink-0 transition-all duration-200 group-hover:scale-110', isActive ? 'text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.45)]' : 'text-slate-500 group-hover:text-white')}
                strokeWidth={1.9}
              />
              <span className="relative min-w-0 flex-1 truncate text-[13px] font-bold tracking-[-0.01em]">{item.label}</span>
              {badge > 0 && (
                <span
                  className={cn(
                    'relative flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold',
                    isActive ? 'bg-white text-[#0a0a0c] shadow-[0_0_14px_rgba(255,255,255,0.35)]' : 'bg-white/[0.09] text-slate-300'
                  )}
                >
                  {badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="relative mx-1 mt-4 min-h-[120px] flex-1 overflow-hidden rounded-[18px] border border-white/[0.07] bg-[radial-gradient(circle_at_72%_22%,rgba(255,255,255,0.08),transparent_55%),linear-gradient(180deg,#0d0d11_0%,#070709_100%)]">
        <SakuraSidebarArt className="sakura-art absolute inset-0 h-full w-full" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/25 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-[#070709]/70 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="flex items-center gap-1.5 text-[9.5px] font-extrabold uppercase tracking-[0.22em] text-white/85">
            <SakuraBlossom className="h-3.5 w-3.5 text-white" /> Sakura Night
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-white/45">Ночная коллекция</div>
        </div>
      </div>

      <div className="relative mt-3.5 px-2.5">
        <div className="hairline mb-3" />
        {game.found ? (
          <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3 text-[11px] shadow-[inset_0_1px_0_rgba(255,255,255,0.045)]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold text-slate-200">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inset-0 animate-ping rounded-full bg-mint-400/60" />
                  <span className="relative h-2 w-2 rounded-full bg-mint-400 shadow-[0_0_10px_rgba(95,232,193,0.9)]" />
                </span>
                Dota 2 найдена
              </span>
              <span className="truncate text-slate-500">сборка {game.version || '—'}</span>
            </div>
            <div className={cn('mt-2 flex items-center gap-1.5 border-t border-white/[0.06] pt-2', installed ? 'font-semibold text-mint-400/90' : 'text-slate-500')}>
              {installed ? <PackageCheck className="h-3.5 w-3.5 shrink-0" /> : <CircleAlert className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{installed ? `Пак в игре · ${installed.pakName}` : 'Оригиналы не изменены'}</span>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-450/20 bg-rose-450/[0.06] p-3 text-[11px] leading-relaxed text-slate-400">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-450" />
            <span>Dota 2 не найдена. Укажите папку игры в настройках.</span>
          </div>
        )}
      </div>
    </aside>
  )
}
