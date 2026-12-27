import type { JSX } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { SakuraBlossom, VMark } from './Decor'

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
        <div className="absolute left-1/2 top-1/2 h-[640px] w-[640px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.09),transparent_62%)] blur-2xl" />
        <div className="absolute inset-0 opacity-[0.22] [background-image:linear-gradient(rgba(255,255,255,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(circle_at_center,black,transparent_70%)]" />
      </div>
      <div className="relative w-[460px] max-w-[86vw] text-center">
        <div className="relative mx-auto mb-8 flex h-[124px] w-[124px] items-center justify-center">
          <div className="spin-orbit absolute inset-0 rounded-full border border-dashed border-white/15" />
          <div className="spin-orbit-reverse absolute inset-[11px] rounded-full border border-white/10" />
          <div className="absolute inset-[22px] rounded-full bg-white/[0.06] blur-2xl [animation:glow-pulse_3s_ease-in-out_infinite]" />
          <div className="relative flex h-[78px] w-[78px] items-center justify-center rounded-[22px] border border-white/25 bg-[linear-gradient(150deg,#262631_0%,#101015_52%,#040405_100%)] text-white shadow-[0_28px_60px_-20px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.16),0_0_40px_-10px_rgba(255,255,255,0.35)]">
            <div className={error ? '' : 'animate-pulse-soft'}>
              <VMark className="h-14 w-14 drop-shadow-[0_0_12px_rgba(255,255,255,0.5)]" />
            </div>
          </div>
          <SakuraBlossom className="absolute right-1 top-1 h-6 w-6 text-white/90 drop-shadow-[0_0_12px_rgba(255,255,255,0.8)] [animation:float-slow_6s_ease-in-out_infinite]" />
          <SakuraBlossom className="absolute bottom-2 left-2 h-4 w-4 text-white/55 [animation:soft-pulse_3.4s_ease-in-out_infinite]" />
        </div>

        <div className="mb-3 text-[10.5px] font-extrabold uppercase tracking-[0.34em] text-white/40">Dota 2 · Customizer</div>
        <h1 className="wordmark text-[30px] leading-none tracking-[0.2em] sm:text-[34px]">Dota Customizer</h1>
        <p className="mx-auto mt-4 text-[13.5px] font-semibold text-slate-300">
          {error ? 'Не удалось запустить приложение' : 'Анализируем ресурсы Dota 2'}
        </p>
        <p className="mx-auto mt-1.5 min-h-[42px] max-w-sm text-[13px] leading-relaxed text-slate-500">
          {error || message || 'Проверяем установленную игру и читаем игровые архивы…'}
        </p>

        {error ? (
          <button type="button" onClick={onRetry} className="btn btn-primary mt-6">
            <RefreshCw className="h-4 w-4" /> Повторить запуск
          </button>
        ) : (
          <div className="mx-auto mt-7 w-full max-w-[340px]">
            <div className="relative h-1 overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="relative h-full rounded-full bg-gradient-to-r from-white/60 via-white to-white shadow-[0_0_18px_rgba(255,255,255,0.7)] transition-[width] duration-500 ease-out"
                style={{ width: `${Math.max(6, Math.min(100, percent))}%` }}
              >
                <div className="absolute inset-0 animate-pulse rounded-full bg-white/40" />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11.5px] font-semibold text-slate-500">
              <span>Первый запуск: собираем каталог Dota 2</span>
              <span className="tabular-nums text-slate-200">{Math.round(percent)}%</span>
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
