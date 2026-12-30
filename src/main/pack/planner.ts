import { CATEGORY_BY_ID } from '../../shared/categories'
import type { CategoryId, PackConfig, SupportLevel } from '../../shared/types'
import { baseSlotKey, compiledPathFor, evaluateCategoryItemSupport, evaluateHeroItemSupport, type SupportOperation } from '../catalog/build'
import { hasAnimatedWearableTracks } from '../game/model-wearable-animation'
import { staticWearableForHost } from '../game/model-static-wearable'
import { references, resourceBlocks } from '../game/resource'
import { dragsCloth } from '../game/model-cloth'
import type { BodygroupRule, CatalogData } from '../catalog/types'
import type { VpkArchive } from '../game/vpk'
import type { SoundSwap, VoiceCue } from '../game/item-sounds'

export interface ConfigPlan {
  config: PackConfig
  category: CategoryId
  status: 'ready' | 'partial' | 'unsupported' | 'conflict'
  operations: SupportOperation[]
  warnings: string[]
  reason: string
  /** Для ландшафта: слово из maps/dota_<word>.vpk, чья карта станет maps/dota.vpk */
  terrainWord?: string | null
  /** Погодная частица из ресурсов Dota, записываемая в световые зоны карты. */
  weatherParticle?: string | null
}

export interface PlannedFile {
  target: string
  source: string
  kind: 'model' | 'particle' | 'image' | 'snapshot'
  configId: string
  configTitle: string
  /** частицы particle_create для прикрепления к модели (particle_cfg_list) */
  injectParticles?: string[]
  /** модификаторы activity, снимаемые с анимаций модели (ANIM/ASEQ) */
  stripActivities?: string[]
  /** модели, вливаемые в модель-цель (доп. модели предмета, слоты без стоковой модели) */
  mergeModels?: string[]
  /** выбранный набор материалов записываемой модели (model_skin) */
  skin?: number
  /** правила видимости частей записываемой модели (bodygroup_visibility) */
  bodygroups?: BodygroupRule[]
  /** спрятать стоковую модель слота (без мешей), т.к. модель предмета влита в тело героя */
  hideModel?: boolean
  /** снять симуляцию ткани (m_pFeModel), чтобы кости воротника/плаща не растягивались при беге */
  stripCloth?: boolean
  /** перенумеровать последовательности под стоковую модель-цель (тело Io) */
  renumberSequences?: boolean
  /** вписать idle-позу первого кадра в rest-скелет уникальных костей модели предмета */
  bakeIdlePose?: boolean
  /** refit-модель, из idle-позы которой берётся поза костей старой модели предмета */
  poseFrom?: string
  /** Модели-предметы, чьи анимации уникальных костей переносятся в модель тела (ANIM/AGRP/скелет) */
  overlayAnimations?: string[]
  snapshotPoseFrom?: string
  snapshotHostModel?: string
  /** Additional child particle systems appended to this particle file */
  particleChildren?: string[]
}

/** Применяет правила bodygroup_visibility к операциям, записывающим нужную модель. */
function attachBodygroups(
  operations: SupportOperation[],
  rules: BodygroupRule[],
  heroModel: string | null,
  archive: VpkArchive
): void {
  const heroTarget = heroModel ? compiledPathFor(heroModel) : null
  for (const rule of rules) {
    const target = compiledPathFor(rule.model)
    if (!target) continue
    const matching = operations.filter((op) => op.kind === 'model' && (op.target === target || op.source === target))
    if (matching.length > 0) {
      for (const op of matching) {
        if (!op.bodygroups?.some((b) => b.model === rule.model && b.group === rule.group && b.value === rule.value)) {
          op.bodygroups = [...(op.bodygroups || []), rule]
        }
      }
      continue
    }
    if (heroTarget && target === heroTarget && archive.has(target)) {
      const existing = operations.find((op) => op.kind === 'model' && op.target === heroTarget)
      if (existing) {
        existing.bodygroups = [...(existing.bodygroups || []), rule]
      } else {
        operations.push({ target: target, source: target, kind: 'model', bodygroups: [rule] })
      }
    }
  }
}

const INVISIBLE_BOX = 'models/development/invisiblebox.vmdl'

export interface PackPlan {
  plans: ConfigPlan[]
  files: PlannedFile[]
  conflicts: Array<{ target: string; owners: string[] }>
  errors: string[]
  warnings: string[]
  supportedCount: number
  unsupportedCount: number
  /** эффекты эмблем (под героем): дочерняя частица кольца выбора героя */
  emblemParticles: string[]
  /** эффекты атаки эмблем: дочерняя частица к частицам атаки дальнобойных героев */
  emblemAttackParticles: string[]
  /** замены звуковых событий (sound/chatwheel) */
  soundSwaps: SoundSwap[]
  /** критерии голоса (response_criteria) для перезаписи soundevents */
  voiceCues: VoiceCue[]
  weatherParticle: string | null
}

