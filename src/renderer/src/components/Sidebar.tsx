import type { JSX } from 'react'
import { CircleAlert, LibraryBig, PackageCheck, PackagePlus, Settings, Sparkles, Star, type LucideIcon } from 'lucide-react'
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
    <aside className="relative z-30 flex w-[256px] shrink-0 flex-col border-r border-white/[0.07] bg-ink-925/75 px-4 pb-4 pt-5 backdrop-blur-2xl">
      <div className="pointer-events-none absolute -left-28 top-28 h-64 w-64 rounded-full bg-violet-450/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 bottom-16 h-52 w-52 rounded-full bg-ember-500/10 blur-3xl" />

      <div className="relative mb-5 overflow-hidden rounded-[20px] border border-white/[0.09] bg-gradient-to-br from-white/[0.075] via-ember-400/[0.045] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_18px_40px_-28px_rgba(0,0,0,0.8)]">
        <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-ember-400/20 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-12 -left-8 h-24 w-24 rounded-full bg-violet-450/20 blur-2xl" />
        <div className="relative flex items-center justify-between">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-ember-400/30 bg-ember-400/15 text-ember-300 shadow-[0_8px_20px_-10px_rgba(234,180,90,0.7)]">
            <Sparkles className="h-4 w-4" strokeWidth={2} />
          </span>
          <span className="rounded-full border border-white/[0.09] bg-ink-950/35 px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-slate-400">v0.1.2</span>
        </div>
        <div className="relative mt-3 text-[15px] font-black leading-[1.15] tracking-[-0.02em] text-white">
          Твоя Dota.<br />
          <span className="bg-gradient-to-r from-ember-300 via-ember-400 to-violet-450 bg-clip-text text-transparent">Твой стиль.</span>
        </div>
        <p className="relative mt-2 text-[11px] leading-relaxed text-slate-400">Косметика героев и мира в одном аккуратном паке.</p>
      </div>

      <div className="relative px-2.5 pb-2 text-[10.5px] font-extrabold uppercase tracking-[0.18em] text-slate-500">Рабочая область</div>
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
                'group relative flex w-full items-center gap-3 rounded-[16px] border px-3 py-2.5 text-left transition-all duration-200',
                isActive
                  ? 'border-ember-400/25 bg-gradient-to-r from-ember-400/[0.15] via-violet-450/[0.06] to-transparent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_14px_28px_-22px_rgba(234,180,90,0.8)]'
                  : 'border-transparent text-slate-400 hover:border-white/[0.08] hover:bg-white/[0.045] hover:text-slate-100'
              )}
            >
              {isActive && <span className="absolute -left-[16px] top-1/2 h-7 w-[3px] -translate-y-1/2 rounded-r-full bg-gradient-to-b from-ember-300 to-violet-450 shadow-[0_0_16px_rgba(234,180,90,0.85)]" />}
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border transition-colors',
                  isActive ? 'border-ember-400/30 bg-ember-400/15 text-ember-300' : 'border-white/[0.07] bg-white/[0.035] text-slate-400 group-hover:text-slate-100'
                )}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-bold leading-tight tracking-[-0.01em]">{item.label}</span>
                <span className={cn('mt-0.5 block text-[11px] leading-tight', isActive ? 'text-ember-300/75' : 'text-slate-500')}>{item.hint}</span>
              </span>
              {badge > 0 && (
                <span className={cn('flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-extrabold', isActive ? 'bg-ember-400 text-[#171326]' : 'bg-white/[0.09] text-slate-200')}>
                  {badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="relative mt-5 rounded-[18px] border border-white/[0.08] bg-gradient-to-b from-white/[0.055] to-white/[0.015] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[10.5px] font-extrabold uppercase tracking-[0.16em] text-slate-500">Состояние</span>
          <span className={cn('flex items-center gap-1.5 text-[11px] font-bold', game.found ? 'text-mint-400' : 'text-rose-450')}>
            <span className={cn('h-1.5 w-1.5 rounded-full', game.found ? 'bg-mint-400 shadow-[0_0_9px_rgba(95,232,193,0.85)]' : 'bg-rose-450')} />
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
            <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-ink-950/45 px-2.5 py-2">
              {installed ? <PackageCheck className="h-4 w-4 shrink-0 text-mint-400" /> : <CircleAlert className="h-4 w-4 shrink-0 text-slate-500" />}
              <div className="min-w-0">
                <div className={cn('truncate text-[11.5px] font-bold leading-tight', installed ? 'text-mint-400' : 'text-slate-300')}>
                  {installed ? 'Пак загружен в игру' : 'Оригиналы не тронуты'}
                </div>
                <div className="truncate text-[10.5px] leading-tight text-slate-500">{installed ? installed.pakName : 'Можно подключать моды'}</div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[11.5px] leading-relaxed text-slate-500">Откройте настройки, чтобы указать папку установленной Dota 2.</p>
        )}
      </div>

      <div className="relative mt-auto pt-4">
        <div className="rounded-[16px] border border-ember-400/[0.16] bg-gradient-to-br from-ember-400/[0.07] to-transparent px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-ember-300/85">
            <CircleAlert className="h-3.5 w-3.5" />
            Важно
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            Только клиентская косметика. Блокировка не гарантируется — сверяйтесь с правилами Valve.
          </p>
        </div>
      </div>
    </aside>
  )
}
