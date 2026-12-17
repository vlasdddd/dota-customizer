import { useMemo, useState, type JSX } from 'react'
import {
  AlertTriangle, ChevronRight, Download, History, PackageCheck, PackageOpen, Pencil, Plus, RefreshCw, RotateCcw, Search, ShieldCheck, Trash2, XCircle
} from 'lucide-react'
import type { InstallReport, InstalledInfo, PackConfig, SupportLevel, UpdateReport } from '@shared/types'
import { CATEGORY_BY_ID, CATEGORY_DEFS } from '@shared/categories'
import { CategoryIcon } from '../lib/icons'
import { categoryLabel, cn, countLabel, formatBytes, formatDate, plural } from '../lib/format'
import { EmptyState, GameImage, Modal, Pill, SupportBadge } from '../components/ui'
import { InstallModal } from '../components/InstallModal'

export function overallSupport(_config: PackConfig): SupportLevel {
  // В каталоге нет частично устанавливаемых конфигураций: всё, что добавлено в пак, загружается.
  return 'full'
}

function outcomeTone(status: string): string {
  if (status === 'applied') return 'text-mint-400'
  if (status === 'partial') return 'text-amber-300'
  if (status === 'failed') return 'text-rose-450'
  return 'text-slate-500'
}

function outcomeText(status: string): string {
  return status === 'applied' ? 'установлено' : status === 'partial' ? 'частично' : status === 'failed' ? 'ошибка' : 'пропущено'
}

