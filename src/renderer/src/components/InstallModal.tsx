import { useEffect, useRef, useState, type JSX } from 'react'
import { AlertTriangle, CheckCircle2, Download, HardDrive, Loader2, RotateCcw, ShieldCheck, XCircle } from 'lucide-react'
import type { CheckItem, ConfigInstallOutcome, InstallReport } from '@shared/types'
import { cn, errorText, formatBytes, formatFullDate } from '../lib/format'
import { GameImage, Modal, ModalClose, Spinner } from './ui'

type Mode = 'install' | 'restore'

function StepIcon({ status }: { status: CheckItem['status'] }): JSX.Element {
  if (status === 'ok') return <CheckCircle2 className="h-[18px] w-[18px] text-mint-400" strokeWidth={2.2} />
  if (status === 'warn') return <AlertTriangle className="h-[18px] w-[18px] text-amber-300" strokeWidth={2.2} />
  if (status === 'error') return <XCircle className="h-[18px] w-[18px] text-rose-450" strokeWidth={2.2} />
  return <Loader2 className="h-[18px] w-[18px] animate-spin text-slate-500" strokeWidth={2.2} />
}

function OutcomeBadge({ status }: { status: ConfigInstallOutcome['status'] }): JSX.Element {
  const map = {
    applied: { label: 'Установлено', cls: 'text-mint-400 border-mint-400/25 bg-mint-400/10' },
    partial: { label: 'Частично', cls: 'text-amber-300 border-amber-400/25 bg-amber-400/10' },
    skipped: { label: 'Пропущено', cls: 'text-slate-400 border-white/10 bg-white/[0.045]' },
    failed: { label: 'Ошибка', cls: 'text-rose-450 border-rose-450/25 bg-rose-450/10' }
  }[status]
  return <span className={cn('inline-flex shrink-0 items-center rounded-lg border px-2 py-1 text-[10.5px] font-bold leading-none', map.cls)}>{map.label}</span>
}

