import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { Db } from '../db'
import type { CatalogService } from '../catalog/service'
import { dotaIsRunning, listModPaks, MOD_FOLDERS } from '../game/detect'
import { buildVpk, verifyVpkBuffer, VpkArchive, type VpkWriteEntry } from '../game/vpk'
import { addParticleChildren, withParticles } from '../game/model-particles'
import { withStockHitboxes, withSurfaceHitboxes } from '../game/model-hitboxes'
import { particleFacts, type ParticleFacts } from '../game/particle-classify'
import { modelAttachmentBones, modelBoneNames, withAttachments } from '../game/model-attachments'
import { mergedModel } from '../game/model-merge'
import { withBodygroups, withoutMeshes } from '../game/model-bodygroups'
import { clothControlBones, hasCloth, withoutCloth } from '../game/model-cloth'
import { withSkin } from '../game/model-skin'
import { bakeIdlePose } from '../game/model-idle-pose'
import { modelBindBonePositions, modernStaticWearableForHost, prepareModernWearableCodec, staticWearableForHost, withAgrpFromDataSkeleton } from '../game/model-static-wearable'
import { withWearableSkeletons } from '../game/model-wearable-animation'
import { bindMoveBetween, modelBoneNameMap, movedSnapshot, remapSnapshotBones, snapshotBindFit, snapshotSkinPoints, type BindMove, type SnapshotSkinPoint } from '../game/model-snapshot-bones'
import { displacedSequenceNames, numberedAs, withMotionOf } from '../game/model-sequences'
import { compiledPathFor } from '../catalog/build'
import { asModel } from '../game/model-anim'
import { renamed } from '../game/resource-rename'
import { references, resourceBlock, resourceBlocks } from '../game/resource'
import { readKv3, numberOf, setNumber } from '../game/kv3'
import { writeKv3 } from '../game/kv3-write'
import { applyWeatherToEntityLump, weatherFallbackType, weatherProfiles } from '../game/map-weather'
import { WEATHER_TYPE_BY_PARTICLE } from '../game/weather'
import { buildSoundEntries } from '../game/item-sounds'
import type {
  AppEvent,
  CheckItem,
  CleanupReport,
  ConfigCompatibility,
  ConfigInstallOutcome,
  InstallReport,
  InstalledInfo,
  UpdateCheckResult,
  UpdateReport
} from '../../shared/types'
import { planPack, type PackPlan } from './planner'

const RESERVED_SLOTS = new Set([64, 65, 66, 67])
const BACKUP_PREFIX = 'bak-'
const MAX_BACKUPS = 8
const TERRAIN_MAP_REL = 'maps/dota.vpk'
const TERRAIN_MAIN_NAME = 'maps/dota.vpk'

interface BackupMain {
  pakName: string
  pakPath: string
  existedBefore: boolean
  overwroteForeign: boolean
  backupFile: string | null
}

interface BackupExtra {
  path: string
  role: 'terrain-map' | 'obsolete'
  existedBefore: boolean
  overwroteForeign: boolean
  backupFile: string | null
  sizeBytes: number
  entryCount: number
}

interface BackupBootConfig {
  path: string
  /** Язык озвучки до того, как приложение переключило его для монтирования папки модов */
  originalAudio: string | null
  /** Язык, который был установлен для монтирования (russian / koreana / schinese) */
  targetAudio: string
  backupFile: string | null
}

interface BackupAutoexec {
  path: string
  existedBefore: boolean
  backupFile: string | null
  /** Добавляли ли мы наши строки autoexec.cfg (кольцо эмблемы и/или отключение объединения моделей) */
  changed: boolean
}

interface BackupManifest {
  backupId: string
  createdAt: number
  gameVersion: string
  modFolder: string
  main: BackupMain | null
  extras: BackupExtra[]
  /** Изменение AudioLanguage в boot.vcfg; без него Dota не монтирует dota_russian при английской озвучке */
  bootConfig?: BackupBootConfig | null
  /** Строка r_draw_selected_ring 1 в autoexec.cfg для показа эмблемы на кольце выбора героя */
  autoexec?: BackupAutoexec | null
  entries: string[]
  configOutcomes: ConfigInstallOutcome[]
  /* поля старых манифестов (до поддержки ландшафтов) */
  pakName?: string
  pakPath?: string
  existedBefore?: boolean
  overwroteForeign?: boolean
  backupFile?: string | null
}

interface JournalPath {
  path: string
  backupFile: string | null
  existedBefore: boolean
}

interface Journal {
  backupId: string
  state: 'pending' | 'applied' | 'done'
  paths: JournalPath[]
  createdAt: number
  /* поля старых журналов */
  pakPath?: string
  existedBefore?: boolean
  backupFile?: string | null
}

interface BackupTarget {
  path: string
  role: 'main' | 'terrain-map' | 'obsolete' | 'boot-config' | 'autoexec'
  pakName?: string
  sizeBytes: number
  entryCount: number
  overwroteForeign: boolean
}

const RING_MARK = '// Dota Customizer: эмблема на кольце выбора героя'
const RING_LINE = 'r_draw_selected_ring 1'
const COMBINE_MARK = '// Dota Customizer: не объединять модели предметов с телом героя (в матче ломались ткань и материалы)'
const COMBINE_LINE = 'dota_combine_models 0'

/** Добавляет/убирает нашу пару строк в autoexec.cfg, сохраняя остальные строки пользователя. */

/**
 * Break particle recursion through stock child particles.
 *
 * A replacement particle can call a stock child that references the replaced stock path again
 * (Pudge arcana Dismember -> parent_a -> pudge_dismember_null). With the stock placeholder
 * overwritten by the arcana parent this becomes an infinite loop and the effect never plays.
 * Find every reachable particle that points back at the target: point the target's own links at
 * a frozen stock copy, and install rewritten copies of the intermediate children that link back.
 */
export function breakParticleCycles(
  target: string,
  bytes: Buffer,
  archive: { read(p: string): Buffer | null },
  extraEntries: Map<string, VpkWriteEntry>,
  replacedTargets?: ReadonlySet<string>
): Buffer {
  const targetNoC = target.replace(/_c$/i, '').toLowerCase()
  const safeRefs = (buf: Buffer): string[] => {
    try { return references(buf) } catch { return [] }
  }
  const refNoC = (ref: string): string => ref.replace(/_c$/i, '').toLowerCase()
  const isParticleRef = (ref: string): boolean => /\.vpcf$/i.test(ref.replace(/_c$/i, ''))
  // Every stock particle path that this pack replaces, not only this target. A child of one
  // replaced effect may call another replaced path (the arcana Dismember parents call the stock
  // pudge_dismember_null placeholder, which itself is replaced by the arcana effect). Those calls
  // must see the original placeholder, not the other replacement.
  const replaced = new Set<string>((replacedTargets ? [...replacedTargets] : []).map((p) => refNoC(p)))
  replaced.add(targetNoC)
  const frozen = new Map<string, string>() // replaced no-c path -> frozen no-c path
  const frozenRefFor = (noC: string, compiledHint: string): string => {
    const had = frozen.get(noC)
    if (had) return had
    const stockPath = /_c$/i.test(compiledHint) ? compiledHint : `${compiledHint}_c`
    const stock = archive.read(stockPath) ?? archive.read(`${compiledHint.replace(/_c$/i, '')}_c`)
    if (!stock) throw new Error(`Не найден исходный ресурс для заморозки: ${compiledHint}`)
    const hash = crypto.createHash('sha1').update((compiledHint.replace(/_c$/i, '') + '_c').toLowerCase()).digest('hex').slice(0, 10)
    const base = path.posix.basename(noC.replace(/\.vpcf$/i, ''))
    const frozenRef = `particles/dc_frozen/${hash}_${base}`
    const frozenCompiled = `${frozenRef}_c`
    if (!extraEntries.has(frozenCompiled.toLowerCase())) {
      extraEntries.set(frozenCompiled.toLowerCase(), { path: frozenCompiled, data: stock })
    }
    frozen.set(noC, frozenRef)
    return frozenRef
  }
  const needed = new Set<string>()
  const holders = new Map<string, { path: string; data: Buffer }>()
  const seen = new Set<string>([target.toLowerCase()])
  const queue: Array<{ path: string; depth: number }> = []
  const noteRefs = (refs: string[]): string[] => {
    const next: string[] = []
    for (const ref of refs) {
      if (!isParticleRef(ref)) continue
      const noC = refNoC(ref)
      if (replaced.has(noC)) {
        needed.add(noC)
        // Freeze using the referenced spelling; for our own target prefer the compiled target.
        if (noC === targetNoC) frozenRefFor(noC, target)
        else frozenRefFor(noC, ref)
        continue
      }
      next.push(ref)
    }
    return next
  }
  for (const ref of noteRefs(safeRefs(bytes))) queue.push({ path: compiledPathFor(ref), depth: 1 })
  let visited = 0
  while (queue.length > 0 && visited < 256) {
    const { path: childPath, depth } = queue.shift()!
    const key = childPath.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const data = archive.read(childPath)
    if (!data) continue
    visited++
    const refs = safeRefs(data)
    const dangerous = refs.filter((ref) => isParticleRef(ref) && replaced.has(refNoC(ref)))
    if (dangerous.length > 0) holders.set(key, { path: childPath, data })
    for (const ref of dangerous) {
      const noC = refNoC(ref)
      needed.add(noC)
      if (noC === targetNoC) frozenRefFor(noC, target)
      else frozenRefFor(noC, ref)
    }
    if (depth >= 10) continue
    for (const ref of noteRefs(refs.filter((r) => !dangerous.includes(r)))) {
      const next = compiledPathFor(ref)
      if (!seen.has(next.toLowerCase())) queue.push({ path: next, depth: depth + 1 })
    }
  }
  if (needed.size === 0) return bytes
  const rewrite = (buf: Buffer): Buffer => renamed(buf, (value) => {
    if (!isParticleRef(value)) return undefined
    const noC = refNoC(value)
    const frozenRef = frozen.get(noC)
    if (!frozenRef) return undefined
    return /_c$/i.test(value) ? `${frozenRef}_c` : frozenRef
  })
  bytes = rewrite(bytes)
  for (const holder of holders.values()) {
    extraEntries.set(holder.path.toLowerCase(), { path: holder.path, data: rewrite(holder.data) })
  }
  return bytes
}

/** Pudge's hook projectile particles render the weapon-slot model; when the slot file has the
 * bracer merged into it (file-only install), point the projectile at a hook-only copy instead. */
const PUDGE_HOOK_WEAPON_MODEL = 'models/heroes/pudge/righthook.vmdl'
const PUDGE_HOOK_PROJECTILE_MODEL = 'models/dc_generated/pudge_righthook_only.vmdl'

/** Плащ арканы Windranger: ставится на стоковый путь спины героя. */
const ARCANA_CAPE_MODEL = 'models/items/windrunner/windrunner_arcana/wr_arcana_cape.vmdl_c'
const ARCANA_CAPE_TARGET = 'models/heroes/windrunner/windrunner_cape.vmdl_c'

function retargetHookProjectileParticle(file: Buffer, fromModel: string, toModel: string): Buffer | null {
  const fromLower = fromModel.replace(/_c$/i, '').toLowerCase()
  let uses = false
  try {
    uses = references(file).some((r) => r.replace(/_c$/i, '').toLowerCase() === fromLower)
  } catch {
    return null
  }
  if (!uses) return null
  let out = renamed(file, (value) => {
    if (value.replace(/_c$/i, '').toLowerCase() !== fromLower) return undefined
    return /_c$/i.test(value) ? `${toModel}_c` : toModel
  })
  try {
    const block = resourceBlock(out, 'DATA')
    const kv = readKv3(block.data)
    const clearSlot = (node: typeof kv.root): void => {
      if (node.kind === 'object') {
        const cls = node.members.get('_class')
        const isModelRenderer = cls?.kind === 'string' && cls.value === 'C_OP_RenderModels'
        for (const [key, value] of node.members) {
          if (isModelRenderer && key === 'm_EconSlotName' && value.kind === 'string') {
            // Blank disables the economy-slot override so the fixed hook-only model is used.
            value.value = ''
          } else if (isModelRenderer && key === 'm_nModelCP' && value.kind === 'number') {
            // The model override control point would copy the entity at CP7 (Pudge himself) when
            // the economy-slot override is blank; -1 disables it so only m_ModelList is rendered.
            setNumber(kv, value, -1)
          } else clearSlot(value)
        }
      } else if (node.kind === 'array') {
        for (const item of node.items) clearSlot(item)
      }
    }
    clearSlot(kv.root)
    out = block.replace(writeKv3(kv))
  } catch { /* a particle without DATA stays with the renamed reference */ }
  return out
}

/**
 * Arcana Dismember's shared chain/hook glow ropes take their colour from control point 15, whose
 * fallback preview colour is pure white. Without the arcana modifier the ability does not feed the
 * red style colour into that control point, so the ropes show a white aura. Tint their remapped
 * output warm red directly.
 */
function tintArcanaDismemberAmbient(file: Buffer): Buffer | null {
  try {
    const block = resourceBlock(file, 'DATA')
    const kv = readKv3(block.data)
    let changed = false
    const tint = [1, 0.3, 0.14]
    const walk = (node: typeof kv.root): void => {
      if (node.kind === 'object') {
        const cls = node.members.get('_class')
        const cp = node.members.get('m_nCPInput')
        const out = node.members.get('m_vOutputMax')
        if (cls?.kind === 'string' && cls.value === 'C_INIT_RemapCPtoVector'
          && cp?.kind === 'number' && Math.trunc(numberOf(kv, cp)) === 15 && out?.kind === 'array') {
          out.items.forEach((item, i) => {
            if (i < tint.length && item.kind === 'number' && setNumber(kv, item, tint[i])) changed = true
          })
        }
        for (const value of node.members.values()) walk(value)
      } else if (node.kind === 'array') {
        for (const item of node.items) walk(item)
      }
    }
    walk(kv.root)
    return changed ? block.replace(writeKv3(kv)) : null
  } catch {
    return null
  }
}

