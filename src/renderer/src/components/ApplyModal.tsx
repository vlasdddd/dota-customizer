import type { JSX } from 'react'
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, PackagePlus, RefreshCw } from 'lucide-react'
import { CATEGORY_BY_ID } from '@shared/categories'
import type { ApplySummary } from '../types'
import { cn } from '../lib/format'
import { GameImage, Modal, ModalClose, Spinner, SupportBadge } from './ui'

export function ApplyModal({
  summary,
  existing,
  isEdit,
  saving,
  onClose,
  onConfirm
}: {
  summary: ApplySummary
  existing: boolean
  isEdit: boolean
  saving: boolean
  onClose: () => void
  onConfirm: () => void
}): JSX.Element {
  const cat = CATEGORY_BY_ID[summary.category]
  return (
    <Modal onClose={saving ? undefined : onClose} width="max-w-[720px]" labelledBy="apply-modal-title">
      <div className="flex items-start justify-between gap-4 px-7 pb-5 pt-6">
        <div>
          <div className="eyebrow">Подтверждение</div>
          <h2 id="apply-modal-title" className="mt-1.5 text-[24px] font-black leading-tight tracking-[-0.03em] text-white">
            {existing ? 'Обновить конфигурацию в паке?' : 'Добавить конфигурацию в пак?'}
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-slate-400">
            {existing
              ? 'В паке уже есть конфигурация для этого объекта. Новый выбор заменит её — дубликат не создаётся.'
              : 'Проверьте выбранные изменения. Установка в Dota 2 произойдёт только после загрузки пака.'}
          </p>
        </div>
        <ModalClose onClick={onClose} />
      </div>

      <div className="scroll-thin max-h-[52vh] overflow-y-auto px-7 pb-2">
        <div className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.028] p-3.5">
          <GameImage src={summary.imageUrl} alt={summary.title} className="h-[74px] w-[62px] shrink-0 rounded-xl border border-white/[0.07]" imgClassName="object-cover object-top" fallback={<div className="flex h-full w-full items-center justify-center bg-ink-800 text-lg font-black text-white/15">{summary.title.slice(0, 1)}</div>} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-white/[0.07] bg-white/[0.045] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">{cat.title}</span>
              <SupportBadge level={summary.supportLevel} />
            </div>
            <div className="mt-1.5 truncate text-[19px] font-black tracking-[-0.025em] text-white">{summary.title}</div>
            <div className="mt-0.5 truncate text-[12px] text-slate-500">{summary.subtitle}</div>
          </div>
        </div>

        <div className="mb-2 mt-5 flex items-center justify-between px-1">
          <span className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Выбранные изменения</span>
          <span className="text-[11.5px] font-semibold text-slate-500">{summary.rows.length} {summary.rows.length === 1 ? 'позиция' : summary.rows.length < 5 ? 'позиции' : 'позиций'}</span>
        </div>

        <div className="overflow-hidden rounded-2xl border border-white/[0.065] bg-ink-900/60">
          {summary.rows.map((row, index) => (
            <div key={row.key} className={cn('flex items-center gap-3.5 px-3.5 py-3', index > 0 && 'border-t border-white/[0.055]')}>
              <GameImage src={row.imageUrl} alt={row.name} className="h-[46px] w-[46px] shrink-0 rounded-[11px] border border-white/[0.07] bg-ink-800" imgClassName="object-cover" fallback={<Check className="h-4 w-4 text-slate-600" />} />
              <div className="min-w-0 flex-1">
                {row.label && <div className="text-[10.5px] font-extrabold uppercase tracking-[0.13em] text-ember-400/85">{row.label}</div>}
                <div className="mt-0.5 truncate text-[13.5px] font-bold text-slate-100">{row.name}</div>
              </div>
              <SupportBadge level={row.support} className="shrink-0" />
            </div>
          ))}
        </div>

        {summary.warnings.length > 0 && (
          <div className="mt-4 rounded-2xl border border-amber-400/20 bg-amber-400/[0.055] p-4">
            <div className="flex items-center gap-2 text-[12px] font-extrabold text-amber-300">
              <AlertTriangle className="h-4 w-4" /> На что обратить внимание
            </div>
            <ul className="mt-2 space-y-1.5">
              {summary.warnings.slice(0, 5).map((w, i) => (
                <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-slate-400">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-300/80" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
            {summary.warnings.length > 5 && <div className="mt-2 text-[11.5px] text-slate-500">И ещё {summary.warnings.length - 5}…</div>}
          </div>
        )}

        {existing && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-sky-450/18 bg-sky-450/[0.05] px-3.5 py-2.5 text-[12px] text-slate-400">
            <RefreshCw className="h-3.5 w-3.5 shrink-0 text-sky-450" />
            {isEdit ? 'Изменения сохранятся в существующую конфигурацию пака.' : 'Существующая конфигурация в паке будет обновлена.'}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-black/15 px-7 py-5">
        <button type="button" onClick={onClose} disabled={saving} className="btn btn-ghost">
          <ArrowLeft className="h-4 w-4" /> Вернуться к редактированию
        </button>
        <button type="button" onClick={onConfirm} disabled={saving} className="btn btn-primary btn-lg min-w-[212px]">
          {saving ? <Spinner className="text-[#1c0d07]" /> : existing ? <CheckCircle2 className="h-[18px] w-[18px]" strokeWidth={2.4} /> : <PackagePlus className="h-[18px] w-[18px]" strokeWidth={2.4} />}
          {saving ? 'Сохраняем…' : existing ? (isEdit ? 'Сохранить в паке' : 'Обновить в паке') : 'Добавить в пак'}
        </button>
      </div>
    </Modal>
  )
}