export function InstallModal({ mode, onClose, onFinished }: { mode: Mode; onClose: () => void; onFinished: (report: InstallReport) => void }): JSX.Element {
  const [steps, setSteps] = useState<CheckItem[]>([])
  const [running, setRunning] = useState(true)
  const [report, setReport] = useState<InstallReport | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const started = useRef(false)
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const unsubscribe = window.dota.onEvent((event) => {
      if (event.type !== 'install:step') return
      setSteps((prev) => {
        const idx = prev.findIndex((s) => s.id === event.step.id)
        if (idx >= 0) {
          const copy = [...prev]
          copy[idx] = event.step
          return copy
        }
        return [...prev, event.step]
      })
      queueMicrotask(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) })
    })
    const run = mode === 'install' ? window.dota.loadPack() : window.dota.restorePack()
    run.then((result) => {
      setReport(result)
      setRunning(false)
      onFinished(result)
    }).catch((error) => {
      setFatal(errorText(error))
      setRunning(false)
    }).finally(() => {
      // подписка живёт до закрытия окна, чтобы не потерять последние шаги
    })
    return () => { unsubscribe() }
  }, [mode])

  const ok = report?.ok === true && !fatal
  const failed = Boolean(fatal) || (report && !report.ok)
  const title = mode === 'install' ? 'Загрузка пака в Dota 2' : 'Восстановление оригиналов'
  const subtitle = running
    ? mode === 'install'
      ? 'Проверяем ресурсы, совместимость и файлы игры, затем собираем и применяем VPK…'
      : 'Удаляем только файлы, созданные Dota Customizer…'
    : ok
      ? report?.summary || 'Готово'
      : 'Операция не выполнена — изменения отменены'

  return (
    <Modal onClose={running ? undefined : onClose} width="max-w-[760px]" labelledBy="install-modal-title">
      <div className="flex items-start justify-between gap-4 px-7 pb-5 pt-6">
        <div className="flex items-start gap-4">
          <div className={cn(
            'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border',
            running ? 'border-sky-450/25 bg-sky-450/10 text-sky-450' : ok ? 'border-mint-400/25 bg-mint-400/10 text-mint-400' : 'border-rose-450/25 bg-rose-450/10 text-rose-450'
          )}>
            {running ? <Loader2 className="h-5 w-5 animate-spin" /> : ok ? <CheckCircle2 className="h-6 w-6" /> : <XCircle className="h-6 w-6" />}
          </div>
          <div>
            <div className="eyebrow">{mode === 'install' ? 'Применение модификаций' : 'Безопасность'}</div>
            <h2 id="install-modal-title" className="mt-1 text-[23px] font-black leading-tight tracking-[-0.03em] text-white">{title}</h2>
            <p className={cn('mt-1.5 max-w-[540px] text-[12.5px] leading-relaxed', failed ? 'text-rose-450/90' : 'text-slate-400')}>{subtitle}</p>
          </div>
        </div>
        {!running && <ModalClose onClick={onClose} />}
      </div>

      <div className="scroll-thin max-h-[56vh] overflow-y-auto px-7 pb-2" ref={listRef}>
        {running && steps.length === 0 && (
          <div className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-4 text-[13px] text-slate-400">
            <Spinner /> Подготовка операции…
          </div>
        )}

        {steps.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-white/[0.065] bg-ink-900/60">
            {steps.map((step, i) => (
              <div key={step.id} className={cn('flex items-start gap-3 px-4 py-3', i > 0 && 'border-t border-white/[0.05]')}>
                <div className="mt-0.5 shrink-0"><StepIcon status={step.status} /></div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] font-bold text-slate-100">{step.label}</span>
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-600">
                      {step.status === 'pending' ? 'выполняется' : step.status === 'ok' ? 'готово' : step.status === 'warn' ? 'предупреждение' : 'ошибка'}
                    </span>
                  </div>
                  <div className="mt-0.5 break-words text-[11.5px] leading-relaxed text-slate-500">{step.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {fatal && (
          <div className="mt-4 rounded-2xl border border-rose-450/25 bg-rose-450/[0.06] p-4 text-[12.5px] leading-relaxed text-rose-450/90">
            {fatal}
          </div>
        )}

        {report && !running && (
          <>
            {report.ok && mode === 'install' && (
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.028] p-3">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600"><HardDrive className="h-3.5 w-3.5" /> VPK-файл</div>
                  <div className="mt-1 truncate text-[13.5px] font-extrabold text-white">{report.pakName || '—'}</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.028] p-3">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600"><Download className="h-3.5 w-3.5" /> Ресурсов</div>
                  <div className="mt-1 text-[13.5px] font-extrabold text-white">{report.fileCount ?? 0} · {formatBytes(report.totalBytes)}</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.028] p-3">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600"><ShieldCheck className="h-3.5 w-3.5" /> Слот</div>
                  <div className="mt-1 truncate text-[13.5px] font-extrabold text-white">
                    {report.slot && report.slot > 0 ? `pak${String(report.slot).padStart(2, '0')}` : 'maps/dota.vpk'}
                    {report.pakName !== 'maps/dota.vpk' && ' + карта'}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.028] p-3">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600"><RotateCcw className="h-3.5 w-3.5" /> Резервная копия</div>
                  <div className="mt-1 truncate text-[12px] font-bold text-white" title={report.backupId}>{report.backupId || '—'}</div>
                </div>
              </div>
            )}

            {report.configs.length > 0 && mode === 'install' && (
              <div className="mt-4">
                <div className="mb-2 px-1 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Конфигурации пака</div>
                <div className="overflow-hidden rounded-2xl border border-white/[0.065] bg-ink-900/60">
                  {report.configs.map((c, i) => (
                    <div key={c.configId} className={cn('flex items-center gap-3 px-4 py-2.5', i > 0 && 'border-t border-white/[0.05]')}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-bold text-slate-100">{c.title}</div>
                        {c.status !== 'applied' && <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{c.note}</div>}
                      </div>
                      <OutcomeBadge status={c.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.warnings.length > 0 && (
              <div className="mt-4 rounded-2xl border border-amber-400/20 bg-amber-400/[0.05] p-4">
                <div className="flex items-center gap-2 text-[12px] font-extrabold text-amber-300"><AlertTriangle className="h-4 w-4" /> Замечания</div>
                <ul className="mt-2 space-y-1.5">
                  {report.warnings.slice(0, 8).map((w, i) => (
                    <li key={i} className="flex gap-2 text-[11.5px] leading-relaxed text-slate-400">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-300/80" /><span>{w}</span>
                    </li>
                  ))}
                </ul>
                {report.warnings.length > 8 && <div className="mt-2 text-[11px] text-slate-500">И ещё {report.warnings.length - 8}…</div>}
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.06] bg-black/15 px-7 py-4">
        <div className="text-[11.5px] text-slate-500">
          {running ? 'Не закрывайте приложение во время операции' : report?.finishedAt ? formatFullDate(report.finishedAt) : ''}
        </div>
        {running ? (
          <button type="button" disabled className="btn btn-ghost min-w-[160px]"><Spinner /> Выполняется…</button>
        ) : (
          <button type="button" onClick={onClose} className={cn('btn min-w-[150px]', ok ? 'btn-primary' : 'btn-ghost')}>
            {ok ? <CheckCircle2 className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} {ok ? 'Готово' : 'Закрыть'}
          </button>
        )}
      </div>
    </Modal>
  )
}