export function withRingLine(text: string, on: boolean): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const kept: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === RING_MARK) {
      if (lines[i + 1]?.trim() === RING_LINE) i++
      continue
    }
    kept.push(lines[i])
  }
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop()
  const theirs = kept.some((l) => /^\s*r_draw_selected_ring\s+"?1"?\s*(\/\/.*)?$/.test(l))
  if (on && !theirs) kept.push(RING_MARK, RING_LINE)
  return kept.length ? kept.join(eol) + eol : ''
}

const WEATHER_MARK = '// Dota Customizer: погода из установленной Dota 2 (cl_weather)'

/**
 * Adds/removes our marked cl_weather line in autoexec.cfg. Dota's local training/demo modes
 * otherwise ignore the map's weather override; cl_weather selects the same weather enum as the
 * map's weather_type (1 snow, 2 rain, ...). User lines, including a user's own cl_weather, stay.
 */
export function withWeatherLine(text: string, weatherType: number | null): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const kept: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === WEATHER_MARK) {
      if (/^\s*cl_weather\s+\d+\s*$/i.test(lines[i + 1] ?? '')) i++
      continue
    }
    kept.push(lines[i])
  }
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop()
  const value = weatherType && Number.isFinite(weatherType) && weatherType > 0 ? Math.trunc(weatherType) : null
  if (value !== null) kept.push(WEATHER_MARK, `cl_weather ${value}`)
  return kept.length ? kept.join(eol) + eol : ''
}

/**
 * Убирает/добавляет нашу пару строк dota_combine_models 0 в autoexec.cfg.
 * Сейчас установка всегда вызывает on=false: отключение объединения моделей ломало ткань
 * отдельных вещей (плечи Invoker растягивались при беге), а прежняя причина (плащ Dark Artistry)
 * решена вливанием плаща в тело героя и пустой моделью на стоковом пути плаща.
 */
export function withCombineModelsLine(text: string, on: boolean): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const kept: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === COMBINE_MARK) {
      if (lines[i + 1]?.trim() === COMBINE_LINE) i++
      continue
    }
    kept.push(lines[i])
  }
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop()
  const theirs = kept.some((l) => /^\s*dota_combine_models\s+"?0"?\s*(\/\/.*)?$/i.test(l))
  if (on && !theirs) kept.push(COMBINE_MARK, COMBINE_LINE)
  return kept.length ? kept.join(eol) + eol : ''
}

export interface InstallerOptions {
  dataDir: string
  db: Db
  catalog: CatalogService
  emit: (event: AppEvent) => void
  isDotaRunning?: () => boolean
}

function pakNameForSlot(slot: number): string {
  return `pak${String(slot).padStart(2, '0')}_dir.vpk`
}

function isSafePakFileName(name: string): boolean {
  return /^pak\d{2}_dir\.vpk$/i.test(name)
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
}

/** The terrain's own paths ("maps/dota_spring/x", "maps/dota_spring.vmap") as the default map's ("maps/dota/x", "maps/dota.vmap"). */
export function movedTerrainPath(p: string, word: string): string {
  const from = `maps/dota_${word}`.toLowerCase()
  const lower = p.toLowerCase()
  if (lower.startsWith(from)) {
    const rest = p.slice(from.length)
    if (!rest || rest.startsWith('/') || rest.startsWith('.')) return `maps/dota${rest}`
  }
  return p
}

/** Собирает maps/dota.vpk из базовой карты Dota и выбранного ландшафта: переносит terrain paths,
 * сохраняет общие файлы базовой карты и встраивает выбранную погоду в световые зоны. */
export function buildTerrainVpk(
  mapVpkPath: string,
  word: string | null,
  weatherParticle: string | null = null,
  baseMapPath?: string
): { buffer: Buffer; entryCount: number; entries: string[]; sizeBytes: number } {
  if (word && !/^[a-z0-9_]+$/i.test(word)) throw new Error('Некорректное имя ландшафта')
  const src = new VpkArchive(mapVpkPath)
  const sourceResolved = path.resolve(mapVpkPath).toLowerCase()
  let base: VpkArchive | null = null
  if (baseMapPath && path.resolve(baseMapPath).toLowerCase() !== sourceResolved && fs.existsSync(baseMapPath)) {
    base = new VpkArchive(baseMapPath)
  }
  try {
    const weatherMap = base ?? src
    const sourceLumps = weatherParticle
      ? src.list().filter((entry) => entry.path.toLowerCase().endsWith('.vents_c')).map((entry) => src.read(entry.path)).filter((bytes): bytes is Buffer => !!bytes)
      : []
    const fallbackType = weatherParticle ? weatherFallbackType(sourceLumps) : null
    let profiles = new Map()
    if (weatherParticle) {
      const defaultLumps = weatherMap.list()
        .filter((entry) => entry.path.toLowerCase().endsWith('.vents_c'))
        .map((entry) => weatherMap.read(entry.path))
        .filter((bytes): bytes is Buffer => !!bytes)
      const weatherType = WEATHER_TYPE_BY_PARTICLE.get(weatherParticle)
      if (!weatherType) throw new Error(`Неизвестная погодная частица из Dota: ${weatherParticle}`)
      profiles = weatherProfiles(defaultLumps, weatherType)
      if (profiles.size < 4) throw new Error(`В maps/dota.vpk не найдены все световые профили для погоды ${weatherParticle}`)
    }
    // A terrain archive is an overlay: it carries its own world/entities, while the base map
    // archive supplies shared map files (visibility, physics, navigation/camera data). Replacing
    // the base archive with only the terrain entries drops those files and breaks movement/camera.
    const merged = new Map<string, { path: string; data: Buffer }>()
    if (base) {
      for (const entry of base.list()) {
        const lower = entry.path.toLowerCase()
        if (lower.startsWith('maps/dota/worldnodes/')) continue
        if (lower.startsWith('maps/dota/entities/') && lower.endsWith('.vmdl_c')) continue
        const data = base.read(entry.path)
        if (!data) throw new Error(`Не удалось прочитать ${entry.path} из ${path.basename(baseMapPath!)}`)
        merged.set(lower, { path: entry.path, data })
      }
    }
    for (const entry of src.list()) {
      const target = word ? movedTerrainPath(entry.path, word) : entry.path
      let data = src.read(entry.path)
      if (!data) throw new Error(`Не удалось прочитать ${entry.path} из ${path.basename(mapVpkPath)}`)
      // Terrain maps name each other by maps/dota_<word>/... paths inside the compiled files.
      // Rename those references as well so no terrain-specific paths remain in the map.
      if (word && entry.path.toLowerCase().endsWith('_c')) {
        data = renamed(data, (s) => movedTerrainPath(s, word))
      }
      merged.set(target.toLowerCase(), { path: target, data })
    }
    let weatherZones = 0
    for (const entry of merged.values()) {
      if (weatherParticle && entry.path.toLowerCase().endsWith('.vents_c')) {
        const weatherTypeId = WEATHER_TYPE_BY_PARTICLE.get(weatherParticle) ?? null
        const applied = applyWeatherToEntityLump(entry.data, weatherParticle, profiles, fallbackType, weatherTypeId)
        entry.data = applied.data
        weatherZones += applied.zones
      }
    }
    if (weatherParticle && weatherZones === 0) throw new Error('На карте не найдены световые зоны для погодного эффекта')
    if (merged.size === 0) throw new Error(`Архив ландшафта ${path.basename(mapVpkPath)} пуст`)
    const entries: VpkWriteEntry[] = [...merged.values()].map((e) => ({ path: e.path, data: e.data }))
    const buffer = buildVpk(entries)
    const verified = verifyVpkBuffer(buffer)
    if (!verified.ok) throw new Error(verified.error || 'Проверка VPK ландшафта не пройдена')
    return { buffer, entryCount: entries.length, entries: entries.map((e) => e.path), sizeBytes: buffer.length }
  } finally {
    src.close()
    base?.close()
  }
}

function writeAtomicFile(filePath: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, filePath)
}

/** Аккуратно меняет только AudioLanguage в boot.vcfg, сохраняя UILanguage и остальные ключи. */
export function setBootAudioLanguage(text: string | null, audio: string): string {
  if (!text || !/"boot"/i.test(text)) return `"boot"\n{\n\t"AudioLanguage"\t\t"${audio}"\n}\n`
  const re = /("AudioLanguage"\s*")[^"]*(")/i
  if (re.test(text)) return text.replace(re, `$1${audio}$2`)
  if (/"UILanguage"\s*"[^"]*"/i.test(text)) return text.replace(/("UILanguage"\s*"[^"]*")/i, `$1\n\t"AudioLanguage"\t\t"${audio}"`)
  return text.replace(/\}\s*$/, `\t"AudioLanguage"\t\t"${audio}"\n}\n`)
}

export class PackInstaller {
  private readonly dataDir: string
  private readonly db: Db
  private readonly catalog: CatalogService
  private readonly emit: (event: AppEvent) => void
  private readonly runningCheck: () => boolean

  constructor(opts: InstallerOptions) {
    this.dataDir = opts.dataDir
    this.db = opts.db
    this.catalog = opts.catalog
    this.emit = opts.emit
    this.runningCheck = opts.isDotaRunning ?? dotaIsRunning
  }

  private get backupRoot(): string {
    return path.join(this.dataDir, 'backups')
  }

  private get journalRoot(): string {
    return path.join(this.dataDir, 'transactions')
  }

  private safeStoredPath(filePath: string): boolean {
    if (isSafePakFileName(path.basename(filePath))) return true
    if (path.basename(filePath).toLowerCase() === 'dota.vpk' && path.basename(path.dirname(filePath)).toLowerCase() === 'maps') return true
    return path.basename(filePath).toLowerCase() === 'boot.vcfg' && path.basename(path.dirname(filePath)).toLowerCase() === 'cfg'
  }

  /** Откатывает незавершённые файловые операции, оставшиеся после аварийного завершения приложения. */
  recoverPending(): string[] {
    const notes: string[] = []
    if (!fs.existsSync(this.journalRoot)) return notes
    for (const name of fs.readdirSync(this.journalRoot)) {
      if (!/^[a-z0-9-]+\.json$/i.test(name)) continue
      const file = path.join(this.journalRoot, name)
      try {
        const journal = JSON.parse(fs.readFileSync(file, 'utf8')) as Journal
        const targetPaths: JournalPath[] = Array.isArray(journal.paths)
          ? journal.paths
          : journal.pakPath
            ? [{ path: journal.pakPath, backupFile: journal.backupFile ?? null, existedBefore: Boolean(journal.existedBefore) }]
            : []
        if (journal.state === 'done') {
          fs.unlinkSync(file)
          continue
        }
        const committed = this.db.getInstalled()
        if (committed && committed.backupId === journal.backupId) {
          fs.unlinkSync(file)
          continue
        }
        for (const target of targetPaths) {
          if (!this.safeStoredPath(target.path)) continue
          if (target.existedBefore && target.backupFile && fs.existsSync(target.backupFile) && isInside(this.backupRoot, target.backupFile)) {
            fs.mkdirSync(path.dirname(target.path), { recursive: true })
            fs.copyFileSync(target.backupFile, target.path)
            notes.push(`Восстановлен предыдущий файл после прерванной операции: ${target.path}`)
          } else if (fs.existsSync(target.path)) {
            fs.unlinkSync(target.path)
            notes.push(`Удалён недописанный файл после прерванной операции: ${target.path}`)
          }
        }
        fs.unlinkSync(file)
      } catch {
        notes.push(`Не удалось обработать журнал транзакции ${name}`)
      }
    }
    return notes
  }

