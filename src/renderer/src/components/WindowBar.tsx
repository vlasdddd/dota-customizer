import { Minus, Square, X } from 'lucide-react'
import type { JSX } from 'react'

export function BrandMark({ size = 26 }: { size?: number }): JSX.Element {
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[8px] shadow-[0_6px_18px_-6px_rgba(255,107,61,0.75)]"
      style={{ width: size, height: size, background: 'linear-gradient(140deg, #ffb17d 0%, #ff6b3d 45%, #c53d1c 100%)' }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.66} height={size * 0.66} fill="none" aria-hidden="true">
        <path d="M12 3 20 7.2v7.4L12 21l-8-6.4V7.2L12 3Z" stroke="#1b0c06" strokeWidth="2" strokeLinejoin="round" />
        <path d="m12 8 3.6 4-3.6 4-3.6-4L12 8Z" fill="#1b0c06" />
      </svg>
    </div>
  )
}

export function WindowBar(): JSX.Element {
  return (
    <header className="drag relative z-50 flex h-10 shrink-0 items-center justify-between border-b border-white/[0.055] bg-ink-950/95 pl-3.5">
      <div className="flex items-center gap-2.5">
        <BrandMark size={22} />
        <span className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-slate-300">Dota Customizer</span>
        <span className="rounded-md border border-white/[0.07] bg-white/[0.035] px-1.5 py-0.5 text-[9.5px] font-bold tracking-wider text-slate-500">v0.1.0</span>
      </div>
      <div className="no-drag flex h-full items-stretch">
        <button
          type="button"
          aria-label="Свернуть"
          onClick={() => window.dota.windowControl('minimize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
        >
          <Minus className="h-4 w-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Развернуть"
          onClick={() => window.dota.windowControl('maximize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
        >
          <Square className="h-3 w-3" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Закрыть"
          onClick={() => window.dota.windowControl('close')}
          className="flex w-11 items-center justify-center text-slate-400 transition-colors hover:bg-[#d83a3a] hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </header>
  )
}
