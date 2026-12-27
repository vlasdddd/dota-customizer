import type { JSX } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { BrandMark } from './WindowBar'
import { SakuraBlossom } from './Decor'

export function LoadingScreen({
  message,
  percent,
  error,
  onRetry
}: {
  message: string
  percent: number
  error?: string | null
  onRetry?: () => void
}): JSX.Element {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-1/2 h-[660px] w-[660px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(244,95,153,0.2),transparent_62%)] blur-2xl" />
        <div className="absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(183,156,255,0.2),transparent_65%)] blur-2xl" />
        <div className="absolute inset-0 opacity-[0.32] [background-image:linear-gradient(rgba(255,214,232,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,214,232,0.05)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(circle_at_center,black,transparent_72%)]" />
      </div>
      <div className="relative w-[460px] max-w-[86vw] text-center">
        <div className="relative mx-auto mb-7 flex h-[108px] w-[108px] items-center justify-center">
          <div className="spin-orbit absolute inset-0 rounded-full border border-dashed border-sakura-200/30" />
          <div className="spin-orbit-reverse absolute inset-[9px] rounded-full border border-moon-300/25" />
          <div className="absolute inset-0 rounded-full bg-sakura-500/15 blur-2xl [animation:glow-pulse_3s_ease-in-out_infinite]" />
          <div className="glass-strong relative flex h-[76px] w-[76px] items-center justify-center rounded-[24px] border border-sakura-200/20 shadow-[0_28px_60px_-20px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.12)]">
            <div className={error ? '' : 'animate-pulse-soft'}>
              <BrandMark size={42} />
            </div>
          </div>
          <SakuraBlossom className="absolute -right-1 -top-1 h-6 w-6 text-sakura-200 drop-shadow-[0_0_12px_rgba(255,134,180,0.8)] [animation:float-slow_6s_ease-in-out_infinite]" />
        </div>
        <div className="eyebrow mb-2 flex items-center justify-center gap-2">
          <span className="h-px w-6 bg-gradient-to-r from-transparent to-sakura-300/50" />
          Dota Customizer
          <span className="h-px w-6 bg-gradient-to-l from-transparent to-sakura-300/50" />
        </div>
        <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-white">
          {error ? 'Не удалось запустить приложение' : 'Анализируем ресурсы Dota 2'}
        </h1>
        <p className="mx-auto mt-2.5 min-h-[42px] max-w-sm text-[13.5px] leading-relaxed text-slate-400">
          {error || message || 'Проверяем установленную игру и читаем игровые архивы…'}
        </p>

        {error ? (
          <button type="button" onClick={onRetry} className="btn btn-primary mt-6">
            <RefreshCw className="h-4 w-4" /> Повторить запуск
          </button>
        ) : (
          <div className="mx-auto mt-8 w-full max-w-[340px]">
            <div className="relative h-1.5 overflow-hidden rounded-full border border-white/[0.06] bg-ink-850/80">
              <div
                className="relative h-full rounded-full bg-gradient-to-r from-sakura-500 via-sakura-300 to-ember-300 shadow-[0_0_18px_rgba(244,95,153,0.65)] transition-[width] duration-500 ease-out"
                style={{ width: `${Math.max(6, Math.min(100, percent))}%` }}
              >
                <div className="absolute inset-0 animate-pulse rounded-full bg-white/25" />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11.5px] font-semibold text-slate-500">
              <span>Первый запуск: собираем каталог Dota 2</span>
              <span className="tabular-nums text-slate-300">{Math.round(percent)}%</span>
            </div>
          </div>
        )}

        {!error && (
          <div className="mt-10 flex items-center justify-center gap-2 text-[11px] text-slate-600">
            <AlertTriangle className="h-3.5 w-3.5" />
            Далее каталог будет открываться из кэша за доли секунды
          </div>
        )}
      </div>
    </div>
  )
}