  private createBackup(targets: BackupTarget[], modFolder: string, gameVersion: string, entries: string[], outcomes: ConfigInstallOutcome[], targetAudio: string, carryBoot?: BackupBootConfig | null, carryAutoexec?: BackupAutoexec | null): { backupId: string; backupDir: string; manifest: BackupManifest } {
    const backupId = `${BACKUP_PREFIX}${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
    const backupDir = path.join(this.backupRoot, backupId)
    fs.mkdirSync(backupDir, { recursive: true })
    let main: BackupMain | null = null
    const extras: BackupExtra[] = []
    let bootConfig: BackupBootConfig | null = null
    let autoexec: BackupAutoexec | null = null
    let extraIndex = 0
    for (const target of targets) {
      const existedBefore = fs.existsSync(target.path)
      let backupFile: string | null = null
      if (target.role === 'boot-config') {
        if (existedBefore) {
          backupFile = path.join(backupDir, 'boot.vcfg')
          fs.copyFileSync(target.path, backupFile)
        }
        const originalAudio = existedBefore ? (/"AudioLanguage"\s+"([^"]+)"/i.exec(fs.readFileSync(target.path, 'utf8'))?.[1]?.toLowerCase() ?? null) : null
        bootConfig = { path: target.path, originalAudio, targetAudio, backupFile }
        continue
      }
      if (target.role === 'autoexec') {
        if (carryAutoexec) {
          // Пересборка уже установленного пака: храним сведения о первоначальном autoexec
          // пользователя, чтобы восстановление вернуло именно его (а не файл с нашими строками).
          if (carryAutoexec.existedBefore && carryAutoexec.backupFile && fs.existsSync(carryAutoexec.backupFile)) {
            backupFile = path.join(backupDir, 'autoexec.cfg')
            fs.copyFileSync(carryAutoexec.backupFile, backupFile)
          }
          autoexec = { path: target.path, existedBefore: carryAutoexec.existedBefore, backupFile, changed: true }
          continue
        }
        if (existedBefore) {
          backupFile = path.join(backupDir, 'autoexec.cfg')
          fs.copyFileSync(target.path, backupFile)
        }
        autoexec = { path: target.path, existedBefore, backupFile, changed: true }
        continue
      }
      if (existedBefore) {
        backupFile = path.join(backupDir, target.role === 'main' ? 'main.vpk' : `extra-${extraIndex++}.vpk`)
        fs.copyFileSync(target.path, backupFile)
      }
      if (target.role === 'main') {
        main = {
          pakName: target.pakName || path.basename(target.path),
          pakPath: target.path,
          existedBefore,
          overwroteForeign: target.overwroteForeign,
          backupFile
        }
      } else {
        extras.push({
          path: target.path,
          role: target.role === 'obsolete' ? 'obsolete' : 'terrain-map',
          existedBefore,
          overwroteForeign: target.overwroteForeign,
          backupFile,
          sizeBytes: target.sizeBytes,
          entryCount: target.entryCount
        })
      }
    }
    // При пересборке уже установленного пака язык озвучки уже переключён; сохраняем сведения
    // о прежнем языке, чтобы «Восстановить оригиналы» вернул именно его.
    if (!bootConfig && carryBoot) {
      let backupFile: string | null = null
      if (carryBoot.backupFile && fs.existsSync(carryBoot.backupFile)) {
        backupFile = path.join(backupDir, 'boot.vcfg')
        fs.copyFileSync(carryBoot.backupFile, backupFile)
      }
      bootConfig = { path: carryBoot.path, originalAudio: carryBoot.originalAudio, targetAudio: carryBoot.targetAudio || targetAudio, backupFile }
    }
    const manifest: BackupManifest = {
      backupId,
      createdAt: Date.now(),
      gameVersion,
      modFolder,
      main,
      extras,
      bootConfig,
      autoexec,
      entries,
      configOutcomes: outcomes
    }
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
    return { backupId, backupDir, manifest }
  }

  private backupManifest(backupId: string): BackupManifest | null {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(this.backupRoot, backupId, 'manifest.json'), 'utf8')) as BackupManifest
      if (!manifest.main && manifest.pakPath) {
        manifest.main = {
          pakName: manifest.pakName || path.basename(manifest.pakPath),
          pakPath: manifest.pakPath,
          existedBefore: Boolean(manifest.existedBefore),
          overwroteForeign: Boolean(manifest.overwroteForeign),
          backupFile: manifest.backupFile ?? null
        }
      }
      if (!Array.isArray(manifest.extras)) manifest.extras = []
      return manifest
    } catch {
      return null
    }
  }

  private pruneBackups(keepBackupId: string): void {
    try {
      const dirs = fs.readdirSync(this.backupRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^bak-\d+-[a-f0-9]+$/i.test(d.name))
        .map((d) => ({ name: d.name, at: fs.statSync(path.join(this.backupRoot, d.name)).mtimeMs }))
        .sort((a, b) => b.at - a.at)
      let kept = 0
      for (const dir of dirs) {
        if (dir.name === keepBackupId || kept < MAX_BACKUPS) {
          kept++
          continue
        }
        fs.rmSync(path.join(this.backupRoot, dir.name), { recursive: true, force: true })
      }
    } catch { /* очистка старых резервных копий не должна ломать установку */ }
  }

  private static outcomeFromPlan(plan: PackPlan, appliedByConfig: Map<string, number>): ConfigInstallOutcome[] {
    return plan.plans.map((p) => {
      let status: ConfigInstallOutcome['status']
      if (p.status === 'ready') status = 'applied'
      else if (p.status === 'partial') status = 'partial'
      else if (p.status === 'conflict') status = 'failed'
      else status = 'skipped'
      return {
        configId: p.config.id,
        title: p.config.title,
        category: p.category,
        status,
        appliedFiles: appliedByConfig.get(p.config.id) ?? 0,
        note: p.status === 'ready' ? 'Все выбранные ресурсы установлены' : p.reason
      }
    })
  }

  private fail(action: InstallReport['action'], checks: CheckItem[], error: string, plan: PackPlan | null = null, warnings: string[] = []): InstallReport {
    this.db.addHistory(action, 'error', error)
    return {
      ok: false,
      action,
      summary: 'Операция не выполнена',
      error,
      checks,
      configs: plan ? PackInstaller.outcomeFromPlan(plan, new Map()) : [],
      warnings,
      finishedAt: Date.now()
    }
  }

  /** Полная проверка и применение пака: pakNN_dir.vpk для ресурсов и maps/dota.vpk для ландшафта. */
  async install(): Promise<InstallReport> {
    await prepareModernWearableCodec().catch(() => {})
    const checks: CheckItem[] = []
    const step = (id: string, label: string, status: CheckItem['status'], detail: string): CheckItem => {
      const item: CheckItem = { id, label, status, detail }
      const idx = checks.findIndex((c) => c.id === id)
      if (idx >= 0) checks[idx] = item
      else checks.push(item)
      this.emit({ type: 'install:step', step: item })
      return item
    }

    step('game', 'Dota 2 и папка модов', 'pending', 'Проверяем установку игры…')
    const detect = this.catalog.refreshDetection()
    const info = detect.info
    if (!info.found || !info.gameDir || !info.modFolderPath) {
      step('game', 'Dota 2 и папка модов', 'error', 'Dota 2 не найдена. Укажите установленную игру.')
      return this.fail('install', checks, 'Dota 2 не найдена. Установите игру или проверьте путь в настройках.')
    }
    const modFolder = info.modFolderPath
    const gameRoot = path.join(detect.installDir!, 'game')
    if (!isInside(gameRoot, modFolder)) {
      step('game', 'Dota 2 и папка модов', 'error', 'Папка модов находится вне каталога game Dota 2')
      return this.fail('install', checks, 'Некорректный путь папки модов')
    }
    step('game', 'Dota 2 и папка модов', 'ok', `Сборка ${info.version || '—'} · ${info.modFolder}`)

    step('process', 'Игра не запущена', 'pending', 'Проверяем процессы Dota 2…')
    if (this.runningCheck()) {
      step('process', 'Игра не запущена', 'error', 'Dota 2 запущена. Закройте игру и повторите загрузку пака.')
      return this.fail('install', checks, 'Dota 2 запущена. Закройте игру, чтобы приложение могло записать файлы мода.')
    }
    step('process', 'Игра не запущена', 'ok', 'dota2.exe не запущена')

    step('resources', 'Ресурсы и конфигурации', 'pending', 'Читаем выбранные ресурсы…')
    const { data, archive } = this.catalog.requireData()
    const configs = this.db.listConfigs()
    if (configs.length === 0) {
      step('resources', 'Ресурсы и конфигурации', 'error', 'Пак пуст: добавьте хотя бы одну конфигурацию.')
      return this.fail('install', checks, 'Пак пуст — сначала добавьте косметику в разделе «Создать пак».')
    }
    step('resources', 'Ресурсы и конфигурации', 'ok', `Конфигураций: ${configs.length} · ресурсов в игре: ${archive.size.toLocaleString('ru-RU')}`)

    step('compat', 'Совместимость модификаций', 'pending', 'Сверяем слоты, источники и конфликты путей…')
    const plan = planPack(configs, data, archive)
    const appliedByConfig = new Map<string, number>()
    for (const file of plan.files) appliedByConfig.set(file.configId, (appliedByConfig.get(file.configId) ?? 0) + 1)
    if (plan.errors.length > 0) {
      step('compat', 'Совместимость модификаций', 'error', plan.errors[0])
      return this.fail('install', checks, plan.errors[0], plan, plan.warnings)
    }
    const hasMain = plan.files.length > 0
    const terrainPlan = plan.plans.find((p) => p.terrainWord && (p.status === 'ready' || p.status === 'partial'))
    const terrainWord = terrainPlan?.terrainWord || null
    const weatherParticle = plan.weatherParticle
    const needsMapVpk = Boolean(terrainWord || weatherParticle)
    if (!hasMain && !needsMapVpk) {
      const reason = plan.unsupportedCount > 0
        ? 'В паке нет конфигураций, которые можно установить файлами. ' + (plan.plans.find((p) => p.status === 'unsupported')?.reason || '')
        : 'Не найдено ни одной операции для установки.'
      step('compat', 'Совместимость модификаций', 'error', reason)
      return this.fail('install', checks, reason, plan, plan.warnings)
    }
    step(
      'compat',
      'Совместимость модификаций',
      plan.unsupportedCount > 0 ? 'warn' : 'ok',
      `Будет установлено: ${plan.supportedCount} из ${configs.length} конфигураций · файлов: ${plan.files.length}${terrainWord ? ` + карта ландшафта (${terrainWord})` : ''}${weatherParticle ? ' + погода в карте' : ''}${plan.unsupportedCount ? ` · пропущено: ${plan.unsupportedCount}` : ''}`
    )

    step('files', 'Файлы игры и ресурсы', 'pending', 'Проверяем наличие исходных ресурсов…')
    const missing: string[] = []
    for (const file of plan.files) {
      if (!archive.has(file.source)) missing.push(`нет источника: ${file.source}`)
      if (!archive.has(file.target)) missing.push(`нет стокового файла: ${file.target}`)
    }
    if (hasMain && (!fs.existsSync(path.join(info.gameDir, 'pak01_dir.vpk')) || !fs.existsSync(path.join(info.gameDir, 'pak01_000.vpk')))) {
      missing.push('не найдены базовые архивы pak01_dir.vpk / pak01_000.vpk')
    }
    const defaultMapPath = path.join(info.gameDir, 'maps', 'dota.vpk')
    const mapSourcePath = terrainWord
      ? path.join(info.gameDir, 'maps', `dota_${terrainWord}.vpk`)
      : weatherParticle ? defaultMapPath : null
    if (terrainWord && mapSourcePath && !fs.existsSync(mapSourcePath)) missing.push(`не найден архив ландшафта maps/dota_${terrainWord}.vpk`)
    if (needsMapVpk && !fs.existsSync(defaultMapPath)) missing.push('не найден базовый архив maps/dota.vpk для сборки карты')
    if (missing.length > 0) {
      step('files', 'Файлы игры и ресурсы', 'error', missing.slice(0, 3).join('; '))
      return this.fail('install', checks, `Проверка файлов игры не пройдена: ${missing[0]}`, plan, plan.warnings)
    }
    step('files', 'Файлы игры и ресурсы', 'ok', `Ресурсов найдено: ${plan.files.length}${mapSourcePath ? ` · карта ${terrainWord ? `maps/dota_${terrainWord}.vpk` : 'maps/dota.vpk'} найдена` : ''}`)

    const previous = this.db.getInstalled()
    const previousModFolder = previous
      ? previous.pakName === TERRAIN_MAIN_NAME
        ? path.dirname(path.dirname(previous.pakPath))
        : path.dirname(previous.pakPath)
      : null
    if (previous && previousModFolder && !samePath(previousModFolder, modFolder)) {
      step('slot', 'Слот загрузки VPK', 'error', 'Ранее установленный пак находится в другой языковой папке. Сначала восстановите оригиналы в настройках.')
      return this.fail('install', checks, 'Пак уже установлен в другую языковую папку — сначала восстановите оригиналы.')
    }

    step('slot', 'Слот загрузки VPK', 'pending', 'Подбираем свободный pakNN…')
    let slot = 0
    let pakName = TERRAIN_MAIN_NAME
    let mainFinalPath: string | null = null
    let reusedSlot = false
    if (hasMain) {
      if (previous && isSafePakFileName(previous.pakName) && previous.slot >= 30 && previous.slot <= 99 && !RESERVED_SLOTS.has(previous.slot)) {
        slot = previous.slot
        reusedSlot = true
      } else {
        const used = new Set(listModPaks(modFolder).map((n) => n.toLowerCase()))
        for (let n = 30; n <= 99; n++) {
          if (RESERVED_SLOTS.has(n)) continue
          if (!used.has(pakNameForSlot(n).toLowerCase())) {
            slot = n
            break
          }
        }
      }
      if (!slot) {
        step('slot', 'Слот загрузки VPK', 'error', 'Свободные слоты pak30–pak99 закончились.')
        return this.fail('install', checks, 'Нет свободного слота VPK в языковой папке (pak30–pak99).')
      }
      pakName = pakNameForSlot(slot)
      mainFinalPath = path.join(modFolder, pakName)
      step('slot', 'Слот загрузки VPK', 'ok', `${pakName} → ${info.modFolder}${reusedSlot ? ' · слот переиспользуется' : ''}`)
    } else {
      step('slot', 'Слот загрузки VPK', 'ok', 'Только ландшафт: pakNN не требуется, карта ставится как maps/dota.vpk')
    }
    const mapFinalPath = needsMapVpk ? path.join(modFolder, 'maps', 'dota.vpk') : null

    // Dota монтирует dota_<язык> только когда AudioLanguage совпадает с этим языком.
    // При английской озвучке папка dota_russian не монтируется, поэтому на время установки
    // переключаем AudioLanguage для монтирования языковой папки и возвращаем прежний при восстановлении.
    const modSuffix = (info.modFolder || '').replace(/^dota_/, '').toLowerCase()
    const canPinLanguage = ['russian', 'koreana', 'schinese'].includes(modSuffix)
    const bootPath = path.join(info.gameDir, 'cfg', 'boot.vcfg')
    const bootTextBefore = fs.existsSync(bootPath) ? fs.readFileSync(bootPath, 'utf8') : null
    const audioBefore = bootTextBefore ? (/"AudioLanguage"\s+"([^"]+)"/i.exec(bootTextBefore)?.[1]?.toLowerCase() ?? null) : null
    const needsBootPin = canPinLanguage && audioBefore !== modSuffix
    const bootPatchedText = needsBootPin ? setBootAudioLanguage(bootTextBefore, modSuffix) : null
    // Эмблема на кольце выбора героя: Dota рисует кольцо только при r_draw_selected_ring 1.
    // dota_combine_models 0 из прошлых версий отключал объединение моделей предметов с телом
    // героя и ломал ткань (плечи Invoker растягивались при беге). Оставляем объединение
    // включённым и убираем нашу старую пару строк из autoexec.cfg.
    const autoexecPath = path.join(info.gameDir, 'cfg', 'autoexec.cfg')
    const autoexecBefore = fs.existsSync(autoexecPath) ? fs.readFileSync(autoexecPath, 'utf8') : null
    const autoexecBeforeText = autoexecBefore ?? ''
    const ringOn = plan.emblemParticles.length > 0
    const weatherTypeId = plan.weatherParticle ? WEATHER_TYPE_BY_PARTICLE.get(plan.weatherParticle) ?? null : null
    const autoexecWithWeather = withWeatherLine(autoexecBeforeText, weatherTypeId)
    const autoexecWithRing = withRingLine(autoexecWithWeather, ringOn)
    const autoexecWanted = withCombineModelsLine(autoexecWithRing, false)
    const autoexecAfter = autoexecWanted === autoexecBeforeText ? null : autoexecWanted
    const needsAutoexec = autoexecAfter !== null
    if (needsAutoexec) {
      if (autoexecWithWeather !== autoexecBeforeText) {
        step(
          'weather', 'Погода в autoexec.cfg', 'ok',
          weatherTypeId
            ? `В autoexec.cfg добавлена строка cl_weather ${weatherTypeId} — погода будет видна и в тренировке/деморежиме`
            : 'Наша строка cl_weather удалена из autoexec.cfg — погода больше не выбрана'
        )
      }
      if (autoexecWithRing !== autoexecWithWeather) {
        step(
          'ring',
          'Эмблема на кольце героя',
          'ok',
          ringOn
            ? 'В autoexec.cfg добавлена строка r_draw_selected_ring 1 — кольцо с эмблемой под выбранным героем будет видно'
            : 'Строка r_draw_selected_ring удалена из autoexec.cfg — эмблема больше не выбрана'
        )
      }
      if (autoexecWanted !== autoexecWithRing) {
        step(
          'combine',
          'Объединение моделей',
          'ok',
          'Строка dota_combine_models удалена из autoexec.cfg — объединение моделей снова включено, ткань предметов (плечи Invoker) не растягивается'
        )
      }
    }
    step(
      'language',
      'Монтирование языковой папки',
      needsBootPin ? 'warn' : 'ok',
      needsBootPin
        ? `AudioLanguage: ${audioBefore ?? 'не задан'} → ${modSuffix} (иначе Dota не смонтирует ${info.modFolder}). При восстановлении оригиналов вернётся ${audioBefore ?? 'исходное значение'}.`
        : `AudioLanguage = ${modSuffix} — папка ${info.modFolder} монтируется игрой`
    )

    step('vpk', 'Подготовка VPK-пакетов', 'pending', 'Собираем архивы из ресурсов игры…')
    let vpkBuffer: Buffer | null = null
    let vpkEntryPaths: string[] = []
    let mapBuild: ReturnType<typeof buildTerrainVpk> | null = null
    try {
      if (hasMain) {
        // Собираем итоговые записи VPK: модель может быть записана с прикреплёнными через
        // particle_cfg_list эффектами (particle_create предмета), а эффекты эмблем добавляются
        // ко всем базовым моделям героев, чтобы аура была под героем и его иллюзиями.
        interface PlannedEntry {
          source: string
          kind: 'model' | 'particle' | 'image' | 'snapshot'
          inject: string[]
          children: string[]
          strip: string[]
          /** Attachment definitions to copy into this model before it is written. */
          attachCopies: Array<{ from: string; names: string[] }>
          /** Whether a particle hosted here needs surface hitboxes (C_INIT_CreateOnModel). */
          needsSurface: boolean
          /** Models merged into this model (additional wearables, slots with no stock model). */
          mergeModels: string[]
          /** Selected material set (model_skin) applied to the model and merged donors. */
          skin: number
          /** Bodygroup visibility rules (bodygroup_visibility) applied to the model. */
          bodygroups: Map<string, number>
          /** Draw nothing at this stock slot path (item already merged into the hero body). */
          hideModel: boolean
          /** Remove cloth simulation from the written model (bones then stay on their parents). */
          stripCloth: boolean
          /** Number the model's sequences as the stock model at this path (Io's arcana body). */
          renumberSequences: boolean
          /** Bake the first idle frame into the rest pose of the item's bones absent from the hero body. */
          bakeIdlePose: boolean
          /** Stock path of the hero body the model is combined with in the game. */
          bakeHostTarget: string | null
          /** Refit model whose idle pose is copied onto this legacy wearable's bones. */
          poseFrom: string | null
          /** Wearable models whose extra-bone animation tracks are copied into this hero body. */
          overlayAnimations: string[]
          /** Snapshot copy: donor model and host body model for bone-name remapping. */
          snapshotPoseFrom: string | null
          snapshotHostModel: string | null
        }
        const planned = new Map<string, PlannedEntry>()
        const ensurePlanned = (target: string, source: string, kind: PlannedEntry['kind']): PlannedEntry => {
          const existing = planned.get(target)
          if (existing) return existing
          const made: PlannedEntry = { source, kind, inject: [], children: [], strip: [], attachCopies: [], needsSurface: false, mergeModels: [], skin: 0, bodygroups: new Map(), hideModel: false, stripCloth: false, renumberSequences: false, bakeIdlePose: false, bakeHostTarget: null, poseFrom: null, overlayAnimations: [], snapshotPoseFrom: null, snapshotHostModel: null }
          planned.set(target, made)
          return made
        }
        const addAttachCopy = (entry: PlannedEntry, from: string, names: string[]): void => {
          const fresh = names.map((n) => n.toLowerCase()).filter(Boolean)
          if (!fresh.length) return
          let row = entry.attachCopies.find((c) => c.from === from)
          if (!row) {
            row = { from, names: [] }
            entry.attachCopies.push(row)
          }
          for (const name of fresh) if (!row.names.includes(name)) row.names.push(name)
        }
        const planConfigById = new Map(plan.plans.map((p) => [p.config.id, p.config]))
        // Pass 1: files whose models are replaced or created (strip activities etc.). Doing this
        // before particle placement lets a hero body source (an arcana base) be known already.
        for (const file of plan.files) {
          const entry = ensurePlanned(file.target, file.source, file.kind)
          if (file.stripActivities?.length) {
            entry.strip = [...new Set([...entry.strip, ...file.stripActivities])]
          }
          if (file.mergeModels?.length) {
            entry.mergeModels = [...new Set([...entry.mergeModels, ...file.mergeModels])]
          }
          if (file.overlayAnimations?.length) {
            entry.overlayAnimations = [...new Set([...entry.overlayAnimations, ...file.overlayAnimations])]
          }
          if (file.snapshotPoseFrom && !entry.snapshotPoseFrom) entry.snapshotPoseFrom = file.snapshotPoseFrom
          if (file.snapshotHostModel && !entry.snapshotHostModel) entry.snapshotHostModel = file.snapshotHostModel
          if (file.particleChildren?.length) entry.children.push(...file.particleChildren)
          if (file.skin && file.skin > 0 && entry.skin === 0) entry.skin = file.skin
          for (const rule of file.bodygroups || []) {
            const group = rule.group.toLowerCase()
            if (!entry.bodygroups.has(group)) entry.bodygroups.set(group, rule.value)
          }
          if (file.hideModel) entry.hideModel = true
          if (file.poseFrom && !entry.poseFrom) entry.poseFrom = file.poseFrom
          if (file.stripCloth) entry.stripCloth = true
          if (file.renumberSequences) entry.renumberSequences = true
          if (file.bakeIdlePose) {
            entry.bakeIdlePose = true
            const cfg = planConfigById.get(file.configId)
            const hero = cfg?.category === 'heroes' ? data.heroes[cfg.targetId] : null
            if (hero) entry.bakeHostTarget = compiledPathFor(hero.model)
          }
        }
        const factsCache = new Map<string, ParticleFacts>()
        const snapshotBonesCache = new Map<string, string[]>()
        const modelBytesCache = new Map<string, Buffer | null>()
        const attachmentCache = new Map<string, Map<string, string[]>>()
        const boneCache = new Map<string, Set<string>>()
        const snapshotPointsCache = new Map<string, SnapshotSkinPoint[]>()
        const bindPositionsCache = new Map<string, Map<string, number[]>>()
        const snapshotPointsOf = (p: string): SnapshotSkinPoint[] => {
          if (!snapshotPointsCache.has(p)) {
            const bytes = archive.has(p) ? archive.read(p) : null
            snapshotPointsCache.set(p, bytes ? snapshotSkinPoints(bytes) : [])
          }
          return snapshotPointsCache.get(p) ?? []
        }
        const bindPositionsOf = (p: string): Map<string, number[]> => {
          if (!bindPositionsCache.has(p)) bindPositionsCache.set(p, modelBindBonePositions(modelBytes(p)))
          return bindPositionsCache.get(p) ?? new Map()
        }
        const modelBytes = (p: string): Buffer | null => {
          if (!modelBytesCache.has(p)) modelBytesCache.set(p, archive.has(p) ? archive.read(p) : null)
          return modelBytesCache.get(p) ?? null
        }
        const attachmentsOf = (p: string): Map<string, string[]> => {
          if (!attachmentCache.has(p)) attachmentCache.set(p, modelAttachmentBones(modelBytes(p)))
          return attachmentCache.get(p)!
        }
        const bonesOf = (p: string): Set<string> => {
          if (!boneCache.has(p)) boneCache.set(p, modelBoneNames(modelBytes(p)))
          return boneCache.get(p)!
        }
        // Attachment `name` can be given to a host when the host already has it, or when the other
        // model has it and the bones its influence names use exist on the host skeleton.
        const copyable = (name: string, hostAtt: Map<string, string[]>, hostBones: Set<string>, otherAtt: Map<string, string[]>): boolean => {
          if (hostAtt.has(name)) return true
          const bones = otherAtt.get(name)
          return Boolean(bones && bones.every((b) => hostBones.has(b)))
        }
        /**
         * Pick where a particle_create system runs.
         * - Snapshot systems live on the model whose skeleton holds their snapshot bones: hero body
         *   for hero-bound snapshots (most immortal ambients), the item model for item-bound ones.
         * - Everything else stays on the wearable model itself, where its preview configuration and
         *   attachments were authored (e.g. Magus Accord's attach_hand_l / attach_hand_r).
         */
        // Snapshots whose points were authored in the item's bind pose while the effect is played
        // on the hero body (in a match the item model is sewn into the body): moved into the hero
        // bind pose when the final models are written.
        const snapshotMoves = new Map<string, { itemModel: string; hostTarget: string; move: BindMove }>()
        const chooseHost = (facts: ParticleFacts, itemSource: string, heroSource: string, heroTarget?: string): 'item' | 'hero' => {
          if (!facts.snapshot) return 'item'
          // C_OP_SnapshotSkinToBones без привязки к костям — эффект на самой вещи (самоцветы
          // вроде Frostbloom, ambient-эффекты предметов), а не на теле героя.
          if (facts.snapshotBones.size === 0 && facts.attachments.size === 0 && !facts.selfWithWearables) return 'item'
          // Точки .vsnap лежат в bind-пространстве модели, с которой снят снимок, а игра скинит их
          // костями модели-хоста. Если bind-позы предмета и тела героя различаются (современные
          // предметы с повёрнутым корнем), снимок переносится в bind-позу тела героя.
          if (itemSource !== heroSource && facts.snapshots.size > 0) {
            const points = [...facts.snapshots].flatMap((snap) => snapshotPointsOf(snap))
            if (points.length > 0) {
              const itemPlaces = bindPositionsOf(itemSource)
              const heroPlaces = bindPositionsOf(heroSource)
              const fitItem = snapshotBindFit(points, itemPlaces)
              const fitHero = snapshotBindFit(points, heroPlaces)
              if (fitItem !== null && fitHero === null) return 'item'
              if (fitHero !== null && fitItem === null) return 'hero'
              if (fitItem !== null && fitHero !== null) {
                const margin = Math.max(12, 0.25 * Math.max(fitItem, fitHero))
                if (fitItem + margin < fitHero) {
                  // Снимок снят с самого предмета (его точки ближе к bind-позе предмета). В матче
                  // модель предмета вшивается в тело героя и скелет предмета не сохраняется, поэтому
                  // эффект вешается на тело героя, а снимок переносится в bind-позу тела.
                  const move = bindMoveBetween(itemPlaces, heroPlaces)
                  const shared = points.every((p) => p.bones.length === 0 || p.bones.every((b) => itemPlaces.has(b.name) && heroPlaces.has(b.name)))
                  if (move && shared) {
                    for (const snap of facts.snapshots) {
                      if (!snapshotMoves.has(snap) && snapshotPointsOf(snap).length > 0) {
                        snapshotMoves.set(snap, { itemModel: itemSource, hostTarget: heroTarget ?? heroSource, move })
                      }
                    }
                    return 'hero'
                  }
                } else if (fitHero + margin < fitItem) {
                  return 'hero'
                }
              }
            }
          }
          const itemBones = bonesOf(itemSource)
          const heroBones = bonesOf(heroSource)
          let itemCover = 0
          let heroCover = 0
          for (const bone of facts.snapshotBones) {
            if (itemBones.has(bone)) itemCover++
            if (heroBones.has(bone)) heroCover++
          }
          if (heroCover !== itemCover) return heroCover > itemCover ? 'hero' : 'item'
          // Equal coverage: prefer the host that can supply all its attachment points.
          const itemAtt = attachmentsOf(itemSource)
          const heroAtt = attachmentsOf(heroSource)
          let itemBad = 0
          let heroBad = 0
          for (const name of facts.attachments) {
            if (!copyable(name, itemAtt, itemBones, heroAtt)) itemBad++
            if (!copyable(name, heroAtt, heroBones, itemAtt)) heroBad++
          }
          return heroBad <= itemBad ? 'hero' : 'item'
        }
        // Pass 2: particle_create systems of each replaced item model.
        for (const file of plan.files) {
          const particles = file.injectParticles || []
          if (!particles.length) continue
          const cfg = planConfigById.get(file.configId)
          const ownerHero = cfg?.category === 'heroes' ? data.heroes[cfg.targetId] : null
          const heroTarget = ownerHero ? compiledPathFor(ownerHero.model) : null
          const heroSource = heroTarget ? planned.get(heroTarget)?.source || heroTarget : null
          const itemEntry = ensurePlanned(file.target, file.source, file.kind)
          const itemSource = itemEntry.source
          // A donor path may itself be replaced in this pack (e.g. Planetfall refits Earthshaker's
          // Cosmic head): merge/read the replacement model that will actually be installed.
          const mergeSources = (file.mergeModels || []).map((m) => planned.get(m)?.source ?? m)
          for (const particle of particles) {
            const facts = particleFacts(archive, particle, factsCache, snapshotBonesCache)
            if (mergeSources.length > 0 && file.target === heroTarget) {
              // The item model is merged into this hero body: the particle runs on the merged model,
              // with any attachment points it needs copied from the merged item model.
              if (!itemEntry.inject.includes(particle)) itemEntry.inject.push(particle)
              if (facts.surface) itemEntry.needsSurface = true
              const targetAtt = attachmentsOf(itemSource)
              for (const sourceModel of mergeSources) {
                const sourceAtt = attachmentsOf(sourceModel)
                const names = [...facts.attachments].filter((name) => !targetAtt.has(name) && sourceAtt.has(name))
                if (names.length) addAttachCopy(itemEntry, sourceModel, names)
              }
              continue
            }
            const host = heroTarget && heroSource && archive.has(heroTarget) ? chooseHost(facts, itemSource, heroSource, heroTarget) : 'item'
            if (host === 'hero' && heroTarget && heroSource) {
              const heroEntry = ensurePlanned(heroTarget, heroTarget, 'model')
              if (!heroEntry.inject.includes(particle)) heroEntry.inject.push(particle)
              if (facts.surface) heroEntry.needsSurface = true
              const heroAtt = attachmentsOf(heroSource)
              const itemAtt = attachmentsOf(itemSource)
              const heroBones = bonesOf(heroSource)
              const names = [...facts.attachments].filter((name) => !heroAtt.has(name) && copyable(name, heroAtt, heroBones, itemAtt))
              if (names.length) addAttachCopy(heroEntry, itemSource, names)
            } else {
              if (!itemEntry.inject.includes(particle)) itemEntry.inject.push(particle)
              if (facts.surface) itemEntry.needsSurface = true
              if (heroSource && heroTarget) {
                const itemAtt = attachmentsOf(itemSource)
                const heroAtt = attachmentsOf(heroSource)
                const itemBones = bonesOf(itemSource)
                const names = [...facts.attachments].filter((name) => !itemAtt.has(name) && copyable(name, itemAtt, itemBones, heroAtt))
                if (names.length) addAttachCopy(itemEntry, heroSource, names)
                // Keep the hero body's attachment list able to resolve self_with_wearables drivers
                // even when the particle itself runs on the wearable model.
                const heroBones = bonesOf(heroSource)
                const onHero = [...facts.attachments].filter((name) => !heroAtt.has(name) && copyable(name, heroAtt, heroBones, itemAtt))
                if (onHero.length && archive.has(heroTarget)) {
                  addAttachCopy(ensurePlanned(heroTarget, heroTarget, 'model'), itemSource, onHero)
                }
              }
            }
          }
        }
        if (plan.emblemParticles.length > 0) {
          // Эмблема рисуется на кольце выбора героя: подменяем стоковую частицу кольца её копией
          // с дочерним эффектом эмблемы (как это делают рабочие моды эмблем) — без копирования
          // моделей всех героев.
          const ringPath = 'particles/ui_mouseactions/selected_ring.vpcf_c'
          if (!archive.has(ringPath)) throw new Error(`В игре не найдена частица кольца выбора ${ringPath}`)
          const ringEntry = ensurePlanned(ringPath, ringPath, 'particle')
          ringEntry.children.push(...plan.emblemParticles)
        }
        // Эффект атаки эмблемы (attack_modifier_fall20 и цветные варианты): игра не создаёт
        // attack_modifier_empty для обычной атаки без надетого предмета, поэтому эффект вешается
        // дочерней частицей прямо к корневой частице атаки каждого дальнобойного героя
        // (ProjectileModel из скрипта героя). Корневая частица атаки остаётся нетронутой — так
        // сохраняется и обычная/арканная/Desolation-атака героя.
        if (plan.emblemAttackParticles.length > 0) {
          for (const hero of Object.values(data.heroes)) {
            const script = archive.readText(`scripts/npc/heroes/${hero.key}.txt`, 'latin1')
            if (!script) continue
            const match = /"ProjectileModel"\s+"([^"]+)"/i.exec(script)
            if (!match) continue
            const target = `${match[1].trim().replace(/_c$/i, '')}_c`.toLowerCase()
            if (!archive.has(target)) continue
            const attackEntry = ensurePlanned(target, target, 'particle')
            attackEntry.children.push(...plan.emblemAttackParticles)
          }
        }
        /**
         * Cape of the Rising Gale (Windranger arcana): the real cape moves because of its cloth
         * simulation (PHYS), and the static bake strips PHYS and freezes it in game. Keep this one
         * cape raw on the stock back path when the arcana body it is combined with already carries
         * its cloth control bones. Other wearables (hair, shoulders) stay static-baked: raw copies
         * of them in the combined model stretched and broke rendering.
         */
        const rawClothSources = new Set<string>()
        const clothCapeTargets = new Set<string>()
        for (const [target, entry] of planned) {
          if (entry.kind !== 'model' || entry.source !== ARCANA_CAPE_MODEL || target !== ARCANA_CAPE_TARGET) continue
          if (entry.stripCloth || !entry.bakeIdlePose || !entry.bakeHostTarget) continue
          const cape = archive.read(entry.source)
          if (!cape || !hasCloth(cape)) continue
          const hostSource = planned.get(entry.bakeHostTarget)?.source ?? entry.bakeHostTarget
          const host = modelBytes(hostSource)
          if (!host) continue
          const hostBones = modelBoneNames(host)
          const controls = clothControlBones(cape)
          if (controls.length === 0) continue
          const native = controls.filter((bone) => hostBones.has(bone)).length
          // Почти все кости ткани плаща должны быть родными костями тела арканы.
          if (native / controls.length >= 0.8) {
            rawClothSources.add(entry.source)
            clothCapeTargets.add(target)
          }
        }
        // Стоковые модели тел героев: если модель-замена (например, аркана Io «Benevolent
        // Companion») идёт без хитбоксов, копируем их из стоковой модели — иначе героя нельзя
        // выбрать мышью и атаковать в матче.
        const heroBodyPaths = new Set<string>()
        for (const hero of Object.values(data.heroes)) {
          const bodyPath = compiledPathFor(hero.model)
          if (bodyPath && archive.has(bodyPath)) heroBodyPaths.add(bodyPath)
        }
        const entries: VpkWriteEntry[] = []
        const frozenEntries = new Map<string, VpkWriteEntry>()
        const patchedSnapshots = new Map<string, Buffer>()
        const replacedParticles = new Set(
          [...planned.entries()].filter(([, e]) => e.kind === 'particle').map(([t]) => t.replace(/_c$/i, '').toLowerCase())
        )
        let pudgeHookOnly: Buffer | null = null
        for (const [target, entry] of planned) {
          let bytes = archive.read(entry.source)
          if (!bytes) throw new Error(`Не удалось прочитать ресурс ${entry.source}`)
          if (entry.kind === 'snapshot' && entry.snapshotPoseFrom && entry.snapshotHostModel) {
            // Snapshot points are authored in the original item's rest pose. Put their bone names
            // on the hero body's base bones (the same ancestors the static-baked item mesh uses)
            // so they keep following the body while moving instead of depending on overlay bones.
            try {
              const sourceModel = archive.read(entry.snapshotPoseFrom)
              const hostModel = archive.read(entry.snapshotHostModel)
              if (sourceModel && hostModel) {
                const available = modelBoneNameMap(hostModel)
                if (available.size > 0) {
                  const remapped = remapSnapshotBones(bytes, sourceModel, available)
                  if (remapped) bytes = remapped
                }
              }
            } catch { /* keep the snapshot unchanged */ }
          }
          if (entry.kind === 'model' && entry.bakeIdlePose && entry.bakeHostTarget && entry.source !== target) {
            // Item models under a stock wearable path are combined with the hero body: bake the
            // item's idle pose into the vertices and bind it to the hero's own bones as a static
            // mesh, exactly like the stock static wearables the combiner expects.
            // The arcana cape keeps its cloth simulation (rawClothSources) instead.
            if (entry.bakeHostTarget !== target && !rawClothSources.has(entry.source)) {
              const heroSource = planned.get(entry.bakeHostTarget)?.source ?? entry.bakeHostTarget
              const hostModel = modelBytes(heroSource)
              try {
                let converted = bytes
                if (target.startsWith('models/heroes/')
                  && resourceBlocks(bytes).some((b) => b.name === 'MVTX')
                  && resourceBlocks(bytes).some((b) => b.name === 'MIDX')) {
                  // Modern-layout refit (QoP's 2022 frock on arcana): first rebuild its buffers
                  // as legacy MDAT/MBUF keeping its baked skeleton, then static-bake the refit
                  // geometry onto the hero bones like any other stock wearable.
                  const legacy = modernStaticWearableForHost(bytes, hostModel, { keepAgrp: true, preserveRestPose: true })
                  if (legacy !== bytes) {
                    // Часть современных моделей (плащ Lion «Tyrian Mulctant Pall») идёт без AGRP:
                    // строим AGRP из DATA-скелета, чтобы запечь её на кости тела героя.
                    const staged = withAgrpFromDataSkeleton(legacy)
                    const baked = staticWearableForHost(staged, hostModel, { preserveRestPose: true, allowMultipleMeshes: true })
                    if (baked !== legacy && !resourceBlocks(baked).some((b) => b.name === 'AGRP')) converted = baked
                  }
                } else {
                  converted = staticWearableForHost(bytes, hostModel, { allowMultipleMeshes: true })
                }
                bytes = converted
              } catch { /* keep the model as it is */ }
            }
          }
          if (entry.kind === 'model' && entry.skin > 0) {
            try {
              bytes = withSkin(bytes, entry.skin) ?? bytes
            } catch { /* модель без читаемых наборов материалов остаётся как есть */ }
          }
          if (entry.kind === 'model' && entry.overlayAnimations.length > 0) {
            // Older animated-wearable layouts that cannot be baked static yet keep the previous
            // path: copy their extra bones/tracks into the hero body.
            const donors: Buffer[] = []
            for (const source of entry.overlayAnimations) {
              // Сырой плащ приносит свои кости сам (как в оригинальной игре); не дублируем их
              // в скелете тела через overlay.
              if (rawClothSources.has(source)) continue
              try {
                const model = archive.read(source)
                if (model) donors.push(model)
              } catch { /* missing optional donor: the rest of the body still builds */ }
            }
            if (donors.length > 0) {
              try { bytes = withWearableSkeletons(bytes, donors) } catch { /* keep the body as it is */ }
            }
          }
          if (entry.kind === 'model' && entry.mergeModels.length > 0) {
            if (target.toLowerCase() === `${PUDGE_HOOK_WEAPON_MODEL}_c`.toLowerCase()) {
              pudgeHookOnly = Buffer.from(bytes)
            }
            const donors = [...new Set(entry.mergeModels.map((m) => planned.get(m)?.source ?? m))]
            for (const mergeSource of donors) {
              let donor = archive.read(mergeSource)
              if (!donor) throw new Error(`Не удалось прочитать модель для объединения ${mergeSource}`)
              if (entry.kind === 'model') {
                // A merged donor (second wearable, or a slot with no stock path) must become a
                // static wearable on the same host too. Otherwise its bones/clips come back into
                // an already baked item (e.g. Pudge's Golden Ripper bracer reintroduced hh_base
                // and the prongs followed the arcana back-hook instead of the arm).
                let staticDonor = false
                if (entry.bakeIdlePose && entry.bakeHostTarget) {
                  const hostSource = planned.get(entry.bakeHostTarget)?.source ?? entry.bakeHostTarget
                  const mergeHost = modelBytes(hostSource)
                  if (mergeHost) {
                    try {
                      const converted = staticWearableForHost(donor, mergeHost)
                      if (converted !== donor && !resourceBlocks(converted).some((b) => b.name === 'AGRP')) {
                        donor = converted
                        staticDonor = true
                      }
                    } catch { /* fall back to idle-pose baking below */ }
                  }
                }
                if (!staticDonor) {
                  try { donor = bakeIdlePose(donor, modelBoneNames(bytes)) } catch { /* as it is */ }
                }
              }
              if (entry.skin > 0) {
                try { donor = withSkin(donor, entry.skin) ?? donor } catch { /* без набора материалов — как есть */ }
              }
              const merged = mergedModel(bytes, donor)
              if (!merged) throw new Error(`Не удалось объединить модель ${mergeSource} с ${target}`)
              bytes = merged
            }
          }
          if (entry.kind === 'model' && entry.bodygroups.size > 0) {
            try {
              bytes = withBodygroups(bytes, entry.bodygroups) ?? bytes
            } catch { /* модель без групп частей остаётся как есть */ }
          }
          // A replacement particle can reach the stock path it replaced through a chain of stock
          // child particles (Pudge arcana Dismember -> parent_a -> stock placeholder). Redirect
          // every edge back to the target to a frozen stock copy so the recursion does not eat
          // the effect before its chains/models can spawn.
          if (entry.kind === 'particle') {
            bytes = breakParticleCycles(target, bytes, archive, frozenEntries, replacedParticles)
          }
          if (entry.kind === 'model' && entry.stripCloth) {
            try { bytes = withoutCloth(bytes) } catch { /* модель без читаемого PHYS остаётся как есть */ }
          }
          const strip = [...new Set(entry.strip)]
          let displaced: string[] | undefined
          if (entry.kind === 'model' && entry.renumberSequences) {
            const plain = archive.read(target)
            if (plain) {
              const renumbered = numberedAs(bytes, plain, strip)
              if (renumbered) {
                bytes = renumbered
                displaced = displacedSequenceNames(bytes, plain, strip)
              }
            }
          }
          if (entry.hideModel && entry.kind === 'model') {
            // Put the game's own empty model at the stock slot path: zeroing mesh masks is not
            // enough in a real match (the slot's stock cape still appeared, stretched, next to
            // the merged one). The invisiblebox model has no visible mesh/material at all.
            const empty = archive.read('models/development/invisiblebox.vmdl_c')
            bytes = empty ?? withoutMeshes(bytes) ?? bytes
          }
          if (strip.length > 0) {
            try {
              bytes = asModel(bytes, strip, displaced)
            } catch { /* модель без читаемых ANIM/ASEQ остаётся как есть */ }
          }
          // Desolation (Arms of Desolation, SF): stock plain sequence names that the server can
          // pick by number must play the desolation variant (run with claws scraping the ground,
          // loadout), not the plain arcana motion left without ACT_DOTA_RUN by asModel.
          if (entry.kind === 'model' && strip.includes('desolation')) {
            bytes = withMotionOf(bytes, [
              ['run_anim', 'run_desolation'],
              ['run_haste_anim', 'run_haste_desolation_anim'],
              ['run_injured_anim', 'run_injured_desolation'],
              ['loadout', 'loadout_desolation'],
              ['loadout_spawn_anim', 'loadout_spawn_desolation'],
              ['loadout_spawn_anim', 'loadout_spawn_arcana_desolation'],
              ['loadout_spawn_arcana_anim', 'loadout_spawn_arcana_desolation']
            ])
          }
          const particles = [...new Set(entry.inject)]
          if (particles.length > 0) {
            // Хитбоксы mm_surface (и флаг 0x100 костям) нужны только эффектам с
            // C_INIT_CreateOnModel. Раньше набор добавлялся всем вещам с particle_create:
            // у Heaven-Piercing Pauldrons это помечало кости воротника/плаща и при беге
            // ткань растягивалась. Обычным ambient-частицам хитбоксы не нужны.
            let baseBytes = bytes
            if (entry.needsSurface) {
              try {
                const boxed = withSurfaceHitboxes(bytes)
                if (boxed) baseBytes = boxed
              } catch { /* модель без читаемых вершин оставляем как есть */ }
            }
            bytes = baseBytes
          }
          if (entry.attachCopies.length > 0) {
            bytes = withAttachments(bytes, entry.attachCopies.map((c) => ({ model: modelBytes(c.from), names: c.names })))
          }
          if (particles.length > 0) {
            const modified = withParticles(bytes, particles)
            if (!modified) throw new Error(`Не удалось прикрепить эффекты к модели ${target}`)
            bytes = modified
          }
          const children = [...new Set(entry.children)]
          if (children.length > 0) {
            const modified = addParticleChildren(bytes, children)
            if (!modified) throw new Error(`Не удалось прикрепить эффект эмблемы к частице ${target}`)
            bytes = modified
          }
          if (entry.kind === 'model' && particles.length > 0) {
            // Snapshots skinned to stripped wearable bones (Sniper's gear strip names
            // rocket_mid_JNT) would otherwise lose their skeleton anchor and scatter in motion.
            try {
              const available = modelBoneNameMap(bytes)
              if (available.size > 0) {
                const sourceModel = archive.read(entry.source)
                for (const particle of particles) {
                  const facts = particleFacts(archive, particle, factsCache, snapshotBonesCache)
                  for (const snapshotPath of facts.snapshots) {
                    if (patchedSnapshots.has(snapshotPath)) continue
                    const snapshot = archive.read(snapshotPath)
                    if (!snapshot) continue
                    const remapped = remapSnapshotBones(snapshot, sourceModel, available)
                    if (remapped) patchedSnapshots.set(snapshotPath, remapped)
                  }
                }
              }
            } catch { /* snapshot that cannot be rewritten stays as it is */ }
          }
          if (entry.kind === 'model' && heroBodyPaths.has(target)) {
            try {
              const stockModel = archive.read(target)
              if (stockModel) bytes = withStockHitboxes(bytes, stockModel)
            } catch { /* хитбоксы замены остаются как есть */ }
          }
          entries.push({ path: target, data: bytes })
        }
        // Snapshots authored on an item whose effect now runs on the hero body: move their points
        // into the hero's bind pose and rebase any item-only bones onto the hero skeleton, so the
        // combined model skins them where the item was drawn instead of offset from the body.
        const movedSnapshotEntries = new Map<string, Buffer>()
        for (const [snapshotPath, pending] of snapshotMoves) {
          try {
            const original = archive.read(snapshotPath)
            if (!original) continue
            const moved = movedSnapshot(original, pending.move)
            if (!moved) continue
            let out = moved
            const hostEntry = entries.find((e) => e.path.toLowerCase() === pending.hostTarget.toLowerCase())
            if (hostEntry) {
              try {
                const available = modelBoneNameMap(hostEntry.data)
                if (available.size > 0) {
                  const remapped = remapSnapshotBones(moved, archive.read(pending.itemModel), available)
                  if (remapped) out = remapped
                }
              } catch { /* keep the moved bones when they cannot be rebound */ }
            }
            movedSnapshotEntries.set(snapshotPath, out)
          } catch { /* a snapshot that cannot be rewritten stays as it was */ }
        }
        const frozenPaths = new Set([...frozenEntries.values()].map((e) => e.path.toLowerCase()))
        const finalEntries = entries.filter((e) => !frozenPaths.has(e.path.toLowerCase()))
        for (const frozen of frozenEntries.values()) finalEntries.push(frozen)
        entries.length = 0
        entries.push(...finalEntries)
        for (const [snapshotPath, data] of patchedSnapshots) {
          if (!entries.some((e) => e.path.toLowerCase() === snapshotPath.toLowerCase())) {
            entries.push({ path: snapshotPath, data })
          }
        }
        for (const [snapshotPath, data] of movedSnapshotEntries) {
          const existing = entries.find((e) => e.path.toLowerCase() === snapshotPath.toLowerCase())
          if (existing) existing.data = data
          else entries.push({ path: snapshotPath, data })
        }
        if (pudgeHookOnly) {
          // The hero's weapon slot file carries hook + bracer for the combined body model. Every
          // Pudge hook projectile particle renders the weapon slot in flight, so point those
          // particles at a hook-only copy; otherwise the bracer (the arm base/reel) flies with it.
          const extraParticles = new Map<string, VpkWriteEntry>()
          for (const e of entries) {
            if (/\.vpcf_c$/i.test(e.path)) extraParticles.set(e.path.toLowerCase(), e)
          }
          for (const item of archive.list()) {
            if (!/\.vpcf_c$/i.test(item.path) || !/pudge/i.test(item.path)) continue
            const key = item.path.toLowerCase()
            if (!extraParticles.has(key)) extraParticles.set(key, { path: item.path, data: Buffer.alloc(0) })
          }
          let addedHook = false
          for (const [key, e] of extraParticles) {
            let data = e.data.length > 0 ? e.data : archive.read(e.path)
            if (!data) continue
            const patched = retargetHookProjectileParticle(data, PUDGE_HOOK_WEAPON_MODEL, PUDGE_HOOK_PROJECTILE_MODEL)
            if (!patched) continue
            if (e.data.length > 0) e.data = patched
            else entries.push({ path: e.path, data: patched })
            addedHook = true
          }
          if (addedHook) entries.push({ path: `${PUDGE_HOOK_PROJECTILE_MODEL}_c`, data: pudgeHookOnly })
        }
        if (replacedParticles.has('particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf')) {
          for (const ambientPath of [
            'particles/econ/items/pudge/pudge_arcana/shared/pudge_arcana_dismember_chain_ambient.vpcf_c',
            'particles/econ/items/pudge/pudge_arcana/shared/pudge_arcana_dismember_hook_ambient.vpcf_c'
          ]) {
            const source = archive.read(ambientPath)
            const tinted = source ? tintArcanaDismemberAmbient(source) : null
            if (tinted) entries.push({ path: ambientPath, data: tinted })
          }
        }
        if (plan.soundSwaps.length > 0 || plan.voiceCues.length > 0) {
          const existingPaths = new Set(entries.map((e) => e.path))
          for (const soundEntry of buildSoundEntries(archive, plan.soundSwaps, plan.voiceCues)) {
            if (!existingPaths.has(soundEntry.path)) entries.push({ path: soundEntry.path, data: soundEntry.data })
          }
        }
        vpkEntryPaths = entries.map((e) => e.path)
        vpkBuffer = buildVpk(entries)
        const verified = verifyVpkBuffer(vpkBuffer)
        if (!verified.ok) throw new Error(verified.error || 'Проверка собранного VPK не пройдена')
      }
      if (mapSourcePath && needsMapVpk) {
        mapBuild = buildTerrainVpk(mapSourcePath, terrainWord, weatherParticle, defaultMapPath)
        const mapOwner = terrainPlan || plan.plans.find((p) => p.weatherParticle && (p.status === 'ready' || p.status === 'partial'))
        if (mapOwner) appliedByConfig.set(mapOwner.config.id, (appliedByConfig.get(mapOwner.config.id) ?? 0) + mapBuild.entryCount)
      }
      const parts: string[] = []
      if (vpkBuffer) parts.push(`VPK v2 · файлов: ${vpkEntryPaths.length} · ${(vpkBuffer.length / 1024).toFixed(0)} КБ`)
      const mapLabel = terrainWord && weatherParticle ? 'ландшафт + погода' : terrainWord ? 'ландшафт' : weatherParticle ? 'погода' : 'карта'
      if (mapBuild) parts.push(`${mapLabel} maps/dota.vpk · ${mapBuild.entryCount} файлов · ${(mapBuild.buffer.length / 1024 / 1024).toFixed(1)} МБ`)
      step('vpk', 'Подготовка VPK-пакетов', 'ok', `${parts.join(' · ')} · CRC подтверждены`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      step('vpk', 'Подготовка VPK-пакетов', 'error', message)
      return this.fail('install', checks, `Ошибка подготовки VPK: ${message}`, plan, plan.warnings)
    }

    const outcomes = PackInstaller.outcomeFromPlan(plan, appliedByConfig)
    step('backup', 'Резервное копирование', 'pending', 'Сохраняем журнал и резервные копии…')
    let backup: { backupId: string; backupDir: string; manifest: BackupManifest }
    try {
      const targets: BackupTarget[] = []
      if (vpkBuffer && mainFinalPath) {
        const existed = fs.existsSync(mainFinalPath)
        const wasOurs = Boolean(previous && samePath(previous.pakPath, mainFinalPath))
        targets.push({ path: mainFinalPath, role: 'main', pakName, sizeBytes: vpkBuffer.length, entryCount: vpkEntryPaths.length, overwroteForeign: existed && !wasOurs })
      }
      if (mapBuild && mapFinalPath) {
        const existed = fs.existsSync(mapFinalPath)
        const wasOurs = Boolean(previous?.extraFiles?.some((e) => samePath(e.path, mapFinalPath)))
        targets.push({ path: mapFinalPath, role: 'terrain-map', sizeBytes: mapBuild.buffer.length, entryCount: mapBuild.entryCount, overwroteForeign: existed && !wasOurs })
      }
      // Файлы прошлой установки, которых больше нет в новом составе пака (например, убрали ландшафт
      // или все hero-конфигурации): сохраняем в резервную копию и удаляем только после успешной записи.
      const newPaths = new Set([mainFinalPath, mapFinalPath].filter((p): p is string => Boolean(p)).map((p) => path.resolve(p).toLowerCase()))
      const oldOwned = previous ? [previous.pakPath, ...(previous.extraFiles || []).map((e) => e.path)] : []
      for (const oldPath of [...new Set(oldOwned.map((p) => path.resolve(p).toLowerCase()))]) {
        if (newPaths.has(oldPath) || !fs.existsSync(oldPath)) continue
        const original = oldOwned.find((p) => path.resolve(p).toLowerCase() === oldPath)!
        if (!this.safeStoredPath(original)) continue
        targets.push({ path: original, role: 'obsolete', sizeBytes: 0, entryCount: 0, overwroteForeign: false })
      }
      if (needsBootPin) targets.push({ path: bootPath, role: 'boot-config', sizeBytes: 0, entryCount: 0, overwroteForeign: false })
      if (needsAutoexec) targets.push({ path: autoexecPath, role: 'autoexec', sizeBytes: 0, entryCount: 0, overwroteForeign: false })
      const previousManifest = previous ? this.backupManifest(previous.backupId) : null
      const carryBoot = previousManifest?.bootConfig ?? null
      const carryAutoexec = previousManifest?.autoexec ?? null
      backup = this.createBackup(
        targets,
        modFolder,
        info.version || 'unknown',
        [...vpkEntryPaths, ...(mapBuild ? mapBuild.entries : [])],
        outcomes,
        canPinLanguage ? modSuffix : '',
        carryBoot,
        carryAutoexec
      )
      // Если строку кольца не меняли в этой установке, но она осталась от прошлой — сохраняем
      // сведения, чтобы «Восстановить оригиналы» всё равно убрал её.
      if (!backup.manifest.autoexec && previousManifest?.autoexec?.changed) {
        backup.manifest.autoexec = { ...previousManifest.autoexec, changed: true }
        fs.writeFileSync(path.join(backup.backupDir, 'manifest.json'), JSON.stringify(backup.manifest, null, 2), 'utf8')
      }
      const copied = targets.filter((t) => fs.existsSync(t.path)).length
      step('backup', 'Резервное копирование', 'ok', `Резервная копия ${backup.backupId}${copied > 0 ? ` · сохранено файлов: ${copied}` : ' · создаётся журнал отката'}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      step('backup', 'Резервное копирование', 'error', message)
      return this.fail('install', checks, `Не удалось создать резервную копию: ${message}. Файлы игры не изменялись.`, plan, plan.warnings)
    }

