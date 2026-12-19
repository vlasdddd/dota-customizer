import { Minus, Square, X } from 'lucide-react'
import type { JSX } from 'react'

export function BrandMark({ size = 26 }: { size?: number }): JSX.Element {
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[9px] shadow-[0_6px_20px_-6px_rgba(234,180,90,0.75)] ring-1 ring-white/20"
      style={{ width: size, height: size, background: 'linear-gradient(140deg, #ffe3a8 0%, #eab45a 46%, #8b6cff 100%)' }}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.55),transparent_55%)]" />
      <svg viewBox="0 0 24 24" width={size * 0.66} height={size * 0.66} fill="none" aria-hidden="true" className="relative">
        <path d="M12 3 20 7.2v7.4L12 21l-8-6.4V7.2L12 3Z" stroke="#171326" strokeWidth="2" strokeLinejoin="round" />
        <path d="m12 8 3.6 4-3.6 4-3.6-4L12 8Z" fill="#171326" />
      </svg>
    </div>
  )
}

export function WindowBar(): JSX.Element {
  return (
    <header className="drag relative z-50 flex h-10 shrink-0 items-center justify-between border-b border-white/[0.07] bg-gradient-to-r from-ink-950/95 via-ink-900/90 to-ink-950/95 pl-3.5 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-ember-400/35 to-transparent" />
      <div className="flex items-center gap-2.5">
        <BrandMark size={22} />
        <span className="bg-gradient-to-r from-white via-[#fff1d2] to-[#bdcaff] bg-clip-text text-[11px] font-extrabold uppercase tracking-[0.22em] text-transparent">Dota Customizer</span>
        <span className="rounded-full border border-ember-400/25 bg-ember-400/10 px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider text-ember-300">v0.1.3</span>
      </div>
      <div className="no-drag flex h-full items-stretch">
        <button
          type="button"
          aria-label="Свернуть"
          onClick={() => window.dota.windowControl('minimize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <Minus className="h-4 w-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Развернуть"
          onClick={() => window.dota.windowControl('maximize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <Square className="h-3 w-3" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Закрыть"
          onClick={() => window.dota.windowControl('close')}
          className="flex w-11 items-center justify-center text-slate-400 transition-colors hover:bg-[#e05272] hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </header>
  )
}
