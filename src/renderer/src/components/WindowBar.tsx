import { Minus, Square, X } from 'lucide-react'
import type { JSX } from 'react'
import { BrandGlyph } from './Decor'

export function BrandMark({ size = 26 }: { size?: number }): JSX.Element {
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-[9px] border border-white/25 bg-[#0b0b0e] text-white [animation:logo-breathe_4.5s_ease-in-out_infinite]"
      style={{ width: size, height: size }}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_18%,rgba(255,255,255,0.22),transparent_58%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-white/[0.08] to-transparent" />
      <BrandGlyph className="relative h-[72%] w-[72%] drop-shadow-[0_0_6px_rgba(255,255,255,0.45)]" />
    </div>
  )
}

export function WindowBar(): JSX.Element {
  return (
    <header className="drag relative z-50 flex h-10 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#070709]/92 pl-3.5 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px overflow-hidden">
        <div className="h-full w-full bg-[linear-gradient(90deg,transparent_0%,rgba(255,255,255,0.55)_32%,rgba(255,255,255,0.9)_50%,rgba(255,255,255,0.55)_68%,transparent_100%)] [background-size:220%_100%] [animation:shimmer_7s_linear_infinite]" />
      </div>
      <div className="flex items-center gap-2.5">
        <BrandMark size={22} />
        <span className="wordmark text-[10.5px] tracking-[0.26em]">Dota Customizer</span>
        <span className="rounded-full border border-white/[0.12] bg-white/[0.04] px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider text-white/55">v0.1.7</span>
      </div>
      <div className="no-drag flex h-full items-stretch">
        <button
          type="button"
          aria-label="Свернуть"
          onClick={() => window.dota.windowControl('minimize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-all duration-200 hover:bg-white/10 hover:text-white"
        >
          <Minus className="h-4 w-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Развернуть"
          onClick={() => window.dota.windowControl('maximize')}
          className="flex w-11 items-center justify-center text-slate-400 transition-all duration-200 hover:bg-white/10 hover:text-white"
        >
          <Square className="h-3 w-3" strokeWidth={2} />
        </button>
        <button
          type="button"
          aria-label="Закрыть"
          onClick={() => window.dota.windowControl('close')}
          className="flex w-11 items-center justify-center text-slate-400 transition-all duration-200 hover:bg-[#e5484d] hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </header>
  )
}