    step('apply', 'Применение изменений', 'pending', `Запись ${hasMain ? pakName : 'maps/dota.vpk'}…`)
    const journalFile = path.join(this.journalRoot, `${backup.backupId}.json`)
    const journalPaths: JournalPath[] = [
      ...(backup.manifest.main ? [{ path: backup.manifest.main.pakPath, backupFile: backup.manifest.main.backupFile, existedBefore: backup.manifest.main.existedBefore }] : []),
      ...backup.manifest.extras.map((e) => ({ path: e.path, backupFile: e.backupFile, existedBefore: e.existedBefore })),
      // Возвращаем boot.vcfg при откате только если меняли его в этой операции.
      ...(needsBootPin && backup.manifest.bootConfig
        ? [{ path: backup.manifest.bootConfig.path, backupFile: backup.manifest.bootConfig.backupFile, existedBefore: backup.manifest.bootConfig.backupFile !== null }]
        : []),
      ...(needsAutoexec && backup.manifest.autoexec
        ? [{ path: backup.manifest.autoexec.path, backupFile: backup.manifest.autoexec.backupFile, existedBefore: backup.manifest.autoexec.existedBefore }]
        : [])
    ]
    const journal: Journal = { backupId: backup.backupId, state: 'pending', paths: journalPaths, createdAt: Date.now() }
    const rollback = (): void => {
      for (const jp of journalPaths) {
        try {
          if (jp.existedBefore && jp.backupFile && fs.existsSync(jp.backupFile)) {
            fs.mkdirSync(path.dirname(jp.path), { recursive: true })
            fs.copyFileSync(jp.backupFile, jp.path)
          } else if (fs.existsSync(jp.path)) {
            fs.unlinkSync(jp.path)
          }
        } catch { /* файл мог быть занят — журнал останется для отката при следующем старте */ }
      }
      try { if (fs.existsSync(journalFile)) fs.unlinkSync(journalFile) } catch { /* журнал удалится при следующем старте */ }
    }
    let installedInfo: InstalledInfo | null = null
    try {
      fs.mkdirSync(this.journalRoot, { recursive: true })
      fs.writeFileSync(journalFile, JSON.stringify(journal, null, 2), 'utf8')
      if (bootPatchedText) writeAtomicFile(bootPath, Buffer.from(bootPatchedText, 'utf8'))
      if (autoexecAfter !== null) writeAtomicFile(autoexecPath, Buffer.from(autoexecAfter, 'utf8'))
      if (vpkBuffer && mainFinalPath) writeAtomicFile(mainFinalPath, vpkBuffer)
      if (mapBuild && mapFinalPath) writeAtomicFile(mapFinalPath, mapBuild.buffer)
      // Удаляем только собственные файлы прошлой установки, выпавшие из нового состава пака.
      for (const extra of backup.manifest.extras) {
        if (extra.role === 'obsolete' && fs.existsSync(extra.path)) fs.unlinkSync(extra.path)
      }
      const targetCrcs: Record<string, number> = {}
      for (const target of vpkEntryPaths) {
        const crc = archive.crc(target)
        if (crc !== null) targetCrcs[target] = crc
      }
      const extraFiles: NonNullable<InstalledInfo['extraFiles']> = mapBuild && mapFinalPath
        ? [{ path: mapFinalPath, role: 'terrain-map', sizeBytes: mapBuild.sizeBytes, entryCount: mapBuild.entryCount }]
        : []
      const baseInfo = {
        fileCount: vpkEntryPaths.length + (mapBuild?.entryCount ?? 0),
        sizeBytes: (vpkBuffer?.length ?? 0) + (mapBuild?.sizeBytes ?? 0),
        entries: [...vpkEntryPaths, ...(mapBuild ? mapBuild.entries : [])],
        extraFiles,
        targetCrcs,
        backupId: backup.backupId,
        gameVersion: info.version || 'unknown',
        buildStamp: archive.indexHash,
        installedAt: Date.now(),
        configOutcomes: outcomes
      }
      installedInfo = vpkBuffer && mainFinalPath
        ? { ...baseInfo, pakName, pakPath: mainFinalPath, slot }
        : { ...baseInfo, extraFiles: [], pakName: TERRAIN_MAIN_NAME, pakPath: mapFinalPath!, slot: 0 }
      this.db.setInstalled(installedInfo)
      journal.state = 'done'
      fs.writeFileSync(journalFile, JSON.stringify(journal, null, 2), 'utf8')
      fs.unlinkSync(journalFile)
    } catch (error) {
      rollback()
      const message = error instanceof Error ? error.message : String(error)
      step('apply', 'Применение изменений', 'error', message)
      return this.fail('install', checks, `Не удалось применить пак: ${message}. Изменения отменены.`, plan, plan.warnings)
    }
    const writtenPaths = [mainFinalPath, mapFinalPath].filter((p): p is string => Boolean(p))
    step('apply', 'Применение изменений', 'ok', `${writtenPaths.map((p) => path.basename(path.dirname(p)) === 'maps' ? 'maps/dota.vpk' : path.basename(p)).join(' и ')} записаны, запись в базе обновлена`)

