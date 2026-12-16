import { useState, type JSX } from 'react'
import {
  AlertTriangle, CheckCircle2, Clock, Database, FolderOpen, Gamepad2, HardDrive, History, Info, PackageCheck, RefreshCw, RotateCcw, ShieldCheck, Trash2, XCircle
} from 'lucide-react'
import type { Bootstrap, CleanupReport, InstallReport, ModFolderChoice } from '@shared/types'
import { cn, countLabel, errorText, formatBytes, formatDate, formatFullDate, plural } from '../lib/format'
import { Callout, Modal, Pill, Spinner } from '../components/ui'
import { InstallModal } from '../components/InstallModal'

const ACTION_LABELS: Record<string, string> = {
  install: 'Загрузка пака',
  restore: 'Восстановление оригиналов',
  update: 'Проверка обновления',
  recover: 'Восстановление после сбоя',
  cleanup: 'Очистка лишних паков'
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/[0.05] py-2.5 last:border-0">
      <span className="shrink-0 text-[12px] text-slate-500">{label}</span>
      <span className={cn('min-w-0 break-all text-right text-[12px] font-semibold text-slate-200', mono && 'font-mono text-[11px]')}>{value}</span>
    </div>
  )
}

export function SettingsPage({
  boot,
  onRescan,
  onCheckUpdates,
  onUpdateSettings,
  onPackChanged,
  onCleanupPaks,
  notify
}: {
  boot: Bootstrap
  onRescan: () => Promise<void>
  onCheckUpdates: () => Promise<void>
  onUpdateSettings: (patch: { modFolder: ModFolderChoice }) => Promise<void>
  onPackChanged: (report: InstallReport) => void
  onCleanupPaks: () => Promise<CleanupReport>
  notify: (tone: 'success' | 'error' | 'info', title: string, message?: string) => void
}): JSX.Element {
  const game = boot.game
  const installed = boot.pack.installed
  const [scanning, setScanning] = useState(false)
  const [checking, setChecking] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [changingFolder, setChangingFolder] = useState(false)
  const [cleanupOpen, setCleanupOpen] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [cleanupReport, setCleanupReport] = useState<CleanupReport | null>(null)

  const run = async (kind: 'scan' | 'check'): Promise<void> => {
    if (kind === 'scan') setScanning(true)
    else setChecking(true)
    try {
      if (kind === 'scan') await onRescan()
      else await onCheckUpdates()
    } finally {
      setScanning(false)
      setChecking(false)
    }
  }

  const openFolder = async (target: 'game' | 'mods' | 'data'): Promise<void> => {
    try { await window.dota.openPath(target) } catch (error) { notify('error', 'Не удалось открыть папку', errorText(error)) }
  }

  const changeModFolder = async (choice: ModFolderChoice): Promise<void> => {
    setChangingFolder(true)
    try { await onUpdateSettings({ modFolder: choice }) } finally { setChangingFolder(false) }
  }

  const runCleanup = async (): Promise<void> => {
    setCleaning(true)
    try {
      const report = await onCleanupPaks()
      setCleanupOpen(false)
      setCleanupReport(report)
    } catch (error) {
      setCleanupOpen(false)
      notify('error', 'Не удалось очистить лишние паки', errorText(error))
    } finally {
      setCleaning(false)
    }
  }

  const busy = scanning || checking || changingFolder || cleaning

  return (
    <div className="scroll-thin h-full overflow-y-auto overscroll-contain">
      <div className="animate-fade-up mx-auto w-full max-w-[1480px] px-7 pb-14 pt-6 xl:px-9">
      <div className="mb-6">
        <div className="eyebrow">Настройки</div>
        <h1 className="mt-1.5 text-[32px] font-black leading-tight tracking-[-0.035em] text-white">Игра, хранилище и безопасность</h1>
        <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-slate-400">
          Dota Customizer работает локально: читает ресурсы установленной Dota 2, хранит конфигурации в SQLite и пишет только собственные VPK в языковую папку.
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          {/* Dota 2 */}
          <section className="panel p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className={cn('flex h-11 w-11 items-center justify-center rounded-[14px] border', game.found ? 'border-mint-400/25 bg-mint-400/10 text-mint-400' : 'border-rose-450/25 bg-rose-450/10 text-rose-450')}>
                  <Gamepad2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">Dota 2</h2>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px]">
                    {game.found ? <CheckCircle2 className="h-3.5 w-3.5 text-mint-400" /> : <XCircle className="h-3.5 w-3.5 text-rose-450" />}
                    <span className={game.found ? 'text-mint-400' : 'text-rose-450'}>{game.found ? 'Установка найдена и прочитана' : 'Установленная Dota 2 не найдена'}</span>
                  </div>
                </div>
              </div>
              <button type="button" onClick={() => { void openFolder('game') }} disabled={!game.found} className="btn btn-ghost btn-sm">
                <FolderOpen className="h-4 w-4" /> Открыть папку игры
              </button>
            </div>

            {!game.found ? (
              <Callout tone="danger" className="mt-4">
                {game.modFolderReason} Установите Dota 2 через Steam или запустите приложение с переменной <span className="font-mono">DOTA_CUSTOMIZER_GAME_DIR</span>, указывающей на папку установки.
              </Callout>
            ) : (
              <>
                <div className="mt-4 rounded-xl border border-white/[0.055] bg-black/20 px-3.5 py-2.5 font-mono text-[11.5px] leading-relaxed text-slate-400 break-all">{game.installDir}</div>
                <div className="mt-2 grid grid-cols-1 gap-x-8 md:grid-cols-2">
                  <div>
                    <InfoRow label="Версия клиента" value={game.version || '—'} />
                    <InfoRow label="Дата сборки" value={game.versionDate || '—'} />
                    <InfoRow label="Язык озвучки" value={game.audioLanguage || 'не определён'} />
                    <InfoRow label="Язык интерфейса" value={game.uiLanguage || 'не определён'} />
                  </div>
                  <div>
                    <InfoRow label="Индекс pak01" value={`${game.indexEntries.toLocaleString('ru-RU')} файлов`} />
                    <InfoRow label="Хеш индекса" value={game.indexHash ? `${game.indexHash.slice(0, 20)}…` : '—'} mono />
                    <InfoRow label="Каталог построен" value={formatFullDate(boot.catalog?.builtAt)} />
                    <InfoRow label="Последняя проверка обновлений" value={boot.updateReport ? formatFullDate(boot.updateReport.checkedAt) : 'ещё не выполнялась'} />
                  </div>
                </div>
              </>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-white/[0.055] pt-4">
              <button type="button" onClick={() => { void run('check') }} disabled={busy || !game.found} className="btn btn-primary btn-sm">
                {checking ? <Spinner className="h-4 w-4 text-[#1c0d07]" /> : <RefreshCw className="h-4 w-4" />} {checking ? 'Проверяем…' : 'Проверить обновления Dota 2'}
              </button>
              <button type="button" onClick={() => { void run('scan') }} disabled={busy || !game.found} className="btn btn-ghost btn-sm">
                {scanning ? <Spinner className="h-4 w-4" /> : <Database className="h-4 w-4" />} {scanning ? 'Пересканируем…' : 'Пересканировать каталог из файлов игры'}
              </button>
              {boot.catalog && (
                <span className="ml-auto text-[11.5px] text-slate-500">
                  Каталог: <span className="font-bold text-slate-300">{boot.catalog.heroCount}</span> героев · <span className="font-bold text-slate-300">{boot.catalog.itemCount.toLocaleString('ru-RU')}</span> записей
                </span>
              )}
            </div>
          </section>

          {/* Папка модов */}
          <section className="panel p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-[14px] border border-ember-500/25 bg-ember-500/10 text-ember-400">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">Языковая папка и VPK</h2>
                  <p className="mt-0.5 text-[12px] text-slate-500">Куда игра монтирует пользовательские pakNN-архивы</p>
                </div>
              </div>
              <button type="button" onClick={() => { void openFolder('mods') }} disabled={!game.found} className="btn btn-ghost btn-sm">
                <FolderOpen className="h-4 w-4" /> Открыть папку модов
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
              <div className="rounded-xl border border-white/[0.055] bg-black/20 px-3.5 py-3">
                <div className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Папка модов</div>
                <div className="mt-1 font-mono text-[12px] font-semibold text-ember-300">{game.modFolder || '—'}</div>
                <div className="mt-1 break-all font-mono text-[11px] text-slate-500">{game.modFolderPath || '—'}</div>
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-500" htmlFor="mod-folder-select">Размещение модов</label>
                <select
                  id="mod-folder-select"
                  className="select-dark w-full"
                  value={boot.settings.modFolder}
                  disabled={busy || Boolean(installed)}
                  onChange={(e) => { void changeModFolder(e.target.value as ModFolderChoice) }}
                >
                  <option value="auto">Автоматически (по озвучке)</option>
                  <option value="russian">dota_russian</option>
                  <option value="koreana">dota_koreana</option>
                  <option value="schinese">dota_schinese</option>
                </select>
                {installed && <div className="mt-1.5 text-[11px] leading-relaxed text-amber-300/80">Пока пак установлен, папку менять нельзя — сначала восстановите оригиналы.</div>}
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-sky-450/15 bg-sky-450/[0.04] px-3.5 py-3 text-[12px] leading-relaxed text-slate-400">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-450" />
              <div>
                {game.modFolderReason}. Модификации получают слоты <span className="font-mono text-slate-300">pak30–pak99</span> (кроме 64–67), а официальные архивы Valve, включая pak01, не перезаписываются. При установке приложение меняет <span className="font-mono text-slate-300">AudioLanguage</span> в <span className="font-mono text-slate-300">cfg/boot.vcfg</span> на язык папки модов, чтобы Dota её смонтировала; «Восстановить оригиналы» возвращает прежний язык. Если в Steam задан параметр запуска <span className="font-mono text-slate-300">-language</span>, игра может монтировать другую языковую папку — тогда выберите её здесь вручную.
              </div>
            </div>

            {game.modFolderFiles.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {game.modFolderFiles.sort().map((f) => {
                  const ours = installed?.pakName === f
                  return (
                    <span key={f} className={cn('rounded-lg border px-2 py-1 font-mono text-[10.5px] font-semibold', ours ? 'border-mint-400/25 bg-mint-400/10 text-mint-400' : 'border-white/[0.06] bg-white/[0.03] text-slate-500')}>
                      {f}{ours ? ' · наш пак' : ' · файл игры/другой программы'}
                    </span>
                  )
                })}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.055] pt-4">
              <div className="min-w-0 text-[12px] leading-relaxed text-slate-500">
                Очистка удаляет лишние <span className="font-mono text-slate-300">pak30–pak99_dir.vpk</span> и старые <span className="font-mono text-slate-300">maps/dota.vpk</span> в языковых папках, оставляя только {installed ? <span className="font-semibold text-mint-400">{installed.pakName}</span> : 'нужный пак (сейчас установленного пака нет)'}. Файлы Valve и <span className="font-mono text-slate-300">game/dota</span> не затрагиваются.
              </div>
              <button type="button" onClick={() => setCleanupOpen(true)} disabled={busy || !game.found} className="btn btn-ghost btn-sm shrink-0">
                <Trash2 className="h-4 w-4" /> Очистить лишние паки
              </button>
            </div>
          </section>

          {/* Пак и резервные копии */}
          <section className="panel p-5">
            <div className="flex items-center gap-3.5">
              <div className={cn('flex h-11 w-11 items-center justify-center rounded-[14px] border', installed ? 'border-mint-400/25 bg-mint-400/10 text-mint-400' : 'border-white/[0.07] bg-white/[0.03] text-slate-400')}>
                <PackageCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">Установленный пак и резервные копии</h2>
                <p className="mt-0.5 text-[12px] text-slate-500">Точечное удаление только своих файлов и откат перезаписанных</p>
              </div>
            </div>

            {installed ? (
              <>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-mint-400/18 bg-mint-400/[0.05] px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] font-bold text-mint-400">{installed.pakName}</span>
                      <Pill tone="mint">Установлен</Pill>
                      {installed.slot > 0 && <Pill>слот {installed.slot}</Pill>}
                      {installed.extraFiles && installed.extraFiles.length > 0 && installed.pakName !== 'maps/dota.vpk' && <Pill>+ maps/dota.vpk</Pill>}
                    </div>
                    <div className="mt-1.5 text-[12px] text-slate-400">
                      {installed.fileCount} {plural(installed.fileCount, ['файл', 'файла', 'файлов'])} · {formatBytes(installed.sizeBytes)} · загружен {formatDate(installed.installedAt)} · игра сборки {installed.gameVersion}
                    </div>
                    <div className="mt-1 break-all font-mono text-[11px] text-slate-600">{installed.pakPath}</div>
                  </div>
                  <button type="button" onClick={() => setRestoreOpen(true)} disabled={busy} className="btn btn-danger">
                    <RotateCcw className="h-4 w-4" /> Восстановить оригиналы
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {installed.configOutcomes.map((o) => (
                    <div key={o.configId} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-black/15 px-3 py-2 text-[12px]">
                      <span className="truncate font-semibold text-slate-300">{o.title}</span>
                      <span className={cn('shrink-0 font-bold', o.status === 'applied' ? 'text-mint-400' : o.status === 'partial' ? 'text-amber-300' : o.status === 'failed' ? 'text-rose-450' : 'text-slate-500')}>
                        {o.status === 'applied' ? 'установлено' : o.status === 'partial' ? 'частично' : o.status === 'failed' ? 'ошибка' : 'пропущено'}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <Callout tone="info" className="mt-4">
                Пак ещё не загружался: оригинальные файлы Dota 2 не изменены. При загрузке приложение сначала создаёт резервную копию и журнал отката, затем пишет собственный <span className="font-mono">pakNN_dir.vpk</span>. Восстановление удаляет только этот файл.
              </Callout>
            )}

            {boot.history.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 flex items-center gap-2 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-slate-500"><History className="h-3.5 w-3.5" /> Журнал операций</div>
                <div className="overflow-hidden rounded-xl border border-white/[0.055] bg-black/15">
                  {boot.history.slice(0, 7).map((h, i) => (
                    <div key={h.id} className={cn('flex items-start justify-between gap-4 px-3.5 py-2.5', i > 0 && 'border-t border-white/[0.045]')}>
                      <div className="min-w-0">
                        <div className="text-[12px] font-bold text-slate-200">{ACTION_LABELS[h.action] || h.action}</div>
                        <div className="mt-0.5 break-words text-[11.5px] leading-relaxed text-slate-500">{h.summary}</div>
                      </div>
                      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap pt-0.5 text-[11px] text-slate-600"><Clock className="h-3 w-3" /> {formatDate(h.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Безопасность */}
          <section className="panel p-5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-[14px] border border-amber-400/25 bg-amber-400/10 text-amber-300">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[16px] font-extrabold tracking-[-0.02em] text-white">Безопасность и ограничения</h2>
                <p className="mt-0.5 text-[12px] text-slate-500">Что приложение делает и чего не делает</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                'Не изменяет Steam и его файлы',
                'Не изменяет dota2.exe и другие исполняемые файлы',
                'Не вмешивается в процессы игры и античит',
                'Не изменяет сетевое взаимодействие',
                'Пишет только собственные VPK в языковую папку',
                'Хранит резервные копии и журнал отката'
              ].map((line) => (
                <div key={line} className="flex items-start gap-2 rounded-xl border border-white/[0.05] bg-black/15 px-3 py-2.5 text-[12px] leading-relaxed text-slate-300">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-400" /> {line}
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-3.5 py-3 text-[12px] leading-relaxed text-slate-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <span className="font-bold text-amber-200">Отсутствие блокировки не гарантируется.</span> {boot.disclaimer}
              </div>
            </div>
          </section>
        </div>

        {/* Правая колонка */}
        <div className="flex flex-col gap-5">
          <section className="panel p-5">
            <h2 className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-slate-400">Сводка</h2>
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.055] bg-black/15 px-3.5 py-3">
                <span className="flex items-center gap-2 text-[12px] text-slate-400"><Gamepad2 className="h-4 w-4 text-slate-500" /> Dota 2</span>
                <span className={cn('text-[12px] font-bold', game.found ? 'text-mint-400' : 'text-rose-450')}>{game.found ? `Сборка ${game.version || '—'}` : 'Не найдена'}</span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.055] bg-black/15 px-3.5 py-3">
                <span className="flex items-center gap-2 text-[12px] text-slate-400"><Database className="h-4 w-4 text-slate-500" /> Каталог</span>
                <span className="text-[12px] font-bold text-slate-200">{boot.catalog ? `${boot.catalog.heroCount} героев` : '—'}</span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.055] bg-black/15 px-3.5 py-3">
                <span className="flex items-center gap-2 text-[12px] text-slate-400"><PackageCheck className="h-4 w-4 text-slate-500" /> Конфигураций в паке</span>
                <span className="text-[12px] font-bold text-slate-200">{boot.pack.count}</span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.055] bg-black/15 px-3.5 py-3">
                <span className="flex items-center gap-2 text-[12px] text-slate-400"><HardDrive className="h-4 w-4 text-slate-500" /> Состояние игры</span>
                <span className={cn('text-[12px] font-bold', installed ? 'text-mint-400' : 'text-slate-300')}>{installed ? 'Пак загружен' : 'Оригиналы'}</span>
              </div>
            </div>
          </section>

          <section className="panel p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-slate-400">Хранилище</h2>
              <span className="text-[11px] text-slate-600">локально</span>
            </div>
            <div className="mt-3 space-y-2.5 text-[11.5px] leading-relaxed">
              <div>
                <div className="mb-1 font-semibold text-slate-500">Данные приложения</div>
                <div className="break-all rounded-lg border border-white/[0.05] bg-black/20 px-2.5 py-2 font-mono text-[10.5px] text-slate-400">{boot.paths.dataDir}</div>
              </div>
              <div>
                <div className="mb-1 font-semibold text-slate-500">База SQLite</div>
                <div className="break-all rounded-lg border border-white/[0.05] bg-black/20 px-2.5 py-2 font-mono text-[10.5px] text-slate-400">{boot.paths.dbFile}</div>
              </div>
              <div>
                <div className="mb-1 font-semibold text-slate-500">Кэш каталога</div>
                <div className="break-all rounded-lg border border-white/[0.05] bg-black/20 px-2.5 py-2 font-mono text-[10.5px] text-slate-400">{boot.paths.cacheFile}</div>
              </div>
            </div>
            <div className="mt-3.5 flex items-center gap-2">
              <button type="button" onClick={() => { void openFolder('data') }} className="btn btn-ghost btn-sm flex-1"><FolderOpen className="h-4 w-4" /> Открыть папку данных</button>
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
              Изображения не копируются на диск: они декодируются из VPK по мере показа и живут в ограниченном кэше памяти (до 64 МБ). Временные файлы удаляются после операций, резервных копий хранится не больше восьми.
            </p>
          </section>

          <section className="panel p-5">
            <h2 className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-slate-400">Об источнике данных</h2>
            <p className="mt-3 text-[12px] leading-relaxed text-slate-400">
              Герои, слоты, предметы, названия и изображения берутся из установленной Dota 2: <span className="font-mono text-[11px] text-slate-300">pak01_dir.vpk</span>, <span className="font-mono text-[11px] text-slate-300">items_game.txt</span>, <span className="font-mono text-[11px] text-slate-300">npc_heroes</span> и локализации. Сторонние сайты и готовые модели не используются.
            </p>
            <div className="mt-3 rounded-xl border border-white/[0.055] bg-black/15 px-3.5 py-3 text-[11.5px] leading-relaxed text-slate-500">
              Версия приложения <span className="font-bold text-slate-300">0.1.1</span> · Electron · React · TypeScript · SQLite. Технический отчёт по Dota 2 Mod Manager — в <span className="font-mono text-[10.5px] text-slate-400">docs/technical-report-d2mm.md</span>.
            </div>
          </section>
        </div>
      </div>

      {restoreOpen && (
        <InstallModal
          mode="restore"
          onClose={() => setRestoreOpen(false)}
          onFinished={(report) => onPackChanged(report)}
        />
      )}

      {cleanupOpen && (
        <Modal onClose={cleaning ? undefined : () => setCleanupOpen(false)} width="max-w-[520px]" labelledBy="cleanup-modal-title">
          <div className="p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-400/10 text-amber-300">
              <Trash2 className="h-5 w-5" />
            </div>
            <h2 id="cleanup-modal-title" className="mt-4 text-[20px] font-black tracking-[-0.025em] text-white">Очистить лишние паки?</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
              Будут удалены все <span className="font-mono text-slate-300">pak30–pak99_dir.vpk</span> (кроме 64–67), их тома и старые <span className="font-mono text-slate-300">maps/dota.vpk</span> в папках <span className="font-mono text-slate-300">dota_russian</span>, <span className="font-mono text-slate-300">dota_koreana</span> и <span className="font-mono text-slate-300">dota_schinese</span>.
            </p>
            <div className="mt-3 rounded-xl border border-white/[0.06] bg-black/20 px-3.5 py-3 text-[12px] leading-relaxed text-slate-400">
              {installed
                ? <>Останется только установленный пак: <span className="font-mono font-semibold text-mint-400">{installed.pakName}</span>{installed.extraFiles && installed.extraFiles.length > 0 ? ' и maps/dota.vpk' : ''}.</>
                : <>Установленного пака сейчас нет, поэтому будут удалены все лишние паки из этого диапазона. Файлы Valve и папка <span className="font-mono">game/dota</span> не трогаются.</>}
              {' '}Dota 2 должна быть закрыта.
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button type="button" onClick={() => setCleanupOpen(false)} disabled={cleaning} className="btn btn-ghost">Отмена</button>
              <button type="button" onClick={() => { void runCleanup() }} disabled={cleaning} className="btn btn-danger">
                {cleaning ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />} {cleaning ? 'Очищаем…' : 'Очистить'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {cleanupReport && (
        <Modal onClose={() => setCleanupReport(null)} width="max-w-[520px]" labelledBy="cleanup-report-title">
          <div className="p-6">
            <div className={cn('flex h-12 w-12 items-center justify-center rounded-2xl border', cleanupReport.ok ? 'border-mint-400/25 bg-mint-400/10 text-mint-400' : 'border-rose-450/25 bg-rose-450/10 text-rose-450')}>
              {cleanupReport.ok ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
            </div>
            <h2 id="cleanup-report-title" className="mt-4 text-[20px] font-black tracking-[-0.025em] text-white">
              {cleanupReport.ok ? 'Очистка завершена' : 'Очистка не удалась'}
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-400">{cleanupReport.error || cleanupReport.summary}</p>
            {cleanupReport.removed.length > 0 && (
              <div className="mt-4 max-h-[240px] overflow-y-auto rounded-xl border border-white/[0.06] bg-black/20 p-3">
                <div className="mb-2 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-slate-500">Удалено · {cleanupReport.removed.length} · {formatBytes(cleanupReport.freedBytes)}</div>
                <ul className="space-y-1">
                  {cleanupReport.removed.map((r) => (
                    <li key={r.path} className="flex items-center justify-between gap-3 text-[11.5px]">
                      <span className="truncate font-mono text-slate-300">{r.name}</span>
                      <span className="shrink-0 text-slate-500">{formatBytes(r.sizeBytes)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {cleanupReport.kept.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {cleanupReport.kept.map((k) => <Pill key={k} tone="mint">оставлен {k}</Pill>)}
              </div>
            )}
            {cleanupReport.checks.filter((c) => c.status === 'error' || c.status === 'warn').length > 0 && (
              <ul className="mt-3 space-y-1 text-[12px] leading-relaxed text-amber-200/90">
                {cleanupReport.checks.filter((c) => c.status === 'error' || c.status === 'warn').map((c) => <li key={c.id}>• {c.label}: {c.detail}</li>)}
              </ul>
            )}
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => setCleanupReport(null)} className="btn btn-primary">Готово</button>
            </div>
          </div>
        </Modal>
      )}
      </div>
    </div>
  )
}
