import type { JSX } from 'react'
import { CircleAlert, LibraryBig, PackageCheck, PackagePlus, Settings, Star, type LucideIcon } from 'lucide-react'
import type { GameInfo, InstalledInfo } from '@shared/types'
import { cn } from '../lib/format'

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
    <aside className="relative z-30 flex w-[228px] shrink-0 flex-col border-r border-white/[0.07] bg-ink-925/70 px-3 pb-4 pt-5 backdrop-blur-2xl">
      <div className="px-3 pb-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-500">Меню</div>
      <nav className="flex flex-col gap-1">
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
                'group relative flex h-11 w-full items-center gap-3 rounded-[13px] px-3 text-left transition-all duration-180',
                isActive
                  ? 'bg-gradient-to-r from-ember-400/[0.15] via-violet-450/[0.06] to-transparent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                  : 'text-slate-400 hover:bg-white/[0.045] hover:text-slate-100'
              )}
            >
              {isActive && <span className="absolute left-0 top-1/2 h-5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-ember-300 to-violet-450" />}
              <Icon className={cn('h-[18px] w-[18px] shrink-0 transition-colors', isActive ? 'text-ember-300' : 'text-slate-500 group-hover:text-slate-300')} strokeWidth={1.9} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-bold tracking-[-0.01em]">{item.label}</span>
              {badge > 0 && (
                <span className={cn('flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold', isActive ? 'bg-ember-400 text-[#171326]' : 'bg-white/[0.09] text-slate-300')}>
                  {badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="mt-auto px-2.5">
        <div className="hairline mb-3.5" />
        {game.found ? (
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold text-slate-300">
                <span className="h-1.5 w-1.5 rounded-full bg-mint-400 shadow-[0_0_8px_rgba(95,232,193,0.8)]" />
                Dota 2 найдена
              </span>
              <span className="truncate text-slate-500">сборка {game.version || '—'}</span>
            </div>
            <div className={cn('flex items-center gap-1.5', installed ? 'font-semibold text-mint-400/90' : 'text-slate-500')}>
              {installed ? <PackageCheck className="h-3.5 w-3.5 shrink-0" /> : <CircleAlert className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{installed ? `Пак в игре · ${installed.pakName}` : 'Оригиналы не изменены'}</span>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-450" />
            <span>Dota 2 не найдена. Укажите папку игры в настройках.</span>
          </div>
        )}
      </div>
    </aside>
  )
}