    step('verify', 'Проверка результата', 'pending', 'Читаем записанные файлы с диска…')
    try {
      let totalEntries = 0
      if (vpkBuffer && mainFinalPath) {
        const onDisk = fs.readFileSync(mainFinalPath)
        const verified = verifyVpkBuffer(onDisk)
        if (!verified.ok) throw new Error(verified.error || 'VPK на диске повреждён')
        if (onDisk.length !== vpkBuffer.length) throw new Error('Размер pakNN на диске не совпадает с собранным VPK')
        totalEntries += verified.entries
      }
      if (mapBuild && mapFinalPath) {
        const onDisk = fs.readFileSync(mapFinalPath)
        const verified = verifyVpkBuffer(onDisk)
        if (!verified.ok) throw new Error(verified.error || 'VPK ландшафта на диске повреждён')
        if (onDisk.length !== mapBuild.buffer.length) throw new Error('Размер maps/dota.vpk не совпадает с собранным VPK')
        totalEntries += verified.entries
      }
      step('verify', 'Проверка результата', 'ok', `Файлов в установленных VPK: ${totalEntries} · CRC подтверждены`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      step('verify', 'Проверка результата', 'error', message)
      rollback()
      this.db.setInstalled(previous)
      return this.fail('install', checks, `Проверка записанных VPK не пройдена: ${message}. Изменения отменены.`, plan, plan.warnings)
    }

    this.pruneBackups(backup.backupId)
    const summary = `Пак загружен: ${installedInfo.pakName}${installedInfo.extraFiles?.length ? ' + maps/dota.vpk' : ''}, файлов ${installedInfo.fileCount}, конфигураций ${plan.supportedCount} из ${configs.length}${plan.unsupportedCount ? `, пропущено ${plan.unsupportedCount}` : ''}`
    this.db.addHistory('install', 'ok', summary)
    return {
      ok: true,
      action: 'install',
      summary,
      checks,
      configs: outcomes,
      warnings: plan.warnings,
      pakName: installedInfo.pakName,
      pakPath: installedInfo.pakPath,
      slot: installedInfo.slot,
      fileCount: installedInfo.fileCount,
      totalBytes: installedInfo.sizeBytes,
      backupId: backup.backupId,
      finishedAt: Date.now()
    }
  }

