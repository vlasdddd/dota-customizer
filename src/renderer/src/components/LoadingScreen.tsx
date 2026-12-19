import type { JSX } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { BrandMark } from './WindowBar'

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
        <div className="absolute left-1/2 top-1/2 h-[660px] w-[660px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(139,108,255,0.18),transparent_62%)] blur-2xl" />
        <div className="absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(234,180,90,0.16),transparent_65%)] blur-2xl" />
        <div className="absolute inset-0 opacity-[0.35] [background-image:linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(circle_at_center,black,transparent_72%)]" />
      </div>
      <div className="relative w-[460px] max-w-[86vw] text-center">
        <div className="mx-auto mb-7 flex h-[78px] w-[78px] items-center justify-center rounded-[26px] border border-white/[0.12] bg-gradient-to-br from-white/[0.1] to-ink-900 shadow-[0_30px_64px_-20px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.08)]">
          <div className={error ? '' : 'animate-[soft-pulse_2.2s_ease-in-out_infinite]'}>
            <BrandMark size={44} />
          </div>
        </div>
        <div className="eyebrow mb-2">Dota Customizer</div>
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
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-ember-600 via-ember-500 to-ember-300 transition-[width] duration-500 ease-out"
                style={{ width: `${Math.max(6, Math.min(100, percent))}%` }}
              >
                <div className="absolute inset-0 animate-pulse bg-white/20" />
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
