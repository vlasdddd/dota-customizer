import type { JSX } from 'react'
import { CircleAlert, LibraryBig, PackageCheck, PackagePlus, Settings, Star, type LucideIcon } from 'lucide-react'
import type { GameInfo, InstalledInfo } from '@shared/types'
import { cn } from '../lib/format'

export type NavSection = 'create' | 'pack' | 'favorites' | 'settings'

const NAV: Array<{ id: NavSection; label: string; icon: LucideIcon; hint: string }> = [
  { id: 'create', label: 'Создать пак', icon: PackagePlus, hint: 'Косметика и герои' },
  { id: 'pack', label: 'Пак Dota 2', icon: LibraryBig, hint: 'Все конфигурации' },
  { id: 'favorites', label: 'Избранное', icon: Star, hint: 'Сохранённые предметы' },
  { id: 'settings', label: 'Настройки', icon: Settings, hint: 'Игра и хранилище' }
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
    <aside className="relative z-30 flex w-[246px] shrink-0 flex-col border-r border-white/[0.055] bg-ink-925/95 px-3.5 pb-4 pt-5">
      <div className="px-2.5 pb-2 text-[10.5px] font-extrabold uppercase tracking-[0.18em] text-slate-600">Рабочая область</div>
      <nav className="flex flex-col gap-1.5">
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
                'group relative flex w-full items-center gap-3 rounded-[14px] border px-3 py-2.5 text-left transition-all duration-200',
                isActive
                  ? 'border-ember-500/28 bg-gradient-to-r from-ember-500/[0.145] to-ember-500/[0.025] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.045)]'
                  : 'border-transparent text-slate-400 hover:border-white/[0.055] hover:bg-white/[0.035] hover:text-slate-100'
              )}
            >
              {isActive && <span className="absolute -left-[14px] top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-ember-500 shadow-[0_0_14px_rgba(255,107,61,0.9)]" />}
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border transition-colors',
                  isActive ? 'border-ember-500/25 bg-ember-500/15 text-ember-400' : 'border-white/[0.055] bg-white/[0.03] text-slate-400 group-hover:text-slate-200'
                )}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-bold leading-tight tracking-[-0.01em]">{item.label}</span>
                <span className={cn('mt-0.5 block text-[11px] leading-tight', isActive ? 'text-ember-300/70' : 'text-slate-600')}>{item.hint}</span>
              </span>
              {badge > 0 && (
                <span className={cn('flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-extrabold', isActive ? 'bg-ember-500 text-[#1b0c06]' : 'bg-white/[0.075] text-slate-300')}>
                  {badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="mt-5 rounded-2xl border border-white/[0.06] bg-gradient-to-b from-white/[0.035] to-transparent p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-slate-600">Состояние</span>
          <span className={cn('flex items-center gap-1.5 text-[11px] font-bold', game.found ? 'text-mint-400' : 'text-rose-450')}>
            <span className={cn('h-1.5 w-1.5 rounded-full', game.found ? 'bg-mint-400 shadow-[0_0_8px_rgba(79,224,163,0.8)]' : 'bg-rose-450')} />
            {game.found ? 'Dota 2 найдена' : 'Нет игры'}
          </span>
        </div>
        {game.found ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-slate-500">Сборка</span>
              <span className="font-bold text-slate-200">{game.version || '—'}</span>
            </div>
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-slate-500">Папка модов</span>
              <span className="max-w-[110px] truncate font-semibold text-slate-300" title={game.modFolderPath || ''}>{game.modFolder || '—'}</span>
            </div>
            <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-white/[0.055] bg-black/25 px-2.5 py-2">
              {installed ? <PackageCheck className="h-4 w-4 shrink-0 text-mint-400" /> : <CircleAlert className="h-4 w-4 shrink-0 text-slate-500" />}
              <div className="min-w-0">
                <div className={cn('truncate text-[11.5px] font-bold leading-tight', installed ? 'text-mint-400' : 'text-slate-400')}>
                  {installed ? 'Пак загружен в игру' : 'Оригиналы не тронуты'}
                </div>
                <div className="truncate text-[10.5px] leading-tight text-slate-600">{installed ? installed.pakName : 'Можно подключать моды'}</div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[11.5px] leading-relaxed text-slate-500">Откройте настройки, чтобы указать папку установленной Dota 2.</p>
        )}
      </div>

      <div className="mt-auto pt-4">
        <div className="rounded-xl border border-amber-400/[0.12] bg-amber-400/[0.035] px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-amber-300/80">
            <CircleAlert className="h-3.5 w-3.5" />
            Важно
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
            Только клиентская косметика. Блокировка не гарантируется — сверяйтесь с правилами Valve.
          </p>
        </div>
      </div>
    </aside>
  )
}