/** Строит файловый план для всех конфигураций пака и проверяет конфликты путей. */
export function planPack(configs: PackConfig[], data: CatalogData, archive: VpkArchive): PackPlan {
  const plans: ConfigPlan[] = []
  const emblemParticles: string[] = []
  const emblemAttackParticles: string[] = []
  const soundSwaps: SoundSwap[] = []
  const voiceCues: VoiceCue[] = []

  // Папки частиц героев: имя папки не всегда совпадает с id героя (Drow Ranger → hero_drow,
  // Storm Spirit → hero_stormspirit), поэтому токены берутся из скрипта героя и его обычных
  // предметов (не арканы: именно аркана Rubick заменяет эффекты украденных способностей).
  const particleFolderOf = (path: string | null | undefined): string => {
    const match = /^particles\/units\/heroes\/hero_([a-z0-9_]+)\//i.exec(path || '')
    return match ? match[1].toLowerCase() : ''
  }
  const itemFolderTokens = new Map<string, Set<string>>()
  for (const item of Object.values(data.items)) {
    if (!item.heroIds?.length || item.rarity === 'arcana') continue
    const tokens = new Set<string>()
    for (const swap of [...item.apply.particles, ...item.apply.pathSwaps, ...item.apply.particleCombined, ...item.apply.snapshots]) {
      const token = particleFolderOf(swap.from)
      if (token) tokens.add(token)
    }
    for (const token of tokens) {
      for (const heroId of item.heroIds) {
        const set = itemFolderTokens.get(heroId) || new Set<string>()
        set.add(token)
        itemFolderTokens.set(heroId, set)
      }
    }
  }
  const ownTokensByHero = new Map<string, Set<string>>()
  const heroParticleTokens = (heroId: string): Set<string> => {
    const cached = ownTokensByHero.get(heroId)
    if (cached) return cached
    const hero = data.heroes[heroId]
    const tokens = new Set<string>()
    if (hero) {
      const segments = (hero.model || '').split('/')
      const candidates = [hero.id, (hero.key || '').replace(/^npc_dota_hero_/i, ''), segments[segments.length - 1]?.replace(/\.vmdl$/i, ''), segments[segments.length - 2]]
      for (const raw of candidates) {
        const token = (raw || '').trim().toLowerCase()
        if (token) tokens.add(token)
      }
      try {
        const script = archive.readText(`scripts/npc/heroes/${hero.key}.txt`, 'latin1') || ''
        for (const match of script.matchAll(/particles\/units\/heroes\/hero_([a-z0-9_]+)\//gi)) tokens.add(match[1].toLowerCase())
      } catch { /* герой без скрипта */ }
    }
    for (const token of itemFolderTokens.get(heroId) || []) tokens.add(token)
    ownTokensByHero.set(heroId, tokens)
    return tokens
  }

  for (const config of configs) {
    const heroKey = config.category === 'heroes'
      ? data.heroes[config.targetId]?.key.replace(/^npc_dota_hero_/, '')
      : null
    for (const selection of config.selections) {
      const item = data.items[selection.itemId]
      if (!item) continue
      if (config.category === 'attack-effects') {
        for (const particle of item.apply.particleCreate || []) {
          if (particle.asset) continue
          if (!emblemParticles.includes(particle.path)) emblemParticles.push(particle.path)
        }
        for (const attack of item.apply.attackEffects || []) {
          if (!emblemAttackParticles.includes(attack)) emblemAttackParticles.push(attack)
        }
      }
      for (const swap of item.apply.sounds || []) {
        // Item sound events (Blink Dagger, etc.) are shared by every hero. Applying a hero
        // cosmetic's override to them in a pak changes the sound for all heroes, like the shared
        // particle assets above.
        if (config.category === 'heroes' && /^DOTA_Item\./i.test(swap.from)) continue
        if (!soundSwaps.some((s) => s.sound === swap.from && s.as === swap.to)) {
          soundSwaps.push({ sound: swap.from, as: swap.to })
        }
      }
      const cueHeroes = item.heroIds?.length ? item.heroIds : heroKey ? [heroKey] : []
      for (const cue of item.apply.responseCriteria || []) {
        for (const hero of cueHeroes) {
          if (!voiceCues.some((c) => c.hero === hero && c.key === cue.key && c.value === cue.value)) {
            voiceCues.push({ hero, key: cue.key, value: cue.value, ...(item.apply.persona ? { whole: true } : {}) })
          }
        }
      }
    }
    const def = CATEGORY_BY_ID[config.category]
    if (!def) {
      plans.push({ config, category: config.category, status: 'unsupported', operations: [], warnings: [`Неизвестная категория: ${config.category}`], reason: 'Неизвестная категория' })
      continue
    }
    const operations: SupportOperation[] = []
    const warnings: string[] = []
    const skippedSelections: string[] = []

    if (config.category === 'heroes') {
      const hero = data.heroes[config.targetId]
      if (!hero) {
        plans.push({ config, category: config.category, status: 'unsupported', operations: [], warnings: ['Герой отсутствует в текущей версии каталога'], reason: 'Герой не найден в ресурсах игры' })
        continue
      }
      // A selected cosmetic can have its own model rewritten by another selected item's path
      // swap (QoP arcana swaps the 2022 immortal frock/boots to their arcana refits). The game
      // applies those swaps to the equipped item model, so the slot model we force has to use
      // the swapped source too.
      const modelSwaps = new Map<string, string>()
      for (const selection of config.selections) {
        const apply = data.items[selection.itemId]?.apply
        for (const swap of apply?.pathSwaps || []) {
          if (/\.vmdl$/i.test(swap.from) && /\.vmdl$/i.test(swap.to)) {
            modelSwaps.set(compiledPathFor(swap.from).toLowerCase(), swap.to)
          }
        }
      }
      const swapModelSource = (raw: string | null | undefined): string | null | undefined => {
        if (!raw) return raw
        let current = raw
        const seen = new Set<string>()
        for (let i = 0; i < 4; i++) {
          const key = compiledPathFor(current).toLowerCase()
          const next = modelSwaps.get(key)
          if (!next || seen.has(key)) break
          seen.add(key)
          current = next
        }
        return current
      }

      const modelIsModern = (raw: string | null | undefined): boolean => {
        if (!raw) return false
        const path = compiledPathFor(raw)
        if (!archive.has(path)) return false
        const bytes = archive.read(path)
        if (!bytes) return false
        const names = resourceBlocks(bytes).map((b) => b.name)
        return names.includes('MVTX') && names.includes('MIDX')
      }

      const heroArcanaLevel = Math.max(0, ...config.selections.map((sel) => data.items[sel.itemId]?.apply.arcanaLevel ?? 0))

      // Обычные операции выбранных предметов (модели слотов, арканы, призывы, частицы).
      const baseOperations: SupportOperation[] = []
      const heroTokens = heroParticleTokens(hero.id)
      // Частицы в папке другого героя (hero_windrunner, hero_invoker, ...) принадлежат его способностям.
      // Аркана Rubick заменяет такие файлы для украденных способностей, но в файловом моде это
      // испортило бы заклинания оригинальных героев (метеор Invoker, Finger of Death Lion и т. д.).
      const foreignHeroParticle = (target: string): boolean => {
        const token = particleFolderOf(target)
        return Boolean(token && !heroTokens.has(token))
      }
      for (const selection of config.selections) {
        const item = data.items[selection.itemId]
        if (!item) {
          warnings.push(`${selection.slotLabel || selection.slot || 'Слот'}: предмет «${selection.itemName}» отсутствует в текущей сборке игры`)
          skippedSelections.push(selection.itemId)
          continue
        }
        const slot = selection.slot
          ? hero.slots.find((s) => s.id === selection.slot)
          : hero.slots.find((s) => s.id === item.slot)
        if (!slot) {
          warnings.push(`Слот «${selection.slotLabel || selection.slot || '—'}» больше не существует у героя ${hero.name}`)
          skippedSelections.push(selection.itemId)
          continue
        }
        const swappedModel = swapModelSource(item.apply.model)
        const swappedApply = swappedModel && swappedModel !== item.apply.model
          ? { ...item.apply, model: swappedModel }
          : item.apply
        // particle_create modifiers for arcana levels form layered variants (QoP's 2022 frock has
        // a level-0 non-arcana ambient and level-1/2 arcana ambient). Only the highest matching
        // level for the selected setup is active in the game.
        const requiredLevels = (swappedApply.particleCreate || [])
          .map((p) => p.requiredArcanaLevel)
          .filter((n): n is number => n !== undefined)
        let activeArcanaLevel = 0
        for (const level of requiredLevels) {
          if (level <= heroArcanaLevel && level > activeArcanaLevel) activeArcanaLevel = level
        }
        const particleCreate = (swappedApply.particleCreate || []).filter((p) =>
          p.requiredArcanaLevel === undefined || p.requiredArcanaLevel === activeArcanaLevel
        )
        const withParticleFilter = { ...swappedApply, particleCreate }
        // Io renders the hero body under every equipped head skin. A skin forced at the base
        // body path must not also replace shared particle files, or it leaks arcana effects into
        // the other skins; keep model/icon swaps only.
        const evaluatedItem = hero.id === 'wisp'
          ? { ...item, apply: { ...withParticleFilter, particles: [], particleCombined: [], particleCreate: [], pathSwaps: [] } }
          : { ...item, apply: withParticleFilter }
        const ev = evaluateHeroItemSupport(archive, hero, slot, evaluatedItem, data.unitModels)
        const foreignParticles = ev.operations.filter((op) => foreignHeroParticle(op.target))
        if (foreignParticles.length > 0) {
          ev.operations = ev.operations.filter((op) => !foreignHeroParticle(op.target))
          warnings.push(`${slot.label}: ${item.name} — эффекты украденных способностей других героев не устанавливаются (${foreignParticles.length} шт.), чтобы не менять способности их владельцев`)
        }
        if (swappedModel && swappedModel !== item.apply.model && modelIsModern(swappedModel)) {
          const stockTarget = slot.defaultModel ? compiledPathFor(slot.defaultModel) : ''
          for (const op of ev.operations) {
            if (op.primary && op.kind === 'model' && op.target === stockTarget) op.fromModernSwap = true
          }
        }
        if (ev.operations.length > 0) baseOperations.push(...ev.operations)
        if (ev.level === 'none') {
          warnings.push(`${slot.label}: ${item.name} — ${ev.notes[0] || 'установка недоступна'}`)
          skippedSelections.push(selection.itemId)
        } else if (ev.level === 'partial') {
          warnings.push(`${slot.label}: ${item.name} - ${ev.notes.join('; ')}`)
        }
      }

      // Refits (QoP arcana swapping the 2022 immortal frock to its arcana refit) reference
      // their own refit .vsnap snapshots. Ambient particle children still name the old origin
      // snapshots, which describe the old frock geometry; put the refit snapshot bytes under
      // those old paths so the particles follow the refit frock.
      const snapshotSwaps = new Map<string, { from: string; to: string; model: string }>()
      const snapshotBasename = (p: string): string => p.slice(p.lastIndexOf('/') + 1).toLowerCase()
      for (const selection of config.selections) {
        const apply = data.items[selection.itemId]?.apply
        for (const swap of apply?.pathSwaps || []) {
          if (!/\.vmdl$/i.test(swap.from) || !/\.vmdl$/i.test(swap.to)) continue
          const fromBytes = archive.read(compiledPathFor(swap.from))
          const toBytes = archive.read(compiledPathFor(swap.to))
          if (!fromBytes || !toBytes) continue
          let oldSnaps: string[] = []
          let newSnaps: string[] = []
          try { oldSnaps = references(fromBytes).filter((r) => /\.vsnap$/i.test(r)) } catch { oldSnaps = [] }
          try { newSnaps = references(toBytes).filter((r) => /\.vsnap$/i.test(r)) } catch { newSnaps = [] }
          if (!oldSnaps.length || !newSnaps.length) continue
          const modelPath = compiledPathFor(swap.to)
          for (const newSnap of newSnaps) {
            const target = compiledPathFor(newSnap)
            if (!archive.has(target) || snapshotSwaps.has(target)) continue
            snapshotSwaps.set(target, { from: newSnap, to: newSnap, model: modelPath })
          }
          const byBase = new Map(newSnaps.map((p) => [snapshotBasename(p), p]))
          for (const oldSnap of oldSnaps) {
            const base = snapshotBasename(oldSnap)
            let candidate = byBase.get(base)
            const neck = /^qop_2022_(dress_neck_(?:left|right)_fx\.vsnap)$/i.exec(base)
            if (!candidate && neck) candidate = byBase.get(`qop_arcana_2022_${neck[1].toLowerCase()}`)
            if (!candidate || candidate.toLowerCase() === oldSnap.toLowerCase()) continue
            const target = compiledPathFor(oldSnap)
            const source = compiledPathFor(candidate)
            if (!archive.has(target) || !archive.has(source)) continue
            snapshotSwaps.set(target, { from: oldSnap, to: candidate, model: modelPath })
          }
        }
      }
      const snapshotHostTarget = compiledPathFor(hero.model)
      const snapshotHostModel = baseOperations.find((op) => op.kind === 'model' && op.target === snapshotHostTarget)?.source
        || (archive.has(snapshotHostTarget) ? snapshotHostTarget : undefined)
      for (const target of snapshotSwaps.keys()) {
        if (baseOperations.some((op) => op.target === target)) continue
        const swap = snapshotSwaps.get(target)!
        baseOperations.push({
          target,
          source: compiledPathFor(swap.to),
          kind: 'snapshot',
          snapshotPoseFrom: swap.model,
          ...(snapshotHostModel ? { snapshotHostModel } : {})
        })
      }

      const heroBodyTarget = compiledPathFor(hero.model)
      const invisible = compiledPathFor(INVISIBLE_BOX)
      // Models that are merged into the hero body (slots with no stock model, and the rare
      // special cape baked into its body) stay there regardless of what the player equips in
      // Dota's loadout. Hide the other items of such a slot so the equipped one cannot overlay
      // the merged copy and mix with it.
      const hideModelAt = (target: string): void => {
        if (!invisible || !archive.has(invisible) || !target || target === heroBodyTarget) return
        const existing = baseOperations.find((op) => op.kind === 'model' && op.target === target)
        if (existing) {
          existing.source = invisible
          delete existing.bakeIdlePose
          delete existing.renumberSequences
          delete existing.mergeModels
          delete existing.skin
          delete existing.stripCloth
          delete existing.bodygroups
          delete existing.hideModel
          return
        }
        baseOperations.push({ target, source: invisible, kind: 'model' })
      }

      // Slots of the hero that combine a model with the hero body, and which catalog item models
      // belong to each of them.
      const standaloneSlot = (slotId: string): boolean =>
        /^(hero_base|persona_selector|shapeshift|summon|ability|ambient_effects|voice|taunt|hero_effigy)/.test(slotId)
      const wearablePaths = new Set<string>()
      const modelSlots = new Map<string, string[]>()
      for (const slot of hero.slots) {
        if (standaloneSlot(slot.id)) continue
        if (slot.defaultModel) wearablePaths.add(compiledPathFor(slot.defaultModel))
        for (const id of slot.itemIds) {
          const model = data.items[id]?.apply.model
          if (!model) continue
          const path = compiledPathFor(model)
          if (!path) continue
          wearablePaths.add(path)
          const list = modelSlots.get(path) || []
          if (!list.includes(slot.id)) list.push(slot.id)
          modelSlots.set(path, list)
        }
      }
      const selectedModels = new Set<string>()
      for (const selection of config.selections) {
        const model = data.items[selection.itemId]?.apply.model
        if (model) selectedModels.add(compiledPathFor(model))
      }
      if (hero.id !== 'wisp' && invisible && archive.has(invisible)) {
        const mergedSlots = new Set<string>()
        for (const op of baseOperations) {
          if (op.kind !== 'model' || op.target !== heroBodyTarget || !op.mergeModels?.length) continue
          for (const merged of op.mergeModels) for (const slotId of modelSlots.get(merged) || []) mergedSlots.add(slotId)
        }
        for (const slotId of mergedSlots) {
          const slot = hero.slots.find((s) => s.id === slotId)
          if (!slot) continue
          for (const id of slot.itemIds) {
            const model = data.items[id]?.apply.model
            if (!model) continue
            const target = compiledPathFor(model)
            if (!target || selectedModels.has(target) || !archive.has(target)) continue
            hideModelAt(target)
          }
        }
      }

      // Item models written under a wearable's stock path are combined with the hero body, so
      // their own idle clips are not played. Pose any extra bones they carry by that clip even
      // for swapped/refit paths (the installer bakes relative to the body this config installs).
      for (const op of baseOperations) {
        if (op.kind !== 'model' || op.target === op.source || op.bakeIdlePose) continue
        if (op.target === heroBodyTarget) continue
        if (!wearablePaths.has(op.target)) continue
        if (invisible && op.source === invisible) continue
        op.bakeIdlePose = true
      }

      // Парные эффекты particle_combined: если в конфигурации есть предмет, который их
      // объединяет (например, аркана + одни из перчаток/плеч), подменяем источник частицы на
      // объединённый вариант и поднимаем его выше прямых замен, чтобы он выиграл.
      for (const selection of config.selections) {
        const item = data.items[selection.itemId]
        for (const combined of item?.apply.particleCombined || []) {
          const from = compiledPathFor(combined.from)
          const to = compiledPathFor(combined.to)
          if (!archive.has(to)) continue
          const match = baseOperations.find((op) => op.kind === 'particle' && (op.source === from || op.target === from))
          if (!match) continue
          match.source = to
          const idx = baseOperations.indexOf(match)
          if (idx > 0) {
            baseOperations.splice(idx, 1)
            baseOperations.unshift(match)
          }
        }
      }


      // Earthshaker's Enchant Totem cast particle path is also called by Techies Blast Off!
      // (empty stock placeholder shared by both abilities). Never overwrite that path globally:
      // render Earthshaker's cast effect as a child of Earthshaker's own Enchant Totem buff
      // particle instead, so only Earthshaker's immortal arms show it.
      if (hero.id === 'earthshaker') {
        const castTarget = compiledPathFor('particles/units/heroes/hero_earthshaker/earthshaker_totem_cast.vpcf')
        const buffTarget = compiledPathFor('particles/units/heroes/hero_earthshaker/earthshaker_totem_buff.vpcf')
        const castOps = baseOperations.filter((op) => op.kind === 'particle' && op.target === castTarget)
        if (castOps.length > 0) {
          const buffOp = baseOperations.find((op) => op.kind === 'particle' && op.target === buffTarget)
          if (buffOp) {
            const children = castOps.map((op) => op.source.replace(/_c$/i, ''))
            buffOp.particleChildren = [...new Set([...(buffOp.particleChildren || []), ...children])]
          }
          for (const op of castOps) {
            const idx = baseOperations.indexOf(op)
            if (idx >= 0) baseOperations.splice(idx, 1)
          }
        }
      }

      // Animated wearables whose mesh can be baked into a static host-bone model (Sniper's
      // Ardalan pack/rifle, Arc Warden's Wraithbinder, ...) need nothing added to the hero body.
      // Layouts this installer cannot bake yet keep the older path: copy their extra bones and
      // clips into the hero body as before.
      const installedWearableSources = new Set<string>()
      for (const op of baseOperations) {
        if (op.kind !== 'model' || op.hideModel) continue
        if (op.target !== heroBodyTarget && op.source !== op.target && op.source !== invisible && wearablePaths.has(op.target)) {
          installedWearableSources.add(op.source)
        }
        for (const merged of op.mergeModels || []) {
          if (merged !== invisible) installedWearableSources.add(merged)
        }
      }
      const animationDonors: string[] = []
      const bodyBeforeOverlay = baseOperations.find((op) => op.kind === 'model' && op.target === heroBodyTarget)
      const animationHostSource = bodyBeforeOverlay?.source || heroBodyTarget
      const hostModelBytes = archive.has(animationHostSource) ? archive.read(animationHostSource) : null
      const animationCheck = new Map<string, boolean>()
      for (const selection of config.selections) {
        const apply = data.items[selection.itemId]?.apply
        if (!apply) continue
        const models = [
          ...(apply.model ? [swapModelSource(apply.model) ?? apply.model] : []),
          ...(apply.additionalModels || []),
          ...(apply.pathSwaps || []).map((swap) => swap.to)
        ]
        for (const rawModel of models) {
          const path = compiledPathFor(rawModel)
          if (!path || path === heroBodyTarget || path === animationHostSource || !archive.has(path)) continue
          if (!installedWearableSources.has(path) || animationDonors.includes(path)) continue
          if (hostModelBytes) {
            if (!animationCheck.has(path)) {
              const donorBytes = archive.read(path)
              let needsOverlay = Boolean(donorBytes && hasAnimatedWearableTracks(hostModelBytes, donorBytes))
              if (needsOverlay && donorBytes) {
                // A successful static bake strips AGRP; that model needs no hero-body overlay.
                const converted = staticWearableForHost(donorBytes, hostModelBytes)
                if (!resourceBlocks(converted).some((b) => b.name === 'AGRP')) needsOverlay = false
              }
              animationCheck.set(path, needsOverlay)
            }
            if (!animationCheck.get(path)) continue
          }
          animationDonors.push(path)
        }
      }
      // An ambient particle list attached to a static-baked wearable (QoP's 2022 frock) is
      // skinned to the frock's named snapshot bones. The baked static wearable only keeps hero
      // body bones, so attach those particles to the hero body model, which carries the refit
      // skeleton overlay (and its rest pose matches the baked skirt).
      const posedWearables = baseOperations.filter((op) =>
        op.kind === 'model' && op.fromModernSwap && op.injectParticles?.length
      )
      if (posedWearables.length > 0) {
        let bodyOp = baseOperations.find((op) => op.kind === 'model' && op.target === heroBodyTarget)
        if (!bodyOp && archive.has(heroBodyTarget)) {
          bodyOp = { target: heroBodyTarget, source: heroBodyTarget, kind: 'model' }
          baseOperations.push(bodyOp)
        }
        if (bodyOp) {
          for (const op of posedWearables) {
            bodyOp.injectParticles = [...new Set([...(bodyOp.injectParticles || []), ...(op.injectParticles || [])])]
            delete op.injectParticles
          }
        }
      }
      if (animationDonors.length > 0) {
        let bodyOp = baseOperations.find((op) => op.kind === 'model' && op.target === heroBodyTarget)
        if (!bodyOp && archive.has(heroBodyTarget)) {
          bodyOp = { target: heroBodyTarget, source: heroBodyTarget, kind: 'model' }
          baseOperations.push(bodyOp)
        }
        if (bodyOp) {
          bodyOp.overlayAnimations = [...new Set([...(bodyOp.overlayAnimations || []), ...animationDonors])]
        }
      }

      // On a hero whose own cloth simulation drags wearables behind him (Centaur: local force 1.5),
      // a copied wearable's cloth must be disabled or its cape/tail trails on the ground. A hero
      // model's own cloth is kept; only models copied under his stock wearable paths lose theirs.
      const clothBodySource = baseOperations.find((op) => op.kind === 'model' && op.target === heroBodyTarget)?.source || heroBodyTarget
      const clothBodyBytes = archive.has(clothBodySource) ? archive.read(clothBodySource) : null
      if (clothBodyBytes && dragsCloth(clothBodyBytes)) {
        const heroFolder = heroBodyTarget.slice(0, heroBodyTarget.lastIndexOf('/') + 1)
        for (const op of baseOperations) {
          if (op.kind !== 'model' || op.target === op.source || op.target === heroBodyTarget || op.hideModel) continue
          if (!op.target.startsWith(heroFolder)) continue
          if (invisible && op.source === invisible) continue
          op.stripCloth = true
        }
      }

      // Модификаторы анимаций activity (arcana, ti6, apex, desolation и т. п.) включены в игре
      // надетым предметом, в том числе предметом-вещью (плащ, голова, руки). Снимаем их с клипов
      // модели тела героя, чтобы игра выбирала соответствующие анимации, даже если сам предмет
      // не подменяет модель тела.
      const activityMods = [...new Set(config.selections.flatMap((sel) => data.items[sel.itemId]?.apply.activities || []))]
      if (activityMods.length > 0) {
        const heroModelTarget = compiledPathFor(hero.model)
        const bodyOp = baseOperations.find((op) => op.target === heroModelTarget && op.kind === 'model')
        if (bodyOp) {
          bodyOp.stripActivities = [...new Set([...(bodyOp.stripActivities || []), ...activityMods])]
          bodyOp.renumberSequences = true
        } else if (archive.has(heroModelTarget)) {
          baseOperations.push({ target: heroModelTarget, source: heroModelTarget, kind: 'model', stripActivities: activityMods, renumberSequences: true })
        }
      }

      // Персона: выбранный persona_selector заменяет базовую модель героя, а слоты *_persona_1
      // переносятся на стоковые пути базовых слотов (голова, плечи, спина, руки и т. д.).
      let heroOperations = baseOperations
      const personaSelected = config.selections.some((sel) => {
        const it = data.items[sel.itemId]
        return sel.slot === 'persona_selector' || it?.slot === 'persona_selector' || it?.apply.persona
      })
      if (personaSelected) {
        const mapped = new Map<string, string>()
        for (const ps of hero.slots.filter((s) => s.isPersona)) {
          const { base } = baseSlotKey(ps.id)
          const baseSlot = hero.slots.find((s) => s.id === base)
          if (!baseSlot?.defaultModel) continue
          const ownSelection = config.selections.find((s) => s.slot === ps.id)
          const ownItem = ownSelection ? data.items[ownSelection.itemId] : null
          const source = (ownItem ? ownItem.apply.model || ownItem.apply.summon?.model : null) || ps.defaultModel
          if (!source) continue
          const target = compiledPathFor(baseSlot.defaultModel)
          const src = compiledPathFor(source)
          if (archive.has(target) && archive.has(src)) mapped.set(target, src)
        }
        if (mapped.size > 0) {
          heroOperations = baseOperations.filter((op) => !mapped.has(op.target))
          for (const [target, source] of mapped) heroOperations.push({ target, source, kind: 'model' })
        }
      }
      const bodygroupRules = config.selections.flatMap((sel) => data.items[sel.itemId]?.apply.bodygroups || [])
      if (bodygroupRules.length > 0) attachBodygroups(heroOperations, bodygroupRules, hero.model, archive)
      operations.push(...heroOperations)
    } else {
      if (config.category === 'weather') {
        const selection = config.selections[0]
        const item = selection ? data.items[selection.itemId] : null
        if (config.selections.length !== 1 || !item?.apply.weatherParticle) {
          plans.push({
            config,
            category: config.category,
            status: 'unsupported',
            operations: [],
            warnings: ['Выберите один погодный эффект, доступный в ресурсах установленной Dota 2'],
            reason: 'Погодный эффект не найден в каталоге'
          })
          continue
        }
        const evaluation = evaluateCategoryItemSupport(archive, 'weather', item, data.unitModels, Object.values(data.items))
        if (evaluation.level === 'none') {
          plans.push({
            config,
            category: config.category,
            status: 'unsupported',
            operations: [],
            warnings: evaluation.notes,
            reason: evaluation.notes[0] || 'Погодный эффект недоступен'
          })
        } else {
          plans.push({
            config,
            category: config.category,
            status: 'ready',
            operations: evaluation.operations,
            warnings: [],
            reason: 'Погодный эффект будет встроен в maps/dota.vpk из ресурсов установленной игры',
            weatherParticle: item.apply.weatherParticle
          })
        }
        continue
      }
      if (config.category === 'terrains') {
        const selection = config.selections[0]
        const item = selection ? data.items[selection.itemId] : null
        if (!selection || !item) {
          plans.push({ config, category: config.category, status: 'unsupported', operations: [], warnings: ['Предмет ландшафта отсутствует в текущей сборке игры'], reason: 'Ландшафт не найден в каталоге' })
        } else if (!item.apply.terrainWord) {
          plans.push({ config, category: config.category, status: 'unsupported', operations: [], warnings: [`${item.name}: в ресурсах игры не найден map_override`], reason: 'Ландшафт не содержит карты для установки' })
        } else {
          plans.push({
            config,
            category: config.category,
            status: 'ready',
            operations: [],
            warnings: [],
            reason: 'Ландшафт будет установлен как maps/dota.vpk в языковой папке',
            terrainWord: item.apply.terrainWord
          })
        }
        continue
      }
      if (!def.installable) {
        plans.push({
          config,
          category: config.category,
          status: 'unsupported',
          operations: [],
          warnings: [def.supportNote],
          reason: `Установка категории «${def.title}» пока не поддерживается`
        })
        continue
      }
      for (const selection of config.selections) {
        const item = data.items[selection.itemId]
        if (!item) {
          warnings.push(`Предмет «${selection.itemName}» отсутствует в текущей сборке игры`)
          skippedSelections.push(selection.itemId)
          continue
        }
        const ev = evaluateCategoryItemSupport(archive, config.category, item, data.unitModels, Object.values(data.items))
        if (ev.operations.length > 0) operations.push(...ev.operations)
        if (ev.level === 'none') {
          warnings.push(`${item.name}: ${ev.notes[0] || 'установка недоступна'}`)
          skippedSelections.push(selection.itemId)
        } else if (ev.level === 'partial') {
          warnings.push(`${item.name}: ${ev.notes.join('; ')}`)
        }
      }
      const categoryBodygroups = config.selections.flatMap((sel) => data.items[sel.itemId]?.apply.bodygroups || [])
      if (categoryBodygroups.length > 0) attachBodygroups(operations, categoryBodygroups, null, archive)
    }

    if (operations.length === 0) {
      plans.push({
        config,
        category: config.category,
        status: 'unsupported',
        operations: [],
        warnings,
        reason: warnings[0] || 'Нет операций, поддерживаемых файловой установкой'
      })
      continue
    }
    // Внутри одной конфигурации один целевой путь заменяем одним источником (первый вариант),
    // накапливая эффекты и вливаемые модели нескольких предметов одного слота/героя.
    // Модель предмета слота без стоковой модели (source === target, mergeModels) не должна
    // перекрывать замену тела героя (например, аркану Planetfall у Earthshaker): она вливается
    // уже в выбранное тело.
    const absorb = (into: SupportOperation, from: SupportOperation): void => {
      if (from.injectParticles?.length) {
        into.injectParticles = [...new Set([...(into.injectParticles || []), ...from.injectParticles])]
      }
      if (from.stripActivities?.length) {
        into.stripActivities = [...new Set([...(into.stripActivities || []), ...from.stripActivities])]
      }
      if (from.mergeModels?.length) {
        into.mergeModels = [...new Set([...(into.mergeModels || []), ...from.mergeModels])]
      }
      if (from.skin && from.skin > 0 && !(into.skin && into.skin > 0)) into.skin = from.skin
      if (from.bodygroups?.length) {
        into.bodygroups = [...(into.bodygroups || []), ...from.bodygroups.filter((b) => !into.bodygroups?.some((x) => x.model === b.model && x.group === b.group && x.value === b.value))]
      }
      if (from.hideModel) into.hideModel = true
      if (from.stripCloth) into.stripCloth = true
      if (from.renumberSequences) into.renumberSequences = true
      if (from.bakeIdlePose) into.bakeIdlePose = true
      if (from.poseFrom && !into.poseFrom) into.poseFrom = from.poseFrom
      if (from.overlayAnimations?.length) {
        into.overlayAnimations = [...new Set([...(into.overlayAnimations || []), ...from.overlayAnimations])]
      }
      if (from.particleChildren?.length) {
        into.particleChildren = [...new Set([...(into.particleChildren || []), ...from.particleChildren])]
      }
    }
    const uniqueOperations = new Map<string, SupportOperation>()
    for (const op of operations) {
      const existing = uniqueOperations.get(op.target)
      if (!existing) {
        uniqueOperations.set(op.target, op)
        continue
      }
      // A selected wearable's own model (primary) must win over another item's generic pathSwap
      // that targets the same stock slot path (e.g. QoP arcana's default shoulder/legs swap).
      if (op.primary && !existing.primary) {
        uniqueOperations.set(op.target, op)
        continue
      }
      if (existing.primary && !op.primary) continue
      const existingBaseMerge = existing.source === existing.target && !!existing.mergeModels?.length
      const opBaseMerge = op.source === op.target && !!op.mergeModels?.length
      const existingSelfCopy = existing.source === existing.target && !existingBaseMerge
      const opSelfCopy = op.source === op.target && !opBaseMerge
      if (existing.source === op.source) {
        absorb(existing, op)
      } else if (existingBaseMerge && !opBaseMerge) {
        // Аркана/замена тела идёт после предмета без стоковой модели: берём её модель как основу,
        // а накопленные вливаемые модели и эффекты сохраняем.
        existing.source = op.source
        absorb(existing, op)
      } else if (opBaseMerge && !existingBaseMerge) {
        absorb(existing, op)
      } else if (existingSelfCopy && !opSelfCopy) {
        // Копия стокового тела (skin/bodygroup/ambient-эффект) не должна перекрывать
        // полноценную замену тела арканой или персоной: замену берём как основу,
        // а накопленные skin/bodygroup/эффекты сохраняем.
        existing.source = op.source
        existing.kind = op.kind
        if (op.injectParticles?.length) {
          existing.injectParticles = [...new Set([...op.injectParticles, ...(existing.injectParticles || [])])]
        }
        if (op.stripActivities?.length) {
          existing.stripActivities = [...new Set([...op.stripActivities, ...(existing.stripActivities || [])])]
        }
        if (op.mergeModels?.length) {
          existing.mergeModels = [...new Set([...op.mergeModels, ...(existing.mergeModels || [])])]
        }
        if (op.skin && op.skin > 0) existing.skin = op.skin
        if (op.bodygroups?.length) {
          existing.bodygroups = [...op.bodygroups, ...(existing.bodygroups || []).filter((b) => !op.bodygroups!.some((x) => x.model === b.model && x.group === b.group))]
        }
        if (op.hideModel) existing.hideModel = true
        if (op.stripCloth) existing.stripCloth = true
        if (op.renumberSequences) existing.renumberSequences = true
        if (op.bakeIdlePose) existing.bakeIdlePose = true
        else delete existing.bakeIdlePose
        if (op.overlayAnimations?.length) {
          existing.overlayAnimations = [...new Set([...(existing.overlayAnimations || []), ...op.overlayAnimations])]
        }
      } else if (existingSelfCopy && opSelfCopy) {
        absorb(existing, op)
        if (op.skin && op.skin > 0 && !(existing.skin && existing.skin > 0)) existing.skin = op.skin
      }
    }
    const finalOperations = [...uniqueOperations.values()]
    const hasWarnings = warnings.length > 0 || skippedSelections.length > 0
    plans.push({
      config,
      category: config.category,
      status: hasWarnings ? 'partial' : 'ready',
      operations: finalOperations,
      warnings,
      reason: hasWarnings ? warnings[0] || 'Часть предметов не установлена' : 'Все выбранные ресурсы поддерживаются'
    })
  }

  // Конфликты: один и тот же стоковый путь заменяется разными источниками.
  const byTarget = new Map<string, Array<{ source: string; config: ConfigPlan; op: SupportOperation }>>()
  for (const plan of plans) {
    if (plan.status === 'unsupported') continue
    for (const op of plan.operations) {
      const list = byTarget.get(op.target) || []
      list.push({ source: op.source, config: plan, op })
      byTarget.set(op.target, list)
    }
  }
  // Замена частицы способности в папке её героя (particles/units/heroes/hero_windrunner/...)
  // принадлежит конфигурации этого героя. Другой герой (например, Rubick, крадущий Powershot)
  // может заменять тот же путь — тогда приоритет у владельца способности, а второй вариант
  // пропускается с предупреждением, чтобы обе конфигурации ставились в один пак.
  const heroConfigForToken = (token: string, list: Array<{ config: ConfigPlan }>): ConfigPlan[] => {
    const owners = new Set<ConfigPlan>()
    for (const x of list) {
      const plan = x.config
      if (plan.config.category !== 'heroes') continue
      const hero = data.heroes[plan.config.targetId]
      if (!hero) continue
      const key = (hero.key || '').toLowerCase().replace(/^npc_dota_hero_/, '')
      const model = (hero.model || '').toLowerCase().split('/').pop()?.replace(/\.vmdl$/, '') || ''
      const tokens = [hero.id.toLowerCase(), key, model].filter(Boolean)
      if (tokens.includes(token)) owners.add(plan)
    }
    return [...owners]
  }
  const conflicts: Array<{ target: string; owners: string[] }> = []
  for (const [target, list] of byTarget) {
    const distinct = new Set(list.map((x) => x.source))
    if (distinct.size <= 1) continue
    const ownerToken = /^particles\/units\/heroes\/hero_([a-z0-9_]+)\//i.exec(target)?.[1]?.toLowerCase() || ''
    const heroOwners = ownerToken && list.every((x) => x.op.kind === 'particle') && list.some((x) => x.op.kind === 'particle')
      ? heroConfigForToken(ownerToken, list)
      : []
    if (heroOwners.length === 1) {
      const winner = heroOwners[0]
      const winningOp = winner.operations.find((o) => o.target === target && o.kind === 'particle')
      if (winningOp) {
        for (const x of list) {
          if (x.config === winner) continue
          x.config.operations = x.config.operations.filter((o) => !(o.target === target && o.kind === 'particle' && o.source !== winningOp.source))
          x.config.warnings.push(
            `Частица ${target} не заменена: этот путь уже заменяет конфигурация «${winner.config.title}» (герой-владелец способности)`
          )
          if (x.config.status === 'ready') x.config.status = 'partial'
        }
        continue
      }
    }
    const owners = [...new Set(list.map((x) => x.config.config.title))]
    conflicts.push({ target, owners })
    for (const x of list) {
      x.config.status = 'conflict'
      x.config.warnings.push(`Конфликт: файл ${target} заменяется несколькими конфигурациями (${owners.join(', ')})`)
    }
  }

  const files: PlannedFile[] = []
  const seen = new Map<string, PlannedFile>()
  for (const plan of plans) {
    if (plan.status === 'unsupported' || plan.status === 'conflict') continue
    for (const op of plan.operations) {
      const existing = seen.get(op.target)
      if (existing) {
        if (existing.source !== op.source) continue // конфликт уже зафиксирован
        if (op.injectParticles?.length) {
          existing.injectParticles = [...new Set([...(existing.injectParticles || []), ...op.injectParticles])]
        }
        if (op.stripActivities?.length) {
          existing.stripActivities = [...new Set([...(existing.stripActivities || []), ...op.stripActivities])]
        }
        if (op.mergeModels?.length) {
          existing.mergeModels = [...new Set([...(existing.mergeModels || []), ...op.mergeModels])]
        }
        if (op.skin && op.skin > 0 && !(existing.skin && existing.skin > 0)) existing.skin = op.skin
        if (op.bodygroups?.length) {
          existing.bodygroups = [...(existing.bodygroups || []), ...op.bodygroups.filter((b) => !existing.bodygroups?.some((x) => x.model === b.model && x.group === b.group && x.value === b.value))]
        }
        if (op.hideModel) existing.hideModel = true
        if (op.stripCloth) existing.stripCloth = true
        if (op.renumberSequences) existing.renumberSequences = true
        if (op.bakeIdlePose) existing.bakeIdlePose = true
        if (op.poseFrom && !existing.poseFrom) existing.poseFrom = op.poseFrom
        if (op.overlayAnimations?.length) {
          existing.overlayAnimations = [...new Set([...(existing.overlayAnimations || []), ...op.overlayAnimations])]
        }
        continue
      }
      const file: PlannedFile = {
        target: op.target,
        source: op.source,
        kind: op.kind,
        configId: plan.config.id,
        configTitle: plan.config.title,
        ...(op.injectParticles?.length ? { injectParticles: [...op.injectParticles] } : {}),
        ...(op.stripActivities?.length ? { stripActivities: [...op.stripActivities] } : {}),
        ...(op.mergeModels?.length ? { mergeModels: [...op.mergeModels] } : {}),
        ...(op.skin && op.skin > 0 ? { skin: op.skin } : {}),
        ...(op.bodygroups?.length ? { bodygroups: [...op.bodygroups] } : {}),
        ...(op.hideModel ? { hideModel: true } : {}),
        ...(op.stripCloth ? { stripCloth: true } : {}),
        ...(op.renumberSequences ? { renumberSequences: true } : {}),
        ...(op.bakeIdlePose ? { bakeIdlePose: true } : {}),
        ...(op.poseFrom ? { poseFrom: op.poseFrom } : {}),
        ...(op.overlayAnimations?.length ? { overlayAnimations: [...op.overlayAnimations] } : {}),
        ...(op.snapshotPoseFrom ? { snapshotPoseFrom: op.snapshotPoseFrom } : {}),
        ...(op.snapshotHostModel ? { snapshotHostModel: op.snapshotHostModel } : {}),
        ...(op.particleChildren?.length ? { particleChildren: [...op.particleChildren] } : {})
      }
      seen.set(op.target, file)
      files.push(file)
    }
  }

  const errors: string[] = []
  for (const c of conflicts) {
    errors.push(`Конфликт ресурсов: ${c.target} заменяется разными предметами (${c.owners.join(' и ')}). Уберите одну из конфигураций из пака.`)
  }
  // Ландшафт всегда один: все террейны пишут один и тот же файл maps/dota.vpk.
  const terrainPlans = plans.filter((p) => p.terrainWord && (p.status === 'ready' || p.status === 'partial'))
  if (terrainPlans.length > 1) {
    const owners = terrainPlans.map((p) => p.config.title)
    for (const p of terrainPlans) {
      p.status = 'conflict'
      p.warnings.push(`Конфликт ландшафтов: в паке может быть только один ландшафт (${owners.join(', ')})`)
    }
    errors.push(`Конфликт ландшафтов: выберите только один из них (${owners.join(', ')}).`)
  }
  const weatherPlans = plans.filter((p) => p.weatherParticle && (p.status === 'ready' || p.status === 'partial'))
  if (weatherPlans.length > 1) {
    const owners = weatherPlans.map((p) => p.config.title)
    for (const p of weatherPlans) {
      p.status = 'conflict'
      p.warnings.push(`Конфликт погоды: одновременно можно установить только один эффект (${owners.join(', ')})`)
    }
    errors.push(`Конфликт погоды: выберите только один эффект (${owners.join(', ')}).`)
  }
  const warnings: string[] = []
  for (const plan of plans) {
    if (plan.status === 'partial') {
      for (const w of plan.warnings) warnings.push(`${plan.config.title}: ${w}`)
    } else if (plan.status === 'unsupported') {
      warnings.push(`${plan.config.title}: ${plan.reason} — конфигурация пропущена`)
    }
  }
  const supportedCount = plans.filter((p) => p.status === 'ready' || p.status === 'partial').length
  const unsupportedCount = plans.filter((p) => p.status === 'unsupported' || p.status === 'conflict').length
  return {
    plans, files, conflicts, errors, warnings, supportedCount, unsupportedCount,
    emblemParticles, emblemAttackParticles, soundSwaps, voiceCues,
    weatherParticle: weatherPlans[0]?.weatherParticle || null
  }
}

export function supportLabel(level: SupportLevel): string {
  return level === 'full' ? 'Поддерживается' : level === 'partial' ? 'Частично' : 'Не поддерживается'
}