export function PackPage({
  configs,
  installed,
  updateReport,
  onOpenConfig,
  onGoCreate,
  onDeleteConfig,
  onCheckUpdates,
  onDismissUpdate,
  onPackChanged
}: {
  configs: PackConfig[]
  installed: InstalledInfo | null
  updateReport: UpdateReport | null
  onOpenConfig: (config: PackConfig) => void
  onGoCreate: () => void
  onDeleteConfig: (id: string) => Promise<void>
  onCheckUpdates: () => Promise<void>
  onDismissUpdate: () => void
  onPackChanged: (report: InstallReport) => void
}): JSX.Element {
  const [filter, setFilter] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState<'install' | 'restore' | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PackConfig | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [checking, setChecking] = useState(false)

  const presentCategories = useMemo(() => {
    const set = new Set(configs.map((c) => c.category))
    return CATEGORY_DEFS.filter((c) => set.has(c.id))
  }, [configs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return configs.filter((c) => {
      if (filter !== 'all' && c.category !== filter) return false
      if (!q) return true
      const hay = `${c.title} ${c.subtitle} ${categoryLabel(c.category)} ${c.selections.map((s) => `${s.slotLabel || ''} ${s.itemName}`).join(' ')}`.toLowerCase()
      return q.split(/\s+/).every((part) => hay.includes(part))
    })
  }, [configs, filter, query])

  const supportedCount = configs.filter((c) => overallSupport(c) !== 'none').length
  const unsupportedCount = configs.length - supportedCount
  const outcomes = useMemo(() => new Map((installed?.configOutcomes || []).map((o) => [o.configId, o])), [installed])

  const handleCheck = async (): Promise<void> => {
    setChecking(true)
    try { await onCheckUpdates() } finally { setChecking(false) }
  }

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await onDeleteConfig(deleteTarget.id)
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-8 pt-6 xl:px-9">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="eyebrow">Пак Dota 2</div>
              <h1 className="mt-1.5 text-[32px] font-black leading-tight tracking-[-0.035em] text-white">Общий пак изменений</h1>
              <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-slate-400">
                Здесь собраны все конфигурации из разных категорий. Откройте любую, чтобы изменить предметы, затем загрузите пак в Dota 2 одним VPK-файлом.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => { void handleCheck() }} disabled={checking || modal !== null} className="btn btn-ghost">
                <RefreshCw className={cn('h-4 w-4', checking && 'animate-spin')} /> {checking ? 'Проверяем…' : 'Проверить обновления'}
              </button>
            </div>
          </div>

          {installed && (
            <div className="relative mb-5 overflow-hidden rounded-[22px] border border-mint-400/20 bg-gradient-to-r from-mint-400/[0.085] via-ink-875 to-ink-875 p-5">
              <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-mint-400/10 blur-3xl" />
              <div className="relative flex flex-wrap items-center justify-between gap-5">
                <div className="flex min-w-0 items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-mint-400/25 bg-mint-400/10 text-mint-400">
                    <PackageCheck className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">Пак загружен в Dota 2</h2>
                      <Pill tone="mint"><span className="h-1.5 w-1.5 rounded-full bg-mint-400" /> {installed.pakName}</Pill>
                      {installed.extraFiles && installed.extraFiles.length > 0 && installed.pakName !== 'maps/dota.vpk' && <Pill tone="mint">+ maps/dota.vpk</Pill>}
                      {installed.configOutcomes.some((o) => o.status === 'skipped' || o.status === 'partial' || o.status === 'failed') && (
                        <Pill tone="ember">Есть замечания</Pill>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-400">
                      {installed.slot > 0 && <span>Слот <span className="font-bold text-slate-200">pak{String(installed.slot).padStart(2, '0')}</span></span>}
                      <span>Файлов: <span className="font-bold text-slate-200">{installed.fileCount}</span></span>
                      <span>Размер: <span className="font-bold text-slate-200">{formatBytes(installed.sizeBytes)}</span></span>
                      <span>Загружен: <span className="font-bold text-slate-200">{formatDate(installed.installedAt)}</span></span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
                      {installed.configOutcomes.map((o) => (
                        <span key={o.configId} className="inline-flex items-center gap-1.5 text-slate-400">
                          <span className={cn('h-1.5 w-1.5 rounded-full', o.status === 'applied' ? 'bg-mint-400' : o.status === 'partial' ? 'bg-amber-300' : o.status === 'failed' ? 'bg-rose-450' : 'bg-slate-600')} />
                          {o.title} <span className={outcomeTone(o.status)}>· {outcomeText(o.status)}</span>
                        </span>
                      ))}
                    </div>
                    <div className="mt-2 text-[11px] text-slate-600">Резервная копия и журнал отката: {installed.backupId}</div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => setModal('restore')} className="btn btn-danger" title="Удалить установленный пак и вернуть оригинальные файлы">
                    <RotateCcw className="h-4 w-4" /> Восстановить оригиналы
                  </button>
                </div>
              </div>
              <div className="relative mt-4 flex items-start gap-2 border-t border-white/[0.06] pt-3.5 text-[11.5px] text-slate-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-400/80" />
                Если вы изменили или удалили конфигурации после загрузки, нажмите «Загрузить пак в Dota 2» ещё раз — {installed.slot > 0 ? `файл pak${String(installed.slot).padStart(2, '0')}` : 'карта maps/dota.vpk'} будет пересобран{installed.extraFiles && installed.extraFiles.length > 0 ? ' вместе с картой maps/dota.vpk' : ''}.
              </div>
            </div>
          )}

          {updateReport?.changed && (
            <div className="mb-5 rounded-[22px] border border-sky-450/20 bg-sky-450/[0.045] p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-450/25 bg-sky-450/10 text-sky-450"><History className="h-5 w-5" /></div>
                  <div>
                    <h3 className="text-[14.5px] font-extrabold text-white">
                      Dota 2 обновлена{updateReport.fromVersion && updateReport.toVersion ? `: сборка ${updateReport.fromVersion} → ${updateReport.toVersion}` : ''}
                    </h3>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <Pill tone="mint">Совместимо: {updateReport.compatible.length}</Pill>
                      <Pill tone={updateReport.incompatible.length > 0 ? 'ember' : 'default'}>Несовместимо: {updateReport.incompatible.length}</Pill>
                      <Pill tone={updateReport.rebuilt ? 'mint' : 'default'}>{updateReport.rebuilt ? 'Пак пересобран автоматически' : 'Пересборка не выполнялась'}</Pill>
                    </div>
                    <ul className="mt-3 space-y-1 text-[12px] leading-relaxed text-slate-400">
                      {updateReport.notes.map((n, i) => <li key={i}>• {n}</li>)}
                    </ul>
                    {updateReport.incompatible.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        {updateReport.incompatible.map((c) => (
                          <div key={c.configId} className="flex items-start gap-2 text-[12px] text-amber-200/90">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span><span className="font-bold">{c.title}:</span> {c.reason}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <button type="button" onClick={onDismissUpdate} className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-white" aria-label="Скрыть отчёт об обновлении">
                  <XCircle className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {configs.length === 0 ? (
            <EmptyState
              icon={<PackageOpen className="h-7 w-7" />}
              title="Пак пока пуст"
              description="Создайте первую конфигурацию: выберите героя или категорию косметики, отметьте предметы и добавьте их в общий пак. Здесь появятся все ваши изменения."
              action={<button type="button" onClick={onGoCreate} className="btn btn-primary btn-lg"><Plus className="h-5 w-5" strokeWidth={2.4} /> Создать первый пак</button>}
            />
          ) : (
            <>
              <div className="panel mb-4 flex flex-wrap items-center gap-2 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button type="button" onClick={() => setFilter('all')} className={cn('chip !h-[36px]', filter === 'all' && 'chip-active')}>
                    Все <span className="ml-0.5 opacity-70">{configs.length}</span>
                  </button>
                  {presentCategories.map((cat) => {
                    const count = configs.filter((c) => c.category === cat.id).length
                    return (
                      <button key={cat.id} type="button" onClick={() => setFilter(cat.id)} className={cn('chip !h-[36px]', filter === cat.id && 'chip-active')}>
                        {cat.title} <span className="ml-0.5 opacity-70">{count}</span>
                      </button>
                    )
                  })}
                </div>
                <label className="field ml-auto min-w-[210px] max-w-[300px] flex-1 !h-[36px]">
                  <Search className="h-4 w-4 shrink-0 text-slate-500" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по паку…" aria-label="Поиск по паку" />
                </label>
              </div>

              {filtered.length === 0 ? (
                <div className="panel px-6 py-10 text-center text-[13px] text-slate-500">
                  По выбранному фильтру конфигураций нет. <button type="button" onClick={() => { setFilter('all'); setQuery('') }} className="font-bold text-ember-400 hover:text-ember-300">Показать все</button>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filtered.map((config, index) => {
                    const cat = CATEGORY_BY_ID[config.category]
                    const support = overallSupport(config)
                    const outcome = outcomes.get(config.id)
                    const installedState = installed && outcome
                    return (
                      <div
                        key={config.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenConfig(config)}
                        onKeyDown={(e) => { if (e.key === 'Enter') onOpenConfig(config) }}
                        style={{ animationDelay: `${Math.min(index, 12) * 28}ms` }}
                        className="group animate-fade-up relative flex cursor-pointer items-center gap-4 overflow-hidden rounded-[20px] border border-white/[0.065] bg-ink-875 p-3.5 pr-5 transition-all duration-220 hover:-translate-y-0.5 hover:border-white/[0.15] hover:bg-ink-850 hover:shadow-[0_22px_46px_-28px_rgba(0,0,0,0.95)]"
                      >
                        <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: cat.accent, opacity: 0.8 }} />
                        <GameImage
                          src={config.imageUrl}
                          alt={config.title}
                          className="h-[96px] w-[112px] shrink-0 rounded-[14px] border border-white/[0.07] bg-ink-800"
                          imgClassName={cn('transition-transform duration-500 group-hover:scale-[1.04]', config.category === 'heroes' || config.category === 'terrains' ? 'object-cover object-top' : 'object-cover')}
                          fallback={<div className="flex h-full w-full items-center justify-center" style={{ color: `${cat.accent}99` }}><CategoryIcon name={cat.icon} className="h-8 w-8" /></div>}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.07] bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-bold text-slate-300">
                              <span style={{ color: cat.accent }}><CategoryIcon name={cat.icon} className="h-3 w-3" /></span>
                              {cat.title}
                            </span>
                            <SupportBadge level={support} />
                            {installedState && (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-500">
                                <span className={cn('h-1.5 w-1.5 rounded-full', outcome!.status === 'applied' ? 'bg-mint-400' : outcome!.status === 'partial' ? 'bg-amber-300' : outcome!.status === 'failed' ? 'bg-rose-450' : 'bg-slate-600')} />
                                В игре: {outcomeText(outcome!.status)}
                              </span>
                            )}
                          </div>
                          <h3 className="mt-1.5 truncate text-[17px] font-extrabold leading-tight tracking-[-0.025em] text-white">{config.title}</h3>
                          <p className="mt-0.5 truncate text-[12px] text-slate-500">{config.subtitle}</p>
                          {config.category === 'heroes' && config.selections.length > 0 && (
                            <div className="mt-2 hidden flex-wrap gap-1.5 md:flex">
                              {config.selections.slice(0, 4).map((sel) => (
                                <span key={`${sel.slot}-${sel.itemId}`} className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-white/[0.055] bg-black/20 px-2 py-1 text-[10.5px] text-slate-400">
                                  <span className="shrink-0 font-bold text-slate-500">{sel.slotLabel}:</span>
                                  <span className="truncate text-slate-300">{sel.itemName}</span>
                                </span>
                              ))}
                              {config.selections.length > 4 && <span className="inline-flex items-center rounded-lg px-1.5 py-1 text-[10.5px] font-semibold text-slate-600">+{config.selections.length - 4}</span>}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenConfig(config) }}
                            className="btn btn-ghost btn-sm"
                            title="Изменить конфигурацию"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Изменить
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDeleteTarget(config) }}
                            className="btn btn-ghost btn-icon btn-sm !w-[34px] text-slate-500 hover:!border-rose-450/30 hover:!bg-rose-450/10 hover:!text-rose-450"
                            title="Удалить конфигурацию"
                            aria-label={`Удалить ${config.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                          <ChevronRight className="ml-1 h-4 w-4 text-slate-600 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-300" />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {configs.length > 0 && (
        <div className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-white/[0.065] bg-ink-925/92 px-7 py-4 backdrop-blur-xl xl:px-9">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border', installed ? 'border-mint-400/25 bg-mint-400/10 text-mint-400' : 'border-ember-500/25 bg-ember-500/10 text-ember-400')}>
              {installed ? <PackageCheck className="h-5 w-5" /> : <PackageOpen className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-extrabold text-slate-100">
                {countLabel(configs.length, ['конфигурация', 'конфигурации', 'конфигураций'])} в паке
                {unsupportedCount > 0 && <span className="ml-2 font-semibold text-amber-300/90">· {unsupportedCount} {plural(unsupportedCount, ['будет пропущена', 'будут пропущены', 'будут пропущены'])}</span>}
              </div>
              <div className="mt-0.5 truncate text-[11.5px] text-slate-500">
                {installed ? `Установлен ${installed.pakName} · повторная загрузка обновит пак в том же слоте` : 'Проверим ресурсы, совместимость и файлы игры, создадим резервную копию и соберём VPK'}
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setModal('install')} disabled={modal !== null} className="btn btn-primary btn-lg min-w-[256px]">
            <Download className="h-[19px] w-[19px]" strokeWidth={2.4} /> Загрузить пак в Dota 2
          </button>
        </div>
      )}

      {modal && (
        <InstallModal
          mode={modal}
          onClose={() => setModal(null)}
          onFinished={(report) => { onPackChanged(report) }}
        />
      )}

      {deleteTarget && (
        <Modal onClose={deleting ? undefined : () => setDeleteTarget(null)} width="max-w-[460px]" labelledBy="delete-modal-title">
          <div className="p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-450/25 bg-rose-450/10 text-rose-450">
              <Trash2 className="h-5 w-5" />
            </div>
            <h2 id="delete-modal-title" className="mt-4 text-[20px] font-black tracking-[-0.025em] text-white">Удалить конфигурацию?</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
              <span className="font-bold text-slate-200">{deleteTarget.title}</span> будет удалена из пака. Оригинальные файлы Dota 2 не пострадают.
              {installed && ' Чтобы изменение попало в игру, загрузите пак заново.'}
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button type="button" onClick={() => setDeleteTarget(null)} disabled={deleting} className="btn btn-ghost">Отмена</button>
              <button type="button" onClick={() => { void confirmDelete() }} disabled={deleting} className="btn btn-danger">
                <Trash2 className="h-4 w-4" /> {deleting ? 'Удаляем…' : 'Удалить'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
