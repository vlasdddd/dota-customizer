import { Minus, Square, X } from 'lucide-react'
import type { JSX } from 'react'

export function BrandMark({ size = 26 }: { size?: number }): JSX.Element {
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] ring-1 ring-white/25 [animation:logo-breathe_4.5s_ease-in-out_infinite]"
      style={{ width: size, height: size, background: 'linear-gradient(140deg, #ffe1ec 0%, #ff8fbd 42%, #b58cff 78%, #ffbe7a 100%)' }}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_28%_18%,rgba(255,255,255,0.72),transparent_52%)]" />
      <div className="pointer-events-none absolute -right-2 -top-2 h-5 w-5 rounded-full bg-white/35 blur-md" />
      <svg viewBox="-30 -30 60 60" width={size * 0.72} height={size * 0.72} fill="none" aria-hidden="true" className="relative drop-shadow-[0_1px_1px_rgba(42,15,36,0.45)]">
        {[0, 72, 144, 216, 288].map((deg) => (
          <path
            key={deg}
            d="M0 -3 C-6 -9 -7 -18 0 -24 C7 -18 6 -9 0 -3Z"
            transform={`rotate(${deg})`}
            fill="#2a0f24"
            fillOpacity="0.88"
          />
        ))}
        <circle r="3.2" fill="#fff3d9" />
      </svg>
    </div>
  )
}

export function WindowBar(): JSX.Element {
  return (
    <header className="drag relative z-50 flex h-10 shrink-0 items-center justify-between border-b border-sakura-300/[0.12] bg-gradient-to-r from-ink-950/95 via-[#1a0f2e]/90 to-ink-950/95 pl-3.5 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px overflow-hidden">
        <div className="h-full w-full bg-[linear-gradient(90deg,transparent_0%,rgba(255,134,180,0.75)_28%,rgba(255,209,154,0.7)_50%,rgba(183,156,255,0.75)_72%,transparent_100%)] [background-size:220%_100%] [animation:shimmer_6s_linear_infinite]" />
      </div>
      <div className="flex items-center gap-2.5">
        <BrandMark size={22} />
        <span className="bg-gradient-to-r from-white via-sakura-200 to-moon-300 bg-clip-text text-[11px] font-extrabold uppercase tracking-[0.22em] text-transparent">Dota Customizer</span>
        <span className="rounded-full border border-sakura-300/30 bg-sakura-400/10 px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider text-sakura-200">v0.1.7</span>
      </div>
      <div className="no-drag flex h-full items-stretch">
        <button
          type="button"
          aria-label="Свернуть"
          onClick={() => window.dota.windowControl('minimize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-all duration-200 hover:bg-sakura-400/10 hover:text-sakura-200"
        >
          <Minus className="h-4 w-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Развернуть"
          onClick={() => window.dota.windowControl('maximize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-all duration-200 hover:bg-sakura-400/10 hover:text-sakura-200"
        >
          <Square className="h-3 w-3" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Закрыть"
          onClick={() => window.dota.windowControl('close')}
          className="flex w-11 items-center justify-center text-slate-400 transition-all duration-200 hover:bg-[#d94b79] hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </header>
  )
}