  /** Удаляет установленные файлы (pakNN и/или maps/dota.vpk) и возвращает оригиналы, если они были перезаписаны. */
  async restore(): Promise<InstallReport> {
    const checks: CheckItem[] = []
    const step = (id: string, label: string, status: CheckItem['status'], detail: string): CheckItem => {
      const item: CheckItem = { id, label, status, detail }
      const idx = checks.findIndex((c) => c.id === id)
      if (idx >= 0) checks[idx] = item
      else checks.push(item)
      this.emit({ type: 'install:step', step: item })
      return item
    }
    const installed = this.db.getInstalled()
    if (!installed) {
      step('installed', 'Установленный пак', 'warn', 'Установленных пакетов нет — оригиналы игры не изменялись')
      return { ok: true, action: 'restore', summary: 'Оригинальное состояние уже активно: установленных паков нет', checks, configs: [], warnings: [], finishedAt: Date.now() }
    }
    step('installed', 'Установленный пак', 'ok', `${installed.pakName}${installed.extraFiles?.length ? ' + maps/dota.vpk' : ''} · файлов ${installed.fileCount}`)
    step('process', 'Игра не запущена', 'pending', 'Проверяем процессы Dota 2…')
    if (this.runningCheck()) {
      step('process', 'Игра не запущена', 'error', 'Dota 2 запущена. Закройте игру и повторите восстановление.')
      return this.fail('restore', checks, 'Dota 2 запущена. Закройте игру перед восстановлением оригиналов.')
    }
    step('process', 'Игра не запущена', 'ok', 'dota2.exe не запущена')

    const detect = this.catalog.refreshDetection()
    const installDir = detect.installDir
    const gameRoot = installDir ? path.join(installDir, 'game') : null
    const modFolder = detect.info.modFolderPath
    if (!gameRoot || !modFolder) {
      step('remove', 'Удаление файлов пака', 'error', 'Не удалось определить папку модов Dota 2')
      return this.fail('restore', checks, 'Не удалось определить папку модов Dota 2. Файлы не изменялись.')
    }
    const manifest = this.backupManifest(installed.backupId)
    interface Removal { path: string; backupFile: string | null; restoreForeign: boolean; label: string }
    const removals: Removal[] = []
    if (installed.pakName === TERRAIN_MAIN_NAME) {
      const expected = path.join(modFolder, 'maps', 'dota.vpk')
      if (!samePath(expected, installed.pakPath)) {
        step('remove', 'Удаление файлов пака', 'error', 'Путь карты ландшафта не прошёл проверку безопасности')
        return this.fail('restore', checks, 'Путь карты ландшафта не прошёл проверку безопасности. Файлы не изменялись.')
      }
      const extra = manifest?.extras.find((e) => samePath(e.path, expected))
      removals.push({ path: expected, backupFile: extra?.backupFile ?? null, restoreForeign: Boolean(extra?.overwroteForeign), label: 'maps/dota.vpk' })
    } else {
      const expected = path.join(modFolder, installed.pakName)
      if (!isSafePakFileName(installed.pakName) || !samePath(expected, installed.pakPath)) {
        step('remove', 'Удаление файлов пака', 'error', 'Путь установленного пака не прошёл проверку безопасности')
        return this.fail('restore', checks, 'Путь установленного пака не прошёл проверку безопасности. Файлы не изменялись.')
      }
      removals.push({ path: expected, backupFile: manifest?.main?.backupFile ?? null, restoreForeign: Boolean(manifest?.main?.overwroteForeign), label: installed.pakName })
    }
    for (const extra of installed.extraFiles || []) {
      const expected = path.join(modFolder, 'maps', 'dota.vpk')
      if (extra.role !== 'terrain-map' || !samePath(expected, extra.path) || removals.some((r) => samePath(r.path, expected))) {
        step('remove', 'Удаление файлов пака', 'error', 'Путь дополнительного файла не прошёл проверку безопасности')
        return this.fail('restore', checks, 'Путь дополнительного файла не прошёл проверку безопасности. Файлы не изменялись.')
      }
      const me = manifest?.extras.find((e) => samePath(e.path, expected))
      removals.push({ path: expected, backupFile: me?.backupFile ?? null, restoreForeign: Boolean(me?.overwroteForeign), label: 'maps/dota.vpk' })
    }

    step('remove', 'Удаление файлов пака', 'pending', `Удаляем только ${removals.map((r) => r.label).join(' и ')}…`)
    try {
      const done: string[] = []
      for (const removal of removals) {
        let text: string
        if (fs.existsSync(removal.path)) {
          fs.unlinkSync(removal.path)
          if (removal.restoreForeign && removal.backupFile && fs.existsSync(removal.backupFile)) {
            fs.copyFileSync(removal.backupFile, removal.path)
            text = `${removal.label} удалён, оригинальный файл восстановлен из резервной копии`
          } else {
            text = `${removal.label} удалён; оригинальные файлы Valve не изменялись`
          }
        } else {
          text = `${removal.label} уже отсутствовал; запись в базе очищена`
        }
        done.push(text)
      }
      step('remove', 'Удаление файлов пака', 'ok', done.join(' · '))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      step('remove', 'Удаление файлов пака', 'error', message)
      return this.fail('restore', checks, `Не удалось удалить файлы пака: ${message}`)
    }
    // Возвращаем прежний язык озвучки, чтобы игра снова использовала исходную языковую папку.
    const bootCfg = manifest?.bootConfig
    if (bootCfg?.originalAudio && path.basename(bootCfg.path).toLowerCase() === 'boot.vcfg' && isInside(gameRoot, bootCfg.path)) {
      try {
        const currentText = fs.existsSync(bootCfg.path) ? fs.readFileSync(bootCfg.path, 'utf8') : null
        const restoredText = setBootAudioLanguage(currentText, bootCfg.originalAudio)
        writeAtomicFile(bootCfg.path, Buffer.from(restoredText, 'utf8'))
        step('language', 'Возврат языка озвучки', 'ok', `AudioLanguage: ${bootCfg.targetAudio} → ${bootCfg.originalAudio}`)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        step('language', 'Возврат языка озвучки', 'warn', `Не удалось вернуть AudioLanguage=${bootCfg.originalAudio}: ${message}`)
      }
    }
    // Убираем нашу строку показа кольца с эмблемой из autoexec.cfg, сохраняя остальные строки.
    const autoCfg = manifest?.autoexec
    if (autoCfg?.changed && path.basename(autoCfg.path).toLowerCase() === 'autoexec.cfg' && isInside(gameRoot, autoCfg.path)) {
      try {
        const currentText = fs.existsSync(autoCfg.path) ? fs.readFileSync(autoCfg.path, 'utf8') : ''
        const cleaned = withWeatherLine(withCombineModelsLine(withRingLine(currentText, false), false), null)
        if (cleaned !== currentText) {
          if (cleaned === '' && !autoCfg.existedBefore) {
            if (fs.existsSync(autoCfg.path)) fs.unlinkSync(autoCfg.path)
          } else {
            writeAtomicFile(autoCfg.path, Buffer.from(cleaned, 'utf8'))
          }
          step('ring', 'Настройки autoexec.cfg', 'ok', 'Строки r_draw_selected_ring и dota_combine_models удалены из autoexec.cfg')
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        step('ring', 'Эмблема на кольце героя', 'warn', `Не удалось очистить autoexec.cfg: ${message}`)
      }
    }
    this.db.setInstalled(null)
    const summary = `Оригинальное состояние восстановлено: ${removals.map((r) => r.label).join(' и ')} удалены${bootCfg?.originalAudio ? `; язык озвучки возвращён на ${bootCfg.originalAudio}` : ''}${autoCfg?.changed ? '; наши строки убраны из autoexec.cfg' : ''}`
    this.db.addHistory('restore', 'ok', summary)
    return { ok: true, action: 'restore', summary, checks, configs: [], warnings: [], finishedAt: Date.now() }
  }

  /**
   * Удаляет лишние паки из языковых папок Dota 2, оставляя только установленный пак
   * (pakNN_dir.vpk и/или maps/dota.vpk). Трогает только pak30–pak99 (кроме 64–67) и
   * maps/dota.vpk внутри game/dota_<язык>; game/dota и pak01 не затрагиваются.
   */
  async cleanupPaks(): Promise<CleanupReport> {
    const checks: CheckItem[] = []
    const step = (id: string, label: string, status: CheckItem['status'], detail: string): CheckItem => {
      const item: CheckItem = { id, label, status, detail }
      const idx = checks.findIndex((c) => c.id === id)
      if (idx >= 0) checks[idx] = item
      else checks.push(item)
      return item
    }
    const fail = (error: string): CleanupReport => {
      this.db.addHistory('cleanup', 'error', error)
      return { ok: false, action: 'cleanup', summary: 'Очистка не выполнена', error, checks, removed: [], kept: [], freedBytes: 0, finishedAt: Date.now() }
    }

    step('game', 'Dota 2 и языковые папки', 'pending', 'Проверяем установку игры…')
    const detect = this.catalog.refreshDetection()
    const info = detect.info
    if (!info.found || !detect.installDir || !info.gameDir) {
      step('game', 'Dota 2 и языковые папки', 'error', 'Dota 2 не найдена')
      return fail('Dota 2 не найдена. Укажите установленную игру.')
    }
    const gameRoot = path.join(detect.installDir, 'game')
    step('game', 'Dota 2 и языковые папки', 'ok', detect.installDir)

    step('process', 'Игра не запущена', 'pending', 'Проверяем процессы Dota 2…')
    if (this.runningCheck()) {
      step('process', 'Игра не запущена', 'error', 'Dota 2 запущена. Закройте игру и повторите очистку.')
      return fail('Dota 2 запущена. Закройте игру, чтобы приложение могло удалить лишние паки.')
    }
    step('process', 'Игра не запущена', 'ok', 'dota2.exe не запущена')

    const installed = this.db.getInstalled()
    const keepPaths = new Set<string>()
    const kept: string[] = []
    const keep = (filePath: string): void => {
      const resolved = path.resolve(filePath)
      keepPaths.add(resolved.toLowerCase())
      kept.push(path.relative(gameRoot, resolved).replace(/\\/g, '/'))
    }
    if (installed) {
      if (this.safeStoredPath(installed.pakPath)) keep(installed.pakPath)
      for (const extra of installed.extraFiles || []) {
        if (extra.role === 'terrain-map' && path.basename(extra.path).toLowerCase() === 'dota.vpk') keep(extra.path)
      }
    }

    step('scan', 'Поиск лишних паков', 'pending', 'Просматриваем языковые папки…')
    const candidates: Array<{ path: string; name: string; sizeBytes: number }> = []
    const seen = new Set<string>()
    const addCandidate = (filePath: string, dir: string, requirePakSlot?: string): void => {
      const resolved = path.resolve(filePath)
      const key = resolved.toLowerCase()
      if (seen.has(key) || keepPaths.has(key)) return
      if (!isInside(dir, resolved)) return
      const name = path.basename(resolved)
      if (requirePakSlot) {
        if (!new RegExp(`^pak${requirePakSlot}_\\d{3}\\.vpk$`, 'i').test(name)) return
      } else if (name.toLowerCase() === 'dota.vpk') {
        if (path.basename(path.dirname(resolved)).toLowerCase() !== 'maps') return
      } else {
        const m = /^pak(\d{2})_dir\.vpk$/i.exec(name)
        if (!m) return
        const slot = Number(m[1])
        if (slot < 30 || slot > 99 || RESERVED_SLOTS.has(slot)) return
      }
      let stat: fs.Stats
      try { stat = fs.lstatSync(resolved) } catch { return }
      if (!stat.isFile()) return
      seen.add(key)
      candidates.push({ path: resolved, name, sizeBytes: stat.size })
    }

    for (const suffix of MOD_FOLDERS) {
      const dir = path.resolve(path.join(gameRoot, `dota_${suffix}`))
      if (!fs.existsSync(dir)) continue
      let dirStat: fs.Stats
      try { dirStat = fs.lstatSync(dir) } catch { continue }
      if (!dirStat.isDirectory() || !isInside(gameRoot, dir)) continue
      let names: string[]
      try { names = fs.readdirSync(dir) } catch { continue }
      for (const name of names) {
        const m = /^pak(\d{2})_dir\.vpk$/i.exec(name)
        if (!m) continue
        const slot = Number(m[1])
        if (slot < 30 || slot > 99 || RESERVED_SLOTS.has(slot)) continue
        addCandidate(path.join(dir, name), dir)
        // Тома удаляемого пака (если чужой мод был разбит на pakNN_dir + pakNN_000…).
        for (const sibling of names) {
          if (new RegExp(`^pak${m[1]}_\\d{3}\\.vpk$`, 'i').test(sibling)) {
            addCandidate(path.join(dir, sibling), dir, m[1])
          }
        }
      }
      const mapPath = path.join(dir, 'maps', 'dota.vpk')
      if (fs.existsSync(mapPath)) addCandidate(mapPath, dir)
    }
    candidates.sort((a, b) => a.path.localeCompare(b.path))
    step(
      'scan',
      'Поиск лишних паков',
      'ok',
      candidates.length > 0
        ? `Найдено лишних файлов: ${candidates.length}`
        : 'Лишних паков не найдено'
    )

    if (candidates.length === 0) {
      this.catalog.refreshDetection()
      const summary = installed
        ? `Лишних паков нет — оставлен только ${kept.join(' и ') || 'установленный пак'}`
        : 'Лишних паков в языковых папках нет'
      this.db.addHistory('cleanup', 'ok', summary)
      return { ok: true, action: 'cleanup', summary, checks, removed: [], kept, freedBytes: 0, finishedAt: Date.now() }
    }

    step('remove', 'Удаление лишних паков', 'pending', `Удаляем файлов: ${candidates.length}…`)
    const removed: Array<{ path: string; name: string; sizeBytes: number }> = []
    try {
      for (const candidate of candidates) {
        if (fs.existsSync(candidate.path)) fs.unlinkSync(candidate.path)
        removed.push(candidate)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const freedBytes = removed.reduce((sum, r) => sum + r.sizeBytes, 0)
      step('remove', 'Удаление лишних паков', 'error', message)
      try { this.catalog.refreshDetection() } catch { /* обновится при следующем действии */ }
      const partial = `Удалено ${removed.length} из ${candidates.length}, затем ошибка: ${message}`
      this.db.addHistory('cleanup', 'error', partial)
      return { ok: false, action: 'cleanup', summary: 'Очистка выполнена частично', error: message, checks, removed, kept, freedBytes, finishedAt: Date.now() }
    }
    const freedBytes = removed.reduce((sum, r) => sum + r.sizeBytes, 0)
    for (const candidate of candidates) {
      if (fs.existsSync(candidate.path)) {
        step('verify', 'Проверка результата', 'error', `Файл не удалён: ${candidate.name}`)
        return fail(`Не удалось удалить ${candidate.name}`)
      }
    }
    step('remove', 'Удаление лишних паков', 'ok', `Удалено файлов: ${removed.length}`)
    step('verify', 'Проверка результата', 'ok', `Освобождено ${(freedBytes / 1024 / 1024).toFixed(1)} МБ`)
    this.catalog.refreshDetection()
    const summary = kept.length > 0
      ? `Удалено лишних паков: ${removed.length}; оставлен только ${kept.join(' и ')} (освобождено ${(freedBytes / 1024 / 1024).toFixed(1)} МБ)`
      : `Удалено лишних паков: ${removed.length} (освобождено ${(freedBytes / 1024 / 1024).toFixed(1)} МБ)`
    this.db.addHistory('cleanup', 'ok', summary)
    return { ok: true, action: 'cleanup', summary, checks, removed, kept, freedBytes, finishedAt: Date.now() }
  }

  /** Ручная проверка обновлений Dota 2 (запуск из настроек или раздела пака). */
  async checkUpdates(): Promise<UpdateCheckResult> {
    // Важно: не переинициализируем каталог до сравнения отпечатков, иначе обновление,
    // произошедшее после запуска приложения, «проглотится» и отчёт не построится.
    if (!this.catalog.data) await this.catalog.initialize(false)
    const dataBefore = this.catalog.data
    const archiveBefore = this.catalog.archive
    if (!dataBefore || !archiveBefore) {
      const report: UpdateReport = {
        checkedAt: Date.now(), changed: false, fromVersion: null, toVersion: null, rebuilt: false,
        compatible: [], incompatible: [], notes: ['Dota 2 не найдена — проверка обновлений невозможна']
      }
      return { report, bootstrap: this.catalog.getBootstrap(null) }
    }
    this.catalog.refreshDetection()
    const stampNow = this.catalog.currentStamp()
    const archiveChanged = this.catalog.archiveIsStale()
    if (!stampNow || (stampNow === dataBefore.stamp && !archiveChanged)) {
      const report: UpdateReport = {
        checkedAt: Date.now(), changed: false, fromVersion: dataBefore.gameVersion, toVersion: dataBefore.gameVersion,
        rebuilt: false, compatible: [], incompatible: [], notes: ['Сборка Dota 2 не изменилась — повторная сборка не требуется']
      }
      return { report, bootstrap: this.catalog.getBootstrap(null) }
    }
    const fromVersion = dataBefore.gameVersion
    await this.catalog.initialize(false)
    return this.reconcileUpdate(fromVersion, true)
  }

  /**
   * Сверяет конфигурации и установленный пак с уже перечитанным каталогом после обновления игры.
   * Проверяются только ресурсы, затронутые модификациями (целевые пути и источники из плана).
   */
  async reconcileUpdate(fromVersion: string | null, markChanged = true): Promise<UpdateCheckResult> {
    const dataAfter = this.catalog.data
    const archiveAfter = this.catalog.archive
    if (!dataAfter || !archiveAfter) {
      const report: UpdateReport = {
        checkedAt: Date.now(), changed: markChanged, fromVersion, toVersion: null, rebuilt: false,
        compatible: [], incompatible: [], notes: ['Не удалось перечитать ресурсы обновлённой Dota 2']
      }
      return { report, bootstrap: this.catalog.getBootstrap(report) }
    }
    const toVersion = dataAfter.gameVersion
    const configs = this.db.listConfigs()
    const plan = planPack(configs, dataAfter, archiveAfter)
    const compatible: ConfigCompatibility[] = []
    const incompatible: ConfigCompatibility[] = []
    const toEntry = (p: PackPlan['plans'][number]): ConfigCompatibility => ({
      configId: p.config.id,
      title: p.config.title,
      compatible: p.status === 'ready' || p.status === 'partial',
      reason: p.reason,
      support: p.status === 'ready' ? 'full' : p.status === 'partial' ? 'partial' : 'none'
    })
    for (const p of plan.plans) {
      const entry = toEntry(p)
      if (entry.compatible) compatible.push(entry)
      else incompatible.push(entry)
    }

    const installedBefore = this.db.getInstalled()
    const notes: string[] = []
    const changedResources: string[] = []
    let rebuilt = false
    if (installedBefore) {
      for (const [target, oldCrc] of Object.entries(installedBefore.targetCrcs || {})) {
        const nowCrc = archiveAfter.crc(target)
        if (nowCrc === null || nowCrc !== oldCrc) changedResources.push(target)
      }
      for (const file of plan.files) {
        if (!archiveAfter.has(file.source) && !changedResources.includes(file.source)) changedResources.push(file.source)
      }
      notes.push(`Ресурсов, затронутых модификациями и изменившихся в обновлении: ${changedResources.length}`)
      if (plan.files.length > 0 && plan.errors.length === 0) {
        const result = await this.install()
        rebuilt = result.ok
        if (result.ok) notes.push(...result.warnings)
        else notes.push(`Не удалось пересобрать совместимые изменения: ${result.error || 'неизвестная ошибка'}`)
      } else if (plan.errors.length > 0) {
        notes.push(plan.errors[0])
      } else {
        notes.push('Совместимых конфигураций для пересборки пака нет — установленный пак не изменён')
      }
    } else {
      notes.push('Пак ещё не загружался в Dota 2 — пересборка не требуется, каталог обновлён')
    }
    notes.push(`Сборка Dota 2: ${fromVersion || '—'} → ${toVersion}`)
    const report: UpdateReport = {
      checkedAt: Date.now(),
      changed: markChanged,
      fromVersion,
      toVersion,
      rebuilt,
      compatible,
      incompatible,
      notes
    }
    this.catalog.rebuiltOnLastInit = false
    this.catalog.lastUpdateReport = report
    this.db.setMeta('lastUpdateCheck', String(report.checkedAt))
    this.db.addHistory('update', rebuilt ? 'ok' : 'info', `Dota 2 ${fromVersion || '—'} → ${toVersion}; совместимо ${compatible.length}, несовместимо ${incompatible.length}`)
    return { report, bootstrap: this.catalog.getBootstrap(report) }
  }
}

export { isSafePakFileName, pakNameForSlot }
