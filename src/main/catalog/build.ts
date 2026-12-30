import { parseKV1, kvObject, kvString, type KVObject, type KVValue } from '../game/kv1'
import { Localization, parseLocalization } from '../game/loc'
import type { VpkArchive } from '../game/vpk'
import { modelSkinMaterials } from '../game/model-skin'
import { WEATHER_PARTICLES } from '../game/weather'
import { CATEGORY_BY_ID } from '../../shared/categories'
import { ATTR_LABELS, RARITY_LABELS } from '../../shared/categories'
import type { Attr, CategoryId, CategoryMeta, ItemSummary, HeroSummary } from '../../shared/types'
import { itemImageUrl, heroImageUrl, heroIconUrl } from '../../shared/categories'
import type {
  BodygroupRule,
  CatalogCategoryData,
  CatalogData,
  CatalogHero,
  CatalogItem,
  CatalogSlot,
  CreatedParticle,
  CourierModelPath,
  EntitySwap,
  ItemApplySource,
  ParticleSwap
} from './types'
import { CATALOG_SCHEMA_VERSION } from './types'

export interface BuildProgress {
  (phase: string, message: string, percent: number): void
}

const PREFAB_LABELS: Record<string, string> = {
  wearable: 'Косметический предмет',
  courier: 'Курьер',
  ward: 'Вард',
  hud_skin: 'Скин интерфейса',
  cursor_pack: 'Набор курсоров',
  loading_screen: 'Экран загрузки',
  terrain: 'Ландшафт',
  music: 'Музыкальный пак',
  announcer: 'Комментатор',
  teleport_effect: 'Эффект телепортации',
  blink_effect: 'Эффект Blink',
  kill_effect: 'Эффект убийства',
  streak_effect: 'Эффект серии убийств',
  emblem: 'Эмблема',
  radianttowers: 'Башни Света',
  diretowers: 'Башни Тьмы',
  radiantcreeps: 'Крипы Света',
  direcreeps: 'Крипы Тьмы',
  radiantsiegecreeps: 'Катапульты Света',
  diresiegecreeps: 'Катапульты Тьмы',
  roshan: 'Рошан',
  tormentor: 'Терзатель',
  ancient: 'Древние',
  default_item: 'Стандартный предмет'
}

/** Косметика объектов карты: башни, крипы, Рошан, Терзатель и древние. */
const STRUCTURE_PREFABS = [
  'radianttowers', 'diretowers', 'radiantcreeps', 'direcreeps',
  'radiantsiegecreeps', 'diresiegecreeps', 'roshan', 'tormentor', 'ancient'
] as const
const STRUCTURE_PREFAB_SET = new Set<string>(STRUCTURE_PREFABS)

/** Стоковая частица, которую игра использует как пустой модификатор эффекта атаки. */
const ATTACK_MODIFIER_STOCK = 'particles/econ/attack/attack_modifier_empty.vpcf'

/** Unusual-варианты предметов с самоцветом Frostbloom (атрибут 826): Invoker — голова, Techies — пушка. */
export const UNUSUAL_NORTHERN_BLIGHT_ID = '12762-unusual-frostbloom'
export const UNUSUAL_POWDERSLED_CANNON_ID = '12834-unusual-frostbloom'
export const POWDERSLED_CANNON_AMBIENT = 'particles/econ/items/techies/techies_squad_penguins/techies_squad_penguins_weapon_ambient.vpcf'
export const FROSTBLOOM_PARTICLE = 'particles/econ/seasonal/seasonal_ambient_silver.vpcf'

/** Blade of Tears (Morphling, 6833) с самоцветом Trail of Burning Doom (атрибут 96): пламя и лавовый след. */
export const BLADE_OF_TEARS_BURNING_ID = '6833-trail-of-burning-doom'
export const TRAIL_OF_BURNING_DOOM_PARTICLE = 'particles/econ/courier/courier_trail_lava/courier_trail_lava.vpcf'

const SLOT_ORDER = [
  'head', 'body_head', 'hair', 'shoulder', 'neck', 'arms', 'gloves',
  'weapon', 'weapon2', 'offhand_weapon', 'offhand_weapon2', 'offhand', 'shield', 'back', 'belt', 'armor',
  'legs', 'mount', 'tail', 'wings', 'summon', 'ambient_effects', 'ability_ultimate', 'ability2', 'ability3',
  'ability4', 'ability1', 'voice', 'costume', 'shapeshift', 'hero_effigy', 'taunt', 'misc', 'hero_base', 'persona_selector'
]

const BASE_SLOT_LABELS: Record<string, string> = {
  persona_selector: 'Персонаж',
  hero_base: 'Базовый образ',
  head: 'Голова',
  body_head: 'Голова (базовая)',
  hair: 'Причёска',
  shoulder: 'Плечи',
  neck: 'Шея',
  arms: 'Руки',
  gloves: 'Перчатки',
  weapon: 'Оружие',
  weapon2: 'Оружие II',
  offhand_weapon: 'Второе оружие',
  offhand_weapon2: 'Второе оружие II',
  offhand: 'Левая рука',
  belt: 'Пояс',
  armor: 'Броня',
  back: 'Спина',
  legs: 'Ноги',
  mount: 'Средство передвижения',
  tail: 'Хвост',
  wings: 'Крылья',
  ambient_effects: 'Эффекты',
  voice: 'Голос',
  costume: 'Костюм',
  misc: 'Прочее',
  shapeshift: 'Форма',
  hero_effigy: 'Эффигия',
  summon: 'Призыв',
  ability1: 'Способность 1',
  ability2: 'Способность 2',
  ability3: 'Способность 3',
  ability4: 'Способность 4',
  ability_ultimate: 'Ультимейт',
  taunt: 'Насмешка'
}

const HERO_SUMMON_LABELS: Record<string, string> = {
  invoker: 'Forge Spirits',
  lone_druid: 'Spirit Bear',
  lycan: 'Wolves',
  beastmaster: 'Beast Companions',
  witch_doctor: 'Death Ward',
  shadow_shaman: 'Serpent Wards',
  visage: 'Familiars',
  enigma: 'Eidolons',
  warlock: 'Infernal',
  broodmother: 'Spiderlings',
  furion: 'Treants',
  meepo: 'Clones',
  arc_warden: 'Tempest Double',
  terrorblade: 'Reflections',
  phantom_lancer: 'Illusions',
  naga_siren: 'Mirror Image',
  chaos_knight: 'Phantoms',
  dark_seer: 'Wall of Replica',
  morphling: 'Hybrid',
  rubick: 'Spell Steal',
  doom: 'Infernal',
  elder_titan: 'Astral Spirit',
  earth_spirit: 'Remnants',
  brewmaster: 'Storm Brewlings',
  keeper_of_the_light: 'Spirit Form',
  death_prophet: 'Exorcism',
  leshrac: 'Diabolic Edict',
  venomancer: 'Plague Wards',
  templar_assassin: 'Psionic Traps',
  techies: 'Remote Mines',
  undying: 'Tombstone Zombies',
  winter_wyvern: 'Cursed Crown',
  ancient_apparition: 'Ice Vortex'
}

const HERO_UNIT_DEFAULTS: Record<string, string> = {
  invoker: 'npc_dota_invoker_forged_spirit',
  lone_druid: 'npc_dota_lone_druid_bear',
  lycan: 'npc_dota_lycan_wolf',
  visage: 'npc_dota_visage_familiar',
  shadow_shaman: 'npc_dota_shadow_shaman_ward',
  witch_doctor: 'npc_dota_witch_doctor_death_ward',
  beastmaster: 'npc_dota_beastmaster_boar',
  enigma: 'npc_dota_enigma_eidolon',
  warlock: 'npc_dota_warlock_golem',
  broodmother: 'npc_dota_broodmother_spiderling',
  furion: 'npc_dota_furion_treant'
}

/**
 * Полные модели арокан, которые движок подбирает по item_slot "hero_base" без явного пути в visuals.
 * Пути взяты из ресурсов установленной Dota 2; при сборке каталога каждый кандидат проверяется по индексу VPK.
 */
const ARCANA_MODEL_HINTS: Record<string, string[]> = {
  juggernaut: ['models/heroes/juggernaut/juggernaut_arcana.vmdl'],
  terrorblade: ['models/heroes/terrorblade/terrorblade_arcana.vmdl'],
  nevermore: ['models/heroes/shadow_fiend/shadow_fiend_arcana.vmdl'],
  crystal_maiden: ['models/heroes/crystal_maiden/crystal_maiden_arcana.vmdl'],
  pudge: ['models/items/pudge/arcana/pudge_arcana_base.vmdl'],
  earthshaker: ['models/items/earthshaker/earthshaker_arcana/earthshaker_arcana.vmdl'],
  windrunner: ['models/items/windrunner/windrunner_arcana/wr_arcana_base.vmdl'],
  faceless_void: ['models/items/faceless_void/faceless_void_arcana/faceless_void_arcana_base.vmdl'],
  razor: ['models/items/razor/razor_arcana/razor_arcana.vmdl'],
  ogre_magi: ['models/items/ogre_magi/ogre_arcana/ogre_magi_arcana.vmdl'],
  drow_ranger: ['models/items/drow/drow_arcana/drow_arcana.vmdl'],
  skywrath_mage: ['models/items/skywrath_mage/skywrath_arcana/skywrath_arcana.vmdl'],
  vengefulspirit: ['models/items/vengefulspirit/vengeful_spirit_arcana/vengeful_spirit_arcana.vmdl'],
  rubick: ['models/items/rubick/rubick_arcana/rubick_arcana_base.vmdl'],
  spectre: ['models/items/spectre/spectre_arcana/spectre_arcana_base.vmdl'],
  queenofpain: ['models/items/queenofpain/queenofpain_arcana/queenofpain_arcana.vmdl'],
  skeleton_king: ['models/items/wraith_king/arcana/wraith_king_arcana.vmdl'],
  wraith_king: ['models/items/wraith_king/arcana/wraith_king_arcana.vmdl'],
  monkey_king: ['models/items/monkey_king/monkey_king_arcana_head/mesh/monkey_king_arcana.vmdl']
}

const ATTACK_FX_RE = /(attack|projectile)/i
const PERSONA_RE = /_persona_(\d+)$/

function normalizeSlot(raw: string): string {
  return (raw || '').trim().toLowerCase()
}

function inferWeaponOrSlot(item: KVObject): string {
  const name = kvString(item.name).toLowerCase()
  const model = kvString(item.model_player).toLowerCase()
  if (name.includes('right arm') || model.includes('right_arm')) return 'arms'
  return 'weapon'
}

function splitPascal(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function capitalize(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1) : value
}

function extractApply(raw: KVObject): ItemApplySource {
  const visuals = kvObject(raw.visuals)
  let model: string | null = null
  const rawModel = kvString(raw.model_player).trim()
  if (rawModel && !/error\.vmdl$/i.test(rawModel)) model = rawModel
  if (!model && visuals) {
    const style0 = kvObject(kvObject(visuals.styles)?.['0'])
    const styleModel = kvString(style0?.model_player).trim()
    if (styleModel && !/error\.vmdl$/i.test(styleModel)) model = styleModel
  }
  // Какой стиль предмета выбран: тот, чья модель совпадает с model_player (или стиль 0,
  // если у предмета нет списка стилей). Модификаторы этого стиля (например, ambient
  // Heaven-Piercing Pauldrons со style=1) относятся к выбранной модели, а не к legacy-стилю 0.
  const normalizeModel = (value: string) => value.replace(/\\/g, '/').trim().toLowerCase().replace(/\.vmdl$/i, '').replace(/_c$/i, '')
  let selectedStyle = '0'
  if (visuals) {
    const styles = kvObject(visuals.styles)
    if (styles) {
      const target = normalizeModel(rawModel || kvString(kvObject(styles['0'])?.model_player))
      if (target) {
        for (const key of Object.keys(styles)) {
          if (!/^\d+$/.test(key)) continue
          const style = kvObject(styles[key])
          if (style && normalizeModel(kvString(style.model_player)) === target) {
            selectedStyle = key
            break
          }
        }
      }
    }
  }

  const particles: ParticleSwap[] = []
  const particleCombined: ParticleSwap[] = []
  const particleCreate: CreatedParticle[] = []
  const attackEffects: string[] = []
  const sounds: ParticleSwap[] = []
  const responseCriteria: Array<{ key: string; value: string }> = []
  const pictures: ParticleSwap[] = []
  const activities: string[] = []
  let arcanaLevel = 0
  const entitySwaps: EntitySwap[] = []
  const pathSwaps: ParticleSwap[] = []
  const formSwaps: ParticleSwap[] = []
  const snapshots: ParticleSwap[] = []
  const bodygroups: BodygroupRule[] = []
  const additionalModels: string[] = []
  let skin = 0
  let summon: ItemApplySource['summon'] = null
  let courierGround: string | null = null
  let courierFlying: string | null = null
  let courierGroundDire: string | null = null
  let courierFlyingDire: string | null = null
  const courierModelPaths: CourierModelPath[] = []
  let weatherParticle: string | null = null
  let persona = false
  let terrainWord: string | null = null
  const unsupported: string[] = []
  const modifierTypes: string[] = []
  if (visuals) {
    const keys = Object.keys(visuals)
      .filter((k) => /^asset_modifier\d*$/.test(k))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    for (const key of keys) {
      const value = visuals[key]
      // Повторяющиеся блоки "asset_modifier" разбираются как массив вариантов
      const variants: KVValue[] = Array.isArray(value) ? value : [value]
      for (const variant of variants) {
        const mod = kvObject(variant)
        if (!mod) continue
        const type = kvString(mod.type).toLowerCase()
        if (!type) continue
        const asset = kvString(mod.asset).trim()
        const modifier = kvString(mod.modifier).trim()
        // Keep paths from every courier style: the game can load a style-specific model path
        // even though the catalog's chosen courier look is style 0.
        if ((type === 'courier' || type === 'courier_flying') && /\.vmdl$/i.test(modifier)) {
          const entry: CourierModelPath = {
            path: modifier,
            kind: type === 'courier' ? 'ground' : 'flying',
            dire: asset.toLowerCase() === 'dire'
          }
          if (!courierModelPaths.some((p) => p.path.toLowerCase() === entry.path.toLowerCase()
            && p.kind === entry.kind && p.dire === entry.dire)) courierModelPaths.push(entry)
        }
        // Модификаторы без style и style 0 — общие/базовые; модификаторы выбранного стиля
        // предмета (например, style 1 для модели по умолчанию) тоже относятся к нашей модели.
        // Остальные альтернативные стили (style 2, …) не смешиваем: иначе один и тот же
        // стоковый путь заменялся бы разными файлами внутри одного предмета.
        const styleRaw = kvString(mod.style).trim()
        if (styleRaw !== '' && styleRaw !== '0' && styleRaw !== selectedStyle) continue
        modifierTypes.push(type)

        if (type === 'particle' || type === 'particle_clientside') {
          if (asset.startsWith('particles/') && modifier.startsWith('particles/')) {
            particles.push({ from: asset, to: modifier })
          } else {
            unsupported.push(type)
          }
        } else if (type === 'particle_create') {
          // Частица, которую игра создаёт на модели героя/предмета. В файловом моде её можно
          // прикрепить к модели через particle_cfg_list (см. model-particles.ts). Эффекты только
          // для экрана загрузки (spawn_in_loadout_only=1) и общие эффекты витрины
          // (npc_dota_loadout_generic) не берём.
          const loadoutOnly = kvString(mod.spawn_in_loadout_only).trim()
          if (loadoutOnly === '1') continue
          const rawAsset = kvString(mod.asset).trim().replace(/\\/g, '/')
          const rawModifier = kvString(mod.modifier).trim().replace(/\\/g, '/')
          let particlePath = ''
          let targetAsset = ''
          if (rawModifier && /^particles\/.+\.vpcf$/i.test(rawModifier)) {
            particlePath = rawModifier
            targetAsset = rawAsset
          } else if (rawAsset && /^particles\/.+\.vpcf$/i.test(rawAsset)) {
            // Встречается у предметов, где эффект уже лежит в ресурсах: asset — сама частица.
            particlePath = rawAsset
          }
          // Привязка к конкретной сущности/модели: герой, модель предмета/арканы, частица.
          // Общие сущности витрины и отряды/юниты без модели в паке пропускаем.
          const validTarget = !targetAsset
            || /^npc_dota_hero_/i.test(targetAsset)
            || /^models\//i.test(targetAsset)
            || /^particles\/.+\.vpcf$/i.test(targetAsset)
          if (particlePath && validTarget) {
            const requiredRaw = kvString(mod.required_arcana_level).trim()
            const requiredArcanaLevel = /^\d+$/.test(requiredRaw) ? Number.parseInt(requiredRaw, 10) : undefined
            if (!particleCreate.some((p) => p.path === particlePath && p.asset === targetAsset
              && p.requiredArcanaLevel === requiredArcanaLevel)) {
              particleCreate.push({
                path: particlePath,
                asset: targetAsset,
                ...(requiredArcanaLevel !== undefined ? { requiredArcanaLevel } : {})
              })
            }
          }
        } else if (type === 'bodygroup_visibility') {
          const group = modifier.trim().toLowerCase()
          const assetModel = asset.replace(/\\/g, '/')
          if (group && /\.vmdl$/i.test(assetModel)) {
            const value = Number.parseInt(kvString(mod.value, '0'), 10) || 0
            const rule = { model: assetModel, group, value }
            if (!bodygroups.some((b) => b.model === rule.model && b.group === rule.group && b.value === rule.value)) {
              bodygroups.push(rule)
            }
          }
        } else if (type === 'additional_wearable') {
          const extra = asset.replace(/\\/g, '/')
          if (/\.vmdl$/i.test(extra)) {
            if (!additionalModels.includes(extra)) additionalModels.push(extra)
          } else {
            unsupported.push(type)
          }
        } else if (type === 'model_skin') {
          const value = Number.parseInt(kvString(mod.skin, '0'), 10) || 0
          if (value > 0 && skin === 0) skin = value
        } else if (type === 'particle_snapshot') {
          const from = asset.replace(/\\/g, '/')
          const to = modifier.replace(/\\/g, '/')
          if (/\.vsnap$/i.test(from) && /\.vsnap$/i.test(to)) snapshots.push({ from, to })
          else if (from || to) unsupported.push(type)
        } else if (type === 'particle_combined') {
          // Парный эффект: при наличии двух предметов источник asset заменяется на modifier.
          if (/^particles\/.+\.vpcf$/i.test(asset) && /^particles\/.+\.vpcf$/i.test(modifier)) {
            particleCombined.push({ from: asset, to: modifier })
          }
        } else if (type === 'activity') {
          // Модификатор анимаций (arcana и т. п.): в игре его включает надетый предмет.
          // Для файловой подмены модели снимаем его с анимаций (см. model-anim.ts).
          if (modifier) activities.push(modifier)
        } else if (type === 'arcana_level') {
          const level = Number.parseInt(kvString(mod.level, '0'), 10) || 0
          if (level > arcanaLevel) arcanaLevel = level
        } else if (type === 'ability_icon' || type === 'icon_replacement_hero' || type === 'icon_replacement_hero_minimap') {
          // Иконка способности / портрет героя / иконка миникарты из ресурсов игры.
          const folders = type === 'ability_icon'
            ? ['spellicons']
            : type === 'icon_replacement_hero'
              ? ['heroes', 'heroes/selection']
              : ['heroes/icons']
          if (asset && modifier) {
            for (const folder of folders) {
              const clean = (name: string) => name.trim().toLowerCase().replace(/\\/g, '/').replace(/^\/+/, '')
              const to = `panorama/images/${folder}/${clean(asset)}_png.vtex_c`
              const from = `panorama/images/${folder}/${clean(modifier)}_png.vtex_c`
              if (!pictures.some((p) => p.from === from && p.to === to)) pictures.push({ from, to })
            }
          }
        } else if (type === 'entity_model' || type === 'entity_clientside_model') {
          if (asset && /\.vmdl$/i.test(modifier)) {
            entitySwaps.push({ asset, model: modifier })
            if (!summon && type === 'entity_model' && asset.startsWith('npc_dota_')) summon = { asset, model: modifier }
          } else {
            unsupported.push(type)
          }
        } else if (type === 'model') {
          if (/\.vmdl$/i.test(asset) && /\.vmdl$/i.test(modifier)) pathSwaps.push({ from: asset, to: modifier })
          else unsupported.push(type)
        } else if (type === 'hero_model_change') {
          if (/\.vmdl$/i.test(asset) && /\.vmdl$/i.test(modifier)) formSwaps.push({ from: asset, to: modifier })
          else unsupported.push(type)
        } else if (type === 'npc_material_override') {
          if (/\.vmat$/i.test(asset) && /\.vmat$/i.test(modifier)) pathSwaps.push({ from: asset, to: modifier })
          else unsupported.push(type)
        } else if (type === 'courier' || type === 'courier_flying') {
          if (/\.vmdl$/i.test(modifier)) {
            const dire = asset.toLowerCase() === 'dire'
            if (type === 'courier') {
              if (dire) {
                if (!courierGroundDire) courierGroundDire = modifier
              } else if (!courierGround) {
                courierGround = modifier
              }
            } else if (dire) {
              if (!courierFlyingDire) courierFlyingDire = modifier
            } else if (!courierFlying) {
              courierFlying = modifier
            }
          } else {
            unsupported.push(type)
          }
        } else if (type === 'persona') {
          persona = true
        } else if (type === 'map_override') {
          // Ландшафт: maps/dota.vmap → maps/dota_<word>.vmap; сам ландшафт ставится файлом maps/dota.vpk.
          const match = /^maps\/dota_([a-z0-9_]+)\.vmap$/i.exec(modifier)
          if (asset === 'maps/dota.vmap' && match) terrainWord = match[1].toLowerCase()
        } else if (type === 'weather') {
          const weatherType = Number.parseInt(kvString(mod.weather_type).trim(), 10)
          weatherParticle = WEATHER_PARTICLES[weatherType] || null
          if (!weatherParticle) unsupported.push(type)
        } else if (type === 'diretide_effect') {
          // Эмблемы Diretide задают эффект атаки через asset "emblem_attack_effect".
          // В файловом моде частица attack_modifier_* вешается дочерней к частице атаки
          // дальнобойных героев (ProjectileModel) и дополнительно кладётся под
          // attack_modifier_empty.vpcf.
          if (asset === 'emblem_attack_effect' && modifier.startsWith('particles/') && /\.vpcf$/i.test(modifier)) {
            particles.push({ from: ATTACK_MODIFIER_STOCK, to: modifier })
            if (!attackEffects.includes(modifier)) attackEffects.push(modifier)
          } else {
            unsupported.push('diretide_effect')
          }
        } else if (type === 'sound' || type === 'chatwheel') {
          // Звуковые события: стоковое событие (asset) должно играть событие предмета (modifier).
          if (asset && modifier && asset !== modifier) sounds.push({ from: asset, to: modifier })
        } else if (type === 'response_criteria') {
          // Критерий голосовых реплик (arcana, persona и т. п.); is_target относится не к владельцу.
          if (asset && kvString(mod.is_target).trim() !== '1') {
            responseCriteria.push({ key: modifier || 'customresponse', value: asset })
          }
        } else if (type === 'entity_scale') {
          // масштаб призыва/модели не переносится файловой заменой; считается необязательным
        } else {
          unsupported.push(type)
        }
      }
    }
  }
  if (skin === 0 && visuals) {
    const rootSkin = Number.parseInt(kvString(visuals.skin, '0'), 10) || 0
    if (rootSkin > 0) skin = rootSkin
  }
  return {
    model,
    summon,
    entitySwaps,
    pathSwaps,
    formSwaps,
    snapshots,
    particles,
    particleCombined,
    particleCreate,
    skin,
    bodygroups,
    additionalModels,
    attackEffects: [...new Set(attackEffects)],
    sounds,
    responseCriteria,
    pictures,
    activities: [...new Set(activities)],
    arcanaLevel,
    courierGround,
    courierFlying,
    courierGroundDire,
    courierFlyingDire,
    courierModelPaths,
    weatherParticle,
    persona,
    terrainWord,
    heroModelOverride: null,
    unsupportedTypes: [...new Set(unsupported)],
    modifierTypes
  }
}

function resolveUnitModel(units: KVObject, asset: string): string | null {
  for (const key of [asset, `${asset}1`, `${asset}_1`, `${asset}2`]) {
    const unit = kvObject(units[key])
    const model = kvString(unit?.Model).trim()
    if (model && !/development\/invisiblebox/i.test(model)) return model
  }
  for (const key of Object.keys(units)) {
    if (!key.startsWith(asset)) continue
    const unit = kvObject(units[key])
    const model = kvString(unit?.Model).trim()
    if (model && !/development\/invisiblebox/i.test(model)) return model
  }
  return null
}

function baseSlotKey(slot: string): { base: string; persona: boolean } {
  const m = PERSONA_RE.exec(slot)
  if (m) return { base: slot.slice(0, m.index), persona: true }
  return { base: slot, persona: false }
}

function slotLabelFor(heroId: string, slotId: string, defaultItemName: string, defaultType: string): string {
  const { base, persona } = baseSlotKey(slotId)
  let label: string
  if (base === 'summon') {
    label = HERO_SUMMON_LABELS[heroId] || (defaultType && defaultType !== 'Base' ? defaultType : 'Призыв')
  } else if (base === 'ability_ultimate') {
    if (/true form/i.test(defaultItemName)) label = 'True Form'
    else label = BASE_SLOT_LABELS[base]
  } else {
    label = BASE_SLOT_LABELS[base] || (defaultType && defaultType !== 'Base' ? defaultType : splitPascal(base))
  }
  return persona ? `${label} · Персонаж` : label
}

function slotSortKey(slotId: string): [number, number, string] {
  const { base, persona } = baseSlotKey(slotId)
  const idx = SLOT_ORDER.indexOf(base)
  return [persona ? 1 : 0, idx >= 0 ? idx : 900, slotId]
}

export interface BuildCatalogInput {
  archive: VpkArchive
  gameVersion: string
  stamp: string
  now?: number
  onProgress?: BuildProgress
}

/** Строит каталог героев, слотов, предметов и категорий из ресурсов установленной Dota 2. */
export function buildCatalog(input: BuildCatalogInput): CatalogData {
  const { archive, gameVersion, stamp } = input
  const progress = input.onProgress ?? (() => {})
  const now = input.now ?? Date.now()

  progress('localization', 'Чтение локализации Dota 2…', 8)
  const locLayers = [
    archive.readText('resource/localization/items_english.txt', 'utf8'),
    archive.readText('resource/localization/dota_english.txt', 'utf8'),
    archive.readText('resource/localization/items_russian.txt', 'utf8'),
    archive.readText('resource/localization/dota_russian.txt', 'utf8')
  ].filter((t): t is string => Boolean(t))
  const ru = archive.readText('resource/localization/items_russian.txt', 'utf8')
  const en = archive.readText('resource/localization/items_english.txt', 'utf8')
  const dotaRu = archive.readText('resource/localization/dota_russian.txt', 'utf8')
  const dotaEn = archive.readText('resource/localization/dota_english.txt', 'utf8')
  const loc = new Localization(
    [en, dotaEn, ru, dotaRu, ...locLayers]
      .filter((t): t is string => Boolean(t))
      .map((t) => parseLocalization(t))
  )

  progress('heroes', 'Разбор описаний героев…', 16)
  const heroFiles = archive.list().filter((e) => /^scripts\/npc\/heroes\/npc_dota_hero_[a-z0-9_]+\.txt$/.test(e.path) && !/_base\.txt$/.test(e.path))
  interface RawHero { id: string; key: string; heroId: number; name: string; model: string; variantModels: string[]; personaModel: string | null; roles: string[]; complexity: number; attr: Attr; order: number }
  const rawHeroes: RawHero[] = []
  for (const file of heroFiles) {
    const text = archive.readText(file.path, 'latin1')
    if (!text) continue
    const parsed = parseKV1(text)
    const root = kvObject(parsed.DOTAHeroes)
    if (!root) continue
    for (const [key, value] of Object.entries(root)) {
      if (!key.startsWith('npc_dota_hero_')) continue
      const h = kvObject(value)
      if (!h) continue
      const id = key.slice('npc_dota_hero_'.length)
      if (id === 'target_dummy' || id === 'base') continue
      const heroId = Number.parseInt(kvString(h.HeroID, '0'), 10)
      if (!heroId) continue
      const model = kvString(h.Model)
      if (!model) continue
      const variantModels: string[] = []
      for (let n = 0; n < 8; n++) {
        const value = kvString(h[n === 0 ? 'Model' : `Model${n}`]).trim()
        if (value && /\.vmdl$/i.test(value) && !/error\.vmdl$/i.test(value)) variantModels.push(value)
      }
      const rawAttr = kvString(h.AttributePrimary)
      const attr: Attr = rawAttr.includes('STRENGTH') ? 'str' : rawAttr.includes('AGILITY') ? 'agi' : rawAttr.includes('INTELLIGENCE') ? 'int' : 'all'
      const roleRaw = kvString(h.Role)
      const personaEntry = kvObject(kvObject(h.Persona)?.['1'] ?? undefined)
      const personaModelRaw = kvString(personaEntry?.Model).trim()
      const personaModel = personaModelRaw && !/error\.vmdl$/i.test(personaModelRaw) ? personaModelRaw : null
      rawHeroes.push({
        id,
        key,
        heroId,
        name: kvString(h.workshop_guide_name) || capitalize(id.replace(/_/g, ' ')),
        model,
        variantModels,
        personaModel,
        roles: roleRaw ? roleRaw.split(',').map((r) => r.trim()).filter(Boolean) : [],
        complexity: Math.min(3, Math.max(1, Number.parseInt(kvString(h.Complexity, '1'), 10) || 1)),
        attr,
        order: Number.parseInt(kvString(h.HeroOrderID, '9999'), 10) || 9999
      })
    }
  }
  rawHeroes.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))

  progress('items', 'Подготовка каталога предметов…', 24)
  const itemsText = archive.readText('scripts/items/items_game.txt', 'latin1')
  if (!itemsText) throw new Error('В установленной Dota 2 не найдены данные предметов')
  // preserveDuplicates критичен для visuals: у эмблем и других предметов несколько блоков "asset_modifier".
  const game = kvObject(parseKV1(itemsText, { preserveDuplicates: true }).items_game)
  if (!game) throw new Error('Не удалось прочитать данные предметов установленной Dota 2')
  const rawItems = kvObject(game.items) ?? {}
  const unitsText = archive.readText('scripts/npc/npc_units.txt', 'latin1')
  const unitsRoot = unitsText ? kvObject(parseKV1(unitsText).DOTAUnits) ?? {} : {}
  const unitModels: Record<string, string> = {}
  for (const [unitKey, unitValue] of Object.entries(unitsRoot)) {
    const unit = kvObject(unitValue)
    const unitModel = kvString(unit?.Model).trim()
    if (unitModel) unitModels[unitKey] = unitModel
  }
  // Варианты модели героя (Tiny: Model, Model1, Model2, Model3) игра выбирает как
  // npc_dota_hero_<id>_variant_<n> в entity_model предметов.
  for (const hero of rawHeroes) {
    for (let n = 0; n < hero.variantModels.length; n++) {
      unitModels[`npc_dota_hero_${hero.id}_variant_${n}`] = hero.variantModels[n]
    }
  }
  progress('items', 'Построение каталога предметов…', 42)

  const heroByKey = new Map<string, RawHero>()
  for (const hero of rawHeroes) heroByKey.set(hero.key, hero)

  const compiledModelPath = (p: string): string => (/\.vmdl$/i.test(p) ? p.replace(/\.vmdl$/i, '_c') : p)
  /** Полная модель арканы для героя: подсказки + путь рядом со стоковой моделью героя. */
  const arcanaModelFor = (hero: RawHero): string | null => {
    const dir = hero.model.replace(/\\/g, '/').split('/').slice(0, -1).join('/')
    const base = hero.model.replace(/\\/g, '/').split('/').pop()!.replace(/\.vmdl$/i, '')
    const candidates = [
      ...(ARCANA_MODEL_HINTS[hero.id] || []),
      `${dir}/${base}_arcana.vmdl`
    ]
    for (const candidate of candidates) {
      if (archive.has(compiledModelPath(candidate))) return candidate
    }
    return null
  }

  const catalogItems: Record<string, CatalogItem> = {}
  function ensureItem(id: string): CatalogItem | null {
    const existing = catalogItems[id]
    if (existing) return existing
    const raw = kvObject(rawItems[id])
    if (!raw) return null
    const prefab = kvString(raw.prefab)
    const fallbackName = kvString(raw.name) || `Item ${id}`
    const name = loc.resolve(kvString(raw.item_name), fallbackName) || fallbackName
    if (!name) return null
    const typeToken = kvString(raw.item_type_name)
    const typeResolved = loc.resolve(typeToken, '')
    let typeLabel = typeResolved
    if (!typeLabel) {
      const prefabKey = prefab === 'hud_skin' ? 'hud_skin' : prefab
      typeLabel = PREFAB_LABELS[prefabKey] || capitalize(splitPascal(prefab || 'wearable'))
    }
    if (typeLabel.startsWith('#')) typeLabel = typeLabel.slice(1)
    const rarity = (kvString(raw.item_rarity) || kvString(raw.item_quality) || 'common').toLowerCase()
    const rarityLabel = RARITY_LABELS[rarity] || capitalize(splitPascal(rarity))
    const rawDesc = loc.resolve(kvString(raw.item_description), '')
    let description = rawDesc
    if (!description || /^(default item|стандартный предмет)$/i.test(description)) {
      description = typeLabel || PREFAB_LABELS[prefab] || 'Косметический предмет Dota 2'
    }
    const imageInventory = kvString(raw.image_inventory).trim() || null
    const slot = normalizeSlot(kvString(raw.item_slot))
    const apply = extractApply(raw)
    if (rarity === 'arcana') {
      const used = kvObject(raw.used_by_heroes)
      const heroKey = used ? Object.keys(used)[0] : null
      const rawHero = heroKey ? heroByKey.get(heroKey) : null
      if (rawHero) apply.heroModelOverride = arcanaModelFor(rawHero)
    }
    const item: CatalogItem = {
      id,
      name,
      description: description.slice(0, 260),
      itemType: typeLabel,
      slot,
      prefab,
      rarity,
      rarityLabel,
      imageInventory,
      baseItem: kvString(raw.baseitem) === '1' || prefab === 'default_item',
      heroIds: [],
      apply
    }
    catalogItems[id] = item
    return item
  }

  progress('slots', 'Определение слотов героев по стандартным предметам…', 52)
  const heroSlots = new Map<string, Map<string, { defaultItemId: string; defaultItemName: string; defaultModel: string | null; defaultType: string; rawDefault: KVObject }>>()
  for (const hero of rawHeroes) heroSlots.set(hero.id, new Map())

  const itemIds = Object.keys(rawItems).sort((a, b) => Number(a) - Number(b))
  for (const id of itemIds) {
    const raw = kvObject(rawItems[id])
    if (!raw || kvString(raw.prefab) !== 'default_item') continue
    const used = kvObject(raw.used_by_heroes)
    if (!used) continue
    for (const heroKey of Object.keys(used)) {
      const hero = heroByKey.get(heroKey)
      if (!hero) continue
      const slots = heroSlots.get(hero.id)!
      let slot = normalizeSlot(kvString(raw.item_slot))
      if (!slot) slot = inferWeaponOrSlot(raw)
      if (slots.has(slot)) continue
      const item = ensureItem(id)
      if (!item) continue
      // Тип слота из item_type_name (например, «Рукотворные духи»)
      const typeResolved = loc.resolve(kvString(raw.item_type_name), '')
      slots.set(slot, {
        defaultItemId: id,
        defaultItemName: item.name,
        defaultModel: item.apply.model,
        defaultType: typeResolved,
        rawDefault: raw
      })
    }
  }

  const heroes: Record<string, CatalogHero> = {}
  for (const hero of rawHeroes) {
    const slotMap = heroSlots.get(hero.id)!
    const slots: CatalogSlot[] = []
    for (const [slotId, def] of slotMap) {
      const { base, persona } = baseSlotKey(slotId)
      let defaultUnitModel: string | null = null
      if (base === 'summon') {
        const defApply = extractApply(def.rawDefault)
        const asset = defApply.summon?.asset || HERO_UNIT_DEFAULTS[hero.id]
        if (asset) defaultUnitModel = resolveUnitModel(unitsRoot, asset)
      }
      slots.push({
        id: slotId,
        label: slotLabelFor(hero.id, slotId, def.defaultItemName, def.defaultType),
        icon: base,
        isPersona: persona,
        defaultItemId: def.defaultItemId,
        defaultItemName: def.defaultItemName,
        defaultModel: def.defaultModel,
        defaultUnitModel,
        itemIds: []
      })
    }
    slots.sort((a, b) => {
      const ka = slotSortKey(a.id)
      const kb = slotSortKey(b.id)
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2])
    })
    heroes[hero.id] = {
      id: hero.id,
      key: hero.key,
      heroId: hero.heroId,
      name: hero.name,
      model: hero.model,
      personaModel: hero.personaModel,
      roles: hero.roles,
      complexity: hero.complexity,
      attr: hero.attr,
      order: hero.order,
      slots
    }
  }

  progress('slots', 'Сопоставление косметики со слотами…', 62)
  for (const id of itemIds) {
    const raw = kvObject(rawItems[id])
    if (!raw || kvString(raw.prefab) !== 'wearable') continue
    const used = kvObject(raw.used_by_heroes)
    if (!used) continue
    let slot = normalizeSlot(kvString(raw.item_slot))
    // У оружия и части рук item_slot в items_game часто пустой — слот определяется по имени/модели.
    if (!slot) slot = inferWeaponOrSlot(raw)
    if (!slot) continue
    for (const heroKey of Object.keys(used)) {
      if (used[heroKey] !== '1') continue
      const rawHero = heroByKey.get(heroKey)
      if (!rawHero) continue
      const hero = heroes[rawHero.id]
      let heroSlot = hero.slots.find((s) => s.id === slot)
      if (!heroSlot) {
        const { base, persona } = baseSlotKey(slot)
        heroSlot = {
          id: slot,
          label: slotLabelFor(hero.id, slot, '', ''),
          icon: base,
          isPersona: persona,
          defaultItemId: '',
          defaultItemName: 'Стандартный предмет',
          defaultModel: null,
          defaultUnitModel: null,
          itemIds: []
        }
        hero.slots.push(heroSlot)
      }
      const item = ensureItem(id)
      if (!item) continue
      if (!item.heroIds.includes(rawHero.id)) item.heroIds.push(rawHero.id)
      if (!heroSlot.itemIds.includes(id)) heroSlot.itemIds.push(id)
    }
  }

  // Unusual-варианты с самоцветом Frostbloom: в игре это тот же предмет с атрибутом 826,
  // который добавляет ambient-частицу seasonal_ambient_silver. Собираем локальный вариант
  // из ресурсов установленной Dota 2: модель предмета + штатная частица самоцвета.
  const addUnusualFrostbloom = (
    baseId: string,
    variantId: string,
    variantName: string,
    baseName: string,
    heroKey: string,
    slotId: string
  ): void => {
    const base = catalogItems[baseId]
    const hero = heroes[heroKey]
    const slot = hero?.slots.find((s) => s.id === slotId)
    if (!base || !hero || !slot) return
    if (base.prefab !== 'wearable' || !base.heroIds.includes(heroKey) || !slot.itemIds.includes(baseId)) return
    if (!base.apply.model || !archive.has(compiledPathFor(base.apply.model))) return
    if (!archive.has(compiledPathFor(FROSTBLOOM_PARTICLE)) || catalogItems[variantId]) return
    catalogItems[variantId] = {
      ...base,
      id: variantId,
      name: variantName,
      description: `${baseName} с эффектом самоцвета Frostbloom (Unusual Effect Gem).`,
      rarity: 'unusual',
      rarityLabel: 'Unusual',
      baseItem: false,
      heroIds: [heroKey],
      apply: {
        ...base.apply,
        particleCreate: [
          ...base.apply.particleCreate,
          { path: FROSTBLOOM_PARTICLE, asset: '' }
        ]
      }
    }
    slot.itemIds.push(variantId)
  }

  // Invoker: голова Northern Blight Style (12762) с самоцветом Frostbloom.
  addUnusualFrostbloom('12762', UNUSUAL_NORTHERN_BLIGHT_ID, 'Unusual Northern Blight Style — Frostbloom', 'Northern Blight Style', 'invoker', 'head')
  // Techies: пушка Powdersled Rookery Cannon (12834) с самоцветом Frostbloom.
  addUnusualFrostbloom('12834', UNUSUAL_POWDERSLED_CANNON_ID, 'Unusual Powdersled Rookery Cannon — Frostbloom', 'Powdersled Rookery Cannon', 'techies', 'weapon')

  // Blade of Tears (Morphling, 6833) с эффектом самоцвета Trail of Burning Doom (атрибут 96):
  // в игре это тот же предмет с частицей courier_trail_lava — пламя и лавовый след при движении.
  // Добавляем как отдельные «горящие» клинки, не меняя обычный Blade of Tears.
  const bladeBase = catalogItems['6833']
  const morphling = heroes.morphling
  const morphArms = morphling?.slots.find((s) => s.id === 'arms')
  if (
    bladeBase && morphling && morphArms && !catalogItems[BLADE_OF_TEARS_BURNING_ID]
    && bladeBase.prefab === 'wearable' && bladeBase.heroIds.includes('morphling')
    && morphArms.itemIds.includes('6833') && bladeBase.apply.model
    && archive.has(compiledPathFor(bladeBase.apply.model))
    && archive.has(compiledPathFor(TRAIL_OF_BURNING_DOOM_PARTICLE))
  ) {
    catalogItems[BLADE_OF_TEARS_BURNING_ID] = {
      ...bladeBase,
      id: BLADE_OF_TEARS_BURNING_ID,
      name: 'Blade of Tears — Trail of Burning Doom',
      description: 'Blade of Tears с эффектом самоцвета Trail of Burning Doom (Ethereal Gem), как у «Autographed Blade of Tears»: клинки охвачены пламенем, а за героем остаётся лавовый след.',
      baseItem: false,
      heroIds: ['morphling'],
      apply: {
        ...bladeBase.apply,
        particleCreate: [
          ...bladeBase.apply.particleCreate.filter((p) => p.path !== TRAIL_OF_BURNING_DOOM_PARTICLE),
          { path: TRAIL_OF_BURNING_DOOM_PARTICLE, asset: '' }
        ]
      }
    }
    morphArms.itemIds.push(BLADE_OF_TEARS_BURNING_ID)
  }

  for (const hero of Object.values(heroes)) {
    hero.slots.sort((a, b) => {
      const ka = slotSortKey(a.id)
      const kb = slotSortKey(b.id)
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2])
    })
    for (const slot of hero.slots) {
      slot.itemIds.sort((a, b) => {
        const na = Number.parseInt(a, 10)
        const nb = Number.parseInt(b, 10)
        const validA = Number.isFinite(na)
        const validB = Number.isFinite(nb)
        if (validA && validB && na !== nb) return na - nb
        if (validA !== validB) return validA ? -1 : 1
        return a.localeCompare(b)
      })
    }
  }

  progress('items', 'Сборка категорий косметики…', 74)
  const categoryItemIds: Record<CategoryId, string[]> = {
    heroes: [],
    'attack-effects': [],
    'other-effects': [],
    weather: [],
    structures: [],
    couriers: [],
    wards: [],
    terrains: []
  }
  const pushCategory = (cat: CategoryId, id: string): void => {
    if (!categoryItemIds[cat].includes(id)) categoryItemIds[cat].push(id)
  }
  const prefabsByCategory: Partial<Record<CategoryId, string[]>> = {
    'other-effects': ['teleport_effect', 'blink_effect', 'kill_effect'],
    structures: [...STRUCTURE_PREFABS],
    couriers: ['courier'],
    wards: ['ward'],
    terrains: ['terrain']
  }
  for (const [cat, prefabs] of Object.entries(prefabsByCategory) as Array<[CategoryId, string[]]>) {
    for (const id of itemIds) {
      const raw = kvObject(rawItems[id])
      if (!raw) continue
      if (!prefabs.includes(kvString(raw.prefab))) continue
      if (kvString(raw.baseitem) === '1') continue
      const item = ensureItem(id)
      if (!item) continue
      pushCategory(cat, id)
    }
  }
  // «Эффекты атак» — только эмблемы и их эффект атаки (замена attack_modifier_empty).
  // Эффекты атак героев остаются в карточках самих предметов героев, постройки — в «Постройках».
  for (const id of itemIds) {
    const raw = kvObject(rawItems[id])
    if (!raw) continue
    if (kvString(raw.prefab) !== 'emblem') continue
    const apply = extractApply(raw)
    if (!apply.particles.some((p) => p.from === ATTACK_MODIFIER_STOCK)) continue
    ensureItem(id)
    pushCategory('attack-effects', id)
  }
  for (const id of itemIds) {
    const raw = kvObject(rawItems[id])
    if (!raw || kvString(raw.baseitem) === '1' || kvString(raw.item_slot).toLowerCase() !== 'weather') continue
    const item = ensureItem(id)
    if (item?.apply.weatherParticle) pushCategory('weather', id)
  }

  // В каталоге остаётся только то, что реально устанавливается файлами в текущей сборке игры.
  // Это гарантирует: любой показанный предмет можно добавить в пак и загрузить в Dota 2.
  progress('items', 'Проверка файловой устанавливаемости предметов…', 86)
  for (const hero of Object.values(heroes)) {
    for (const slot of hero.slots) {
      slot.itemIds = slot.itemIds.filter((id) => {
        const it = catalogItems[id]
        return Boolean(it && evaluateHeroItemSupport(archive, hero, slot, it, unitModels).operations.length > 0)
      })
    }
    hero.slots = hero.slots.filter((s) => s.itemIds.length > 0)
  }
  for (const id of Object.keys(CATEGORY_BY_ID) as CategoryId[]) {
    if (id === 'heroes') continue
    categoryItemIds[id] = categoryItemIds[id].filter((itemId) => {
      const it = catalogItems[itemId]
      if (!it) return false
      if (id === 'terrains') return Boolean(it.apply.terrainWord)
      return evaluateCategoryItemSupport(archive, id, it, unitModels, Object.values(catalogItems)).operations.length > 0
    })
  }

  const makeMeta = (id: CategoryId): CategoryMeta => {
    const def = CATEGORY_BY_ID[id]
    return {
      id,
      title: def.title,
      tagline: def.tagline,
      description: def.description,
      icon: def.icon,
      count: id === 'heroes' ? rawHeroes.length : categoryItemIds[id].length,
      installable: def.installable,
      supportNote: def.supportNote,
      accent: def.accent
    }
  }
  const categories = {} as Record<CategoryId, CatalogCategoryData>
  for (const id of Object.keys(CATEGORY_BY_ID) as CategoryId[]) {
    const meta = makeMeta(id)
    categoryItemIds[id].sort((a, b) => (catalogItems[a]?.name || '').localeCompare(catalogItems[b]?.name || '', 'ru'))
    categories[id] = { meta, itemIds: categoryItemIds[id] }
  }

  progress('save', 'Сохранение каталога…', 92)
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    builtAt: now,
    gameVersion,
    stamp,
    indexHash: archive.indexHash,
    heroes,
    heroOrder: rawHeroes.map((h) => h.id),
    items: catalogItems,
    unitModels,
    categories
  }
}

/* ---------- Проекции для интерфейса ---------- */

export function heroSummaryFrom(hero: CatalogHero): HeroSummary {
  return {
    id: hero.id,
    key: hero.key,
    heroId: hero.heroId,
    name: hero.name,
    model: hero.model,
    roles: hero.roles,
    complexity: hero.complexity,
    attr: hero.attr,
    attrLabel: ATTR_LABELS[hero.attr],
    imageUrl: heroImageUrl(hero.id),
    iconUrl: heroIconUrl(hero.id)
  }
}

export function itemExistsInGame(archive: { has(p: string): boolean }, path: string): boolean {
  return archive.has(path)
}

export function compiledPathFor(assetPath: string): string {
  const normalized = assetPath.trim().replace(/\\/g, '/')
  if (/_c$/i.test(normalized)) return normalized
  return /\.(vmdl|vpcf|vmat|vtex|vsnap)$/i.test(normalized) ? `${normalized}_c` : normalized
}

export interface SupportOperation {
  target: string
  source: string
  kind: 'model' | 'particle' | 'image' | 'snapshot'
  /** частицы particle_create, которые нужно прикрепить к записываемой модели (particle_cfg_list) */
  injectParticles?: string[]
  /** модификаторы activity, которые нужно снять с анимаций модели (ANIM/ASEQ) */
  stripActivities?: string[]
  /** модели, вливаемые в модель-цель (дополнительные модели предмета и слоты без стоковой модели) */
  mergeModels?: string[]
  /** выбранный набор материалов записываемой модели (model_skin) */
  skin?: number
  /** правила видимости частей записываемой модели (bodygroup_visibility) */
  bodygroups?: BodygroupRule[]
  /** заменить модель-цель на стоковую без мешей (модель предмета уже влита в тело героя) */
  hideModel?: boolean
  /** снять симуляцию ткани (m_pFeModel): иначе кости воротника/плаща растягиваются при беге */
  stripCloth?: boolean
  /** перенумеровать последовательности модели под стоковую модель-цель (например, тело Io) */
  renumberSequences?: boolean
  /** вписать в rest-позу скелета позу первого кадра idle-анимации для костей, которых нет в теле героя */
  bakeIdlePose?: boolean
  /** Модели-предметы, анимации уникальных костей которых переносятся в модель тела (ANIM/AGRP/скелет) */
  overlayAnimations?: string[]
  /** Собственная модель выбранного предмета слота сильнее общих pathSwap-замен других предметов */
  primary?: boolean
  /** Модель-источник idle-позы (refit-версия) для старой модели предмета */
  poseFrom?: string
  /** Слот получил современную refit-модель через pathSwap другого предмета (QoP) */
  fromModernSwap?: boolean
  snapshotPoseFrom?: string
  snapshotHostModel?: string
  /** Additional child particle systems appended to this particle file */
  particleChildren?: string[]
}

export interface SupportEvaluation {
  level: 'full' | 'partial' | 'none'
  operations: SupportOperation[]
  notes: string[]
}

const COURIER_STOCK_GROUND = 'models/props_gameplay/donkey.vmdl'
const COURIER_STOCK_GROUND_DIRE = 'models/props_gameplay/donkey_dire.vmdl'
const COURIER_STOCK_FLYING = 'models/props_gameplay/donkey_wings.vmdl'
const COURIER_STOCK_FLYING_DIRE = 'models/props_gameplay/donkey_dire_wings.vmdl'

/** Стоковая модель сущности из npc_units: точное имя, затем npc_<asset>1 / _upgraded и похожие. */
export function resolveUnitModelFromMap(unitModels: Record<string, string>, asset: string): string | null {
  if (!asset) return null
  const base = asset.replace(/_\d+$/, '')
  const candidates = new Set([asset, `${asset}1`, `${asset}_1`, `${asset}2`])
  if (base !== asset) {
    for (const key of [base, `${base}1`, `${base}_1`, `${base}2`, `${base}_upgraded`, `${base}_upgraded1`]) candidates.add(key)
  }
  for (const key of candidates) {
    const model = unitModels[key]
    if (model && !/invisiblebox/i.test(model)) return model
  }
  for (const key of Object.keys(unitModels)) {
    if (!key.startsWith(asset) && !key.startsWith(base)) continue
    const model = unitModels[key]
    if (model && !/invisiblebox/i.test(model)) return model
  }
  return null
}

const UNSUPPORTED_LABELS: Record<string, string> = {
  particle_create: 'дополнительный эффект создаётся игрой (particle_create)',
  activity: 'меняет анимации (activity)',
  sound: 'меняет звуки (sound)',
  sound_clientside: 'меняет звуки (sound_clientside)',
  ability_icon: 'меняет иконки способностей (ability_icon)',
  icon_replacement_hero: 'меняет портрет героя',
  icon_replacement_hero_minimap: 'меняет иконку на миникарте',
  particle_snapshot: 'использует снимок частиц (particle_snapshot)',
  particle_combined: 'составная частица (particle_combined)',
  bodygroup_visibility: 'скрывает части модели (bodygroup_visibility)',
  additional_wearable: 'дополнительная модель предмета (additional_wearable)',
  model_skin: 'альтернативный скин материала (model_skin)',
  hero_model_change: 'меняет модель героя',
  portrait_game: 'меняет портрет в меню (portrait_game)',
  entity_scale: 'масштаб модели (entity_scale)',
  mvp_map_override: 'меняет сцену MVP (mvp_map_override)',
  arcana_level: 'уровни арканы (arcana_level)',
  response_criteria: 'реплики героя (response_criteria)',
  chatwheel: 'фразы колеса чата (chatwheel)',
  default_idle_expression: 'меняет анимацию ожидания',
  buff_modifier: 'модификатор эффекта (buff_modifier)',
  particle_control_point: 'управляет точками частиц',
  particle_snapshot2: 'снимок частиц'
}

export function unsupportedNote(types: string[], limit = 3): string | null {
  const unique = [...new Set(types)]
  if (unique.length === 0) return null
  const labels = unique.slice(0, limit).map((t) => UNSUPPORTED_LABELS[t] || t)
  return `Не переносится файлами: ${labels.join(', ')}${unique.length > limit ? '…' : ''}`
}

/** Оценивает файловые операции для предмета героя в конкретном слоте (включая арканы, персоны и призывы). */
export function evaluateHeroItemSupport(
  archive: { has(p: string): boolean },
  hero: CatalogHero,
  slot: CatalogSlot,
  item: CatalogItem,
  unitModels: Record<string, string> = {}
): SupportEvaluation {
  const operations: SupportOperation[] = []
  const primaryOps: SupportOperation[] = []
  const notes: string[] = []
  const apply = item.apply
  const { base } = baseSlotKey(slot.id)
  let missing = 0

  const addOp = (targetRaw: string, sourceRaw: string, kind: SupportOperation['kind']): SupportOperation | null => {
    const target = compiledPathFor(targetRaw)
    const source = compiledPathFor(sourceRaw)
    if (!target || !source || !archive.has(source) || !archive.has(target)) {
      missing++
      return null
    }
    if (operations.some((op) => op.target === target && op.source === source)) return null
    const op: SupportOperation = { target, source, kind }
    operations.push(op)
    return op
  }

  // 1. Основная модель предмета заменяет стоковую модель слота.
  if (apply.model && slot.defaultModel) {
    if (item.id === '7979') {
      // Dark Artistry Cape: материал использует hero-shader (F_DIFFUSE_WARP/F_CLOAK), который
      // теряется при объединении модели движком, а собственная сетка плаща ломается. Поэтому
      // вливаем модель плаща прямо в тело Invoker (сохраняя её материал и кости плаща),
      // а стоковую модель слота прячем (без мешей) — иначе будет два плаща.
      const heroTarget = compiledPathFor(hero.model)
      let heroOp = operations.find((o) => o.target === heroTarget && o.kind === 'model')
      if (!heroOp) {
        heroOp = addOp(hero.model, hero.model, 'model') ?? undefined
      }
      if (heroOp) {
        heroOp.mergeModels = [...new Set([...(heroOp.mergeModels || []), compiledPathFor(apply.model)])]
        primaryOps.push(heroOp)
      }
      const slotOp = addOp(slot.defaultModel, slot.defaultModel, 'model')
      if (slotOp) slotOp.hideModel = true
    } else {
      const op = addOp(slot.defaultModel, apply.model, 'model')
      if (op) {
        // Модель с собственными idle-анимациями (например, плечи Wraithbinder с гарпиями):
        // под стоковым путём её уникальные кости должны стоять в позе idle, а не в bind-позе.
        if (compiledPathFor(apply.model) !== compiledPathFor(slot.defaultModel)) op.bakeIdlePose = true
        primaryOps.push(op)
      }
    }
  } else if (apply.model && (base === 'hero_base' || base === 'persona_selector')) {
    // У слота нет собственной стоковой модели (база/персона): модель предмета заменяет модель героя.
    const op = addOp(hero.model, apply.model, 'model')
    if (op) primaryOps.push(op)
  } else if (apply.model && !slot.defaultModel) {
    // У слота нет стоковой модели. У Io (wisp) предметы головы — это полная замена тела
    // (аркана «Benevolent Companion» и другие скины): ставим модель под путь тела героя и
    // перенумеровываем её последовательности под стоковую модель wisp, потому что сервер
    // присылает номера анимаций стокового тела.
    const itemModel = compiledPathFor(apply.model)
    if (itemModel && archive.has(itemModel)) {
      const heroTarget = compiledPathFor(hero.model)
      const isWispBody = hero.id === 'wisp' || hero.key === 'npc_dota_hero_wisp' || /\/wisp\.vmdl$/i.test(hero.model)
      if (isWispBody) {
        const op = addOp(hero.model, apply.model, 'model')
        if (op) {
          op.renumberSequences = true
          primaryOps.push(op)
        } else missing++
      } else {
        let op = operations.find((o) => o.target === heroTarget && o.kind === 'model')
        if (!op) {
          op = addOp(hero.model, hero.model, 'model') ?? undefined
        }
        if (op) {
          op.mergeModels = [...new Set([...(op.mergeModels || []), itemModel])]
          primaryOps.push(op)
        } else missing++
      }
    } else missing++
  }

  // 1c. Heaven-Piercing Pauldrons (5156): модель несёт симуляцию ткани из 21 узла
  // (HeavenPiercingPauldronsCollar/Cape). Под стоковым путём плеча её кости растягиваются
  // при беге героя, поэтому снимаем m_pFeModel — воротник/плащ висят на костях неподвижно.
  if (item.id === '5156') {
    for (const op of primaryOps) {
      if (op.kind === 'model') op.stripCloth = true
    }
  }

  // 2. Персона: модель персоны из файла героя (или entity_model) заменяет базовую модель героя.
  if (apply.persona || base === 'persona_selector') {
    const personaModel = apply.summon?.model || hero.personaModel || apply.model
    if (personaModel) {
      const op = addOp(hero.model, personaModel, 'model')
      if (op) primaryOps.push(op)
    } else notes.push('Для персоны не найдена модель в resources героя')
  }

  // 3. Арканы: полная модель героя (эвристика по ресурсам установленной игры).
  if (apply.heroModelOverride) {
    const op = addOp(hero.model, apply.heroModelOverride, 'model')
    if (op) primaryOps.push(op)
  }

  // 3b. Blades of Voth Domosh — аркана-оружие Legion Commander без общей модели тела.
  if (item.id === '5810') {
    const weapon = hero.slots.find((s) => s.id === 'weapon')?.defaultModel
    const offhand = hero.slots.find((s) => s.id === 'offhand_weapon')?.defaultModel
    if (weapon) addOp(weapon, 'models/items/legion_commander/voth_domosh/voth_domosh_polearm.vmdl', 'model')
    if (offhand) addOp(offhand, 'models/items/legion_commander/voth_domosh/voth_domosh_sword.vmdl', 'model')
  }

  // 4. Замены сущностей: призывы, герой-сущность (Zeus/PA/Nyx), варианты моделей и модели-цели.
  for (const swap of apply.entitySwaps) {
    let target: string | null = null
    if (swap.asset === hero.key) target = hero.model
    else if (/\.vmdl$/i.test(swap.asset)) target = swap.asset
    else target = resolveUnitModelFromMap(unitModels, swap.asset)
    if (target) {
      const op = addOp(target, swap.model, 'model')
      if (op) {
        // Модель героя/призыва/юнита получает номера последовательностей из стоковой модели на сервере.
        if (op.target !== op.source) op.renumberSequences = true
        if (swap.asset === hero.key || compiledPathFor(target) === compiledPathFor(hero.model)) primaryOps.push(op)
      }
    } else missing++
  }

  // 5. Прямые файловые замены моделей и материалов из visuals.
  for (const swap of apply.pathSwaps) addOp(swap.from, swap.to, 'model')

  // 5a. Смена формы героя (hero_model_change): голем Undying, демон Terrorblade, дракон Dragon Knight.
  // Форму, как и тело героя, анимирует сервер по номерам стоковой модели, поэтому перенумеровываем.
  for (const swap of apply.formSwaps || []) {
    const op = addOp(swap.from, swap.to, 'model')
    if (op && op.target !== op.source) op.renumberSequences = true
  }

  // 5a. Снимки частиц (particle_snapshot): компилированный .vsnap_c предмета под стоковый путь.
  for (const swap of apply.snapshots) addOp(swap.from, swap.to, 'snapshot')

  // 6. Прямые замены частиц (включая particle_clientside). Shared gameplay/item/status
  // effects live outside the hero and would leak onto every other hero in the pack (Earthshaker's
  // arcana `generic_stunned` made Techies' Blast Off stun show his effect), so leave them alone.
  const sharedParticlePrefixes = [
    'particles/generic_gameplay/',
    'particles/items_fx/',
    'particles/items2_fx/',
    'particles/status_fx/',
    'particles/msg_fx/',
    'particles/ability_modifier_placeholder/',
    'particles/base_attacks/',
    'particles/radiant_fx/',
    'particles/dire_fx/',
    'particles/siege_fx/'
  ]
  const isSharedParticle = (p: string): boolean => {
    const lower = p.replace(/\\/g, '/').toLowerCase()
    return sharedParticlePrefixes.some((prefix) => lower.startsWith(prefix))
  }
  for (const swap of apply.particles) {
    if (isSharedParticle(swap.from)) continue
    addOp(swap.from, swap.to, 'particle')
  }

  // 6a. Иконки способностей, портреты и иконки миникарты.
  for (const picture of apply.pictures) addOp(picture.to, picture.from, 'image')

  // 6b. Модификаторы анимаций activity снимаем с модели, которая встаёт под путь героя.
  const heroModelTarget = compiledPathFor(hero.model)
  if (apply.activities.length > 0) {
    for (const op of primaryOps) {
      if (op.target === heroModelTarget) {
        op.stripActivities = [...new Set([...(op.stripActivities || []), ...apply.activities])]
      }
    }
  }

  // 6b2. Выбранный набор материалов (model_skin) и дополнительные модели предмета
  // (additional_wearable) применяем к модели предмета/героя, которая пишется в пак.
  const primaryModels = primaryOps.filter((op) => op.kind === 'model')
  const heroOp = operations.find((op) => op.kind === 'model' && op.target === heroModelTarget)
  const itemOp = primaryModels.find((op) => op !== heroOp)
    || primaryModels.find((op) => op.source !== heroModelTarget)
    || primaryModels[0]
  if (itemOp) {
    if (apply.additionalModels.length > 0) {
      const available: string[] = []
      for (const extra of apply.additionalModels) {
        const compiled = compiledPathFor(extra)
        if (archive.has(compiled)) available.push(compiled)
        else missing++
      }
      if (available.length > 0) {
        itemOp.mergeModels = [...new Set([...(itemOp.mergeModels || []), ...available])]
      }
    }
  }
  // model_skin: обычно набор материалов меняет саму модель предмета (шлем, плащ, аркана).
  // Но у части предметов (аркана-причёска Lina, костюмы Diretide, отдельные сеты) набор
  // задаёт материал тела героя — тогда skin применяется к копии стоковой модели героя.
  if (apply.skin > 0) {
    const readModel = (p: string): Buffer | null => {
      const reader = archive as unknown as { read?: (path: string) => Buffer | null }
      return typeof reader.read === 'function' ? reader.read(p) : null
    }
    const itemHasSkin = itemOp ? modelSkinMaterials(readModel(itemOp.source), apply.skin).size > 0 : false
    if (itemOp && itemHasSkin) {
      if (!(itemOp.skin && itemOp.skin > 0)) itemOp.skin = apply.skin
    } else {
      const heroBytes = readModel(heroModelTarget)
      const heroHasSkin = heroBytes ? modelSkinMaterials(heroBytes, apply.skin).size > 0 : false
      if (heroHasSkin) {
        // Если тело героя уже заменяется (аркана/персона), skin относится к его модели,
        // только когда сама эта модель умеет набор; иначе оставляем skin на модели предмета.
        if (heroOp && heroOp.source === heroModelTarget) {
          if (!(heroOp.skin && heroOp.skin > 0)) heroOp.skin = apply.skin
        } else if (!heroOp) {
          const created = addOp(hero.model, hero.model, 'model')
          if (created) {
            if (!(created.skin && created.skin > 0)) created.skin = apply.skin
            if (itemOp) itemOp.skin = 0
          } else if (itemOp && !(itemOp.skin && itemOp.skin > 0)) {
            itemOp.skin = apply.skin
          }
        } else if (itemOp && !(itemOp.skin && itemOp.skin > 0)) {
          // Тело заменено другой моделью (например, арканой) — применяем skin к телу,
          // если новая модель поддерживает этот набор, иначе к предмету.
          if (modelSkinMaterials(readModel(heroOp.source), apply.skin).size > 0) {
            if (!(heroOp.skin && heroOp.skin > 0)) heroOp.skin = apply.skin
          } else {
            itemOp.skin = apply.skin
          }
        }
      } else if (itemOp && !(itemOp.skin && itemOp.skin > 0)) {
        itemOp.skin = apply.skin
      }
    }
  }

  // 6c. Частицы particle_create прикрепляем к модели предмета/героя через particle_cfg_list:
  // именно они дают огонь, свечение и прочие эффекты, которые игра создаёт для предмета.
  // Если asset указывает на героя или его модель (например, эффект плеча для арканы),
  // вешаем эффект на тело героя, а не на модель предмета.
  if (apply.particleCreate.length > 0) {
    const heroModelNoC = heroModelTarget.replace(/_c$/i, '').toLowerCase()
    const heroKeyLc = hero.key.toLowerCase()
    const ensureHeroHost = (): SupportOperation | null => {
      const existing = operations.find((op) => op.kind === 'model' && op.target === heroModelTarget)
      if (existing) return existing
      if (!archive.has(heroModelTarget)) return null
      const made: SupportOperation = { target: heroModelTarget, source: heroModelTarget, kind: 'model' }
      operations.push(made)
      return made
    }
    // Предмет без слота с собственной моделью (голем, дракон, демон): его эффекты идут на модель
    // формы, которую он заменяет, а не на тело героя.
    const ownModelOp = itemOp ?? operations.find((op) => op.kind === 'model' && op.target !== heroModelTarget)
    for (const created of apply.particleCreate) {
      let host: SupportOperation | null = ownModelOp ?? null
      const asset = created.asset.replace(/\\/g, '/').trim()
      if (asset) {
        const assetNoC = asset.replace(/\.vmdl$/i, '').replace(/_c$/i, '').toLowerCase()
        const assetCompiled = /\.vmdl$/i.test(asset) ? compiledPathFor(asset) : ''
        const modelMatch = assetCompiled
          ? operations.find((op) => op.kind === 'model' && (op.target === assetCompiled || op.source === assetCompiled))
          : undefined
        if (modelMatch) host = modelMatch
        else if (asset.toLowerCase() === heroKeyLc || assetNoC === heroModelNoC || asset.toLowerCase().startsWith('npc_dota_hero_')) {
          host = ensureHeroHost() ?? ownModelOp ?? null
        } else if (/^models\//i.test(asset)) {
          // Модель другого предмета/арканы: если она участвует в этой же установке — на неё,
          // иначе на тело героя (у него есть нужные кости и крепления).
          host = heroOp ?? ownModelOp ?? null
        } else if (/^particles\//i.test(asset)) {
          host = ownModelOp ?? null
        } else {
          host = null
        }
      }
      // Предмет без собственной модели (например, только ambient-эффект): вешаем эффект на тело героя.
      if (!host && !asset) host = ownModelOp ?? ensureHeroHost()
      if (host) host.injectParticles = [...new Set([...(host.injectParticles || []), created.path])]
    }
  }

  // 6d. Любая замена тела героя (аркана, персона, entity_model героя) получает нумерацию
  // последовательностей стоковой модели героя: онлайн сервер присылает номера анимаций своей
  // копии стоковой модели. Без этого SF с Demon Eater играл чужие клипы (кривая ходьба, вместо
  // бега с царапаньем земли Desolation — поднятые руки).
  for (const op of operations) {
    if (op.kind === 'model' && op.target === heroModelTarget && op.source !== heroModelTarget && !op.hideModel) {
      op.renumberSequences = true
    }
  }

  if (operations.length === 0) {
    if (notes.length === 0) notes.push('Ни одну модель или частицу предмета нельзя заменить файлами в текущей сборке игры')
    return { level: 'none', operations: [], notes }
  }
  // В каталог попадают только предметы с реальными файловыми операциями; для них установка
  // считается полной (все необходимые модели/частицы/эффекты записываются в VPK).
  for (const op of primaryOps) op.primary = true
  return { level: 'full', operations, notes: [] }
}

/**
 * Оценивает файловые операции для категории.
 * Эмблемы в «Эффектах атак» применяются заменой attack_modifier_empty; для остальных категорий
 * собираются все доступные замены моделей сущностей, путей и частиц.
 */
export function evaluateCategoryItemSupport(
  archive: { has(p: string): boolean },
  category: CategoryId,
  item: CatalogItem,
  unitModels: Record<string, string> = {},
  courierItems: readonly CatalogItem[] = []
): SupportEvaluation {
  const def = CATEGORY_BY_ID[category]
  if (!def.installable) return { level: 'none', operations: [], notes: [def.supportNote] }
  const apply = item.apply
  if (category === 'terrains') {
    return apply.terrainWord
      ? { level: 'full', operations: [], notes: ['Ландшафт подключается вместе с навигацией'] }
      : { level: 'none', operations: [], notes: ['В ресурсах ландшафта не найден map_override'] }
  }
  const operations: SupportOperation[] = []
  const notes: string[] = []
  let missing = 0
  const attackOnly = category === 'attack-effects'

  const addOp = (targetRaw: string, sourceRaw: string, kind: SupportOperation['kind']): void => {
    const target = compiledPathFor(targetRaw)
    const source = compiledPathFor(sourceRaw)
    if (!target || !source || !archive.has(source) || !archive.has(target)) {
      missing++
      return
    }
    if (operations.some((op) => op.target === target && op.source === source)) return
    operations.push({ target, source, kind })
  }

  if (category === 'weather') {
    if (apply.weatherParticle) addOp(apply.weatherParticle, apply.weatherParticle, 'particle')
  }

  if (category === 'couriers') {
    // The server selects a model path from the equipped courier's own item entry, not just
    // Default Courier's donkey paths. Replace every courier model path with the chosen look so
    // this selection works in a match regardless of which courier item is equipped.
    const ground = apply.courierGround
    const flying = apply.courierFlying || ground
    const sources: Record<'ground' | 'groundDire' | 'flying' | 'flyingDire', string | null> = {
      ground: ground || null,
      groundDire: apply.courierGroundDire || ground || null,
      flying: flying || null,
      flyingDire: apply.courierFlyingDire || flying || null
    }
    const targets = new Map<string, keyof typeof sources>()
    const addTarget = (raw: string | null | undefined, kind: keyof typeof sources) => {
      const target = compiledPathFor(raw || '')
      if (!target || !archive.has(target)) return
      const current = targets.get(target)
      if (!current) {
        targets.set(target, kind)
        return
      }
      // Some item entries name the same model for Radiant and Dire. There is only one file path
      // to replace, so prefer the shared/Radiant model even if the Dire modifier appeared first.
      // This matches the item's actual shared path instead of letting KV1 modifier ordering select
      // an unrelated Dire-only donor.
      const currentKind = current.startsWith('ground') ? 'ground' : 'flying'
      const nextKind = kind.startsWith('ground') ? 'ground' : 'flying'
      if (currentKind === nextKind && current.endsWith('Dire') && !kind.endsWith('Dire')) targets.set(target, kind)
    }
    addTarget(COURIER_STOCK_GROUND, 'ground')
    addTarget(COURIER_STOCK_GROUND_DIRE, 'groundDire')
    addTarget(COURIER_STOCK_FLYING, 'flying')
    addTarget(COURIER_STOCK_FLYING_DIRE, 'flyingDire')
    for (const courier of courierItems) {
      if (courier.prefab !== 'courier') continue
      if (courier.apply.courierModelPaths?.length) {
        for (const model of courier.apply.courierModelPaths) {
          const role = model.kind === 'ground'
            ? model.dire ? 'groundDire' : 'ground'
            : model.dire ? 'flyingDire' : 'flying'
          addTarget(model.path, role)
        }
      } else {
        // Old cached/constructed catalog objects may not yet have the all-style target list.
        addTarget(courier.apply.courierGround, 'ground')
        addTarget(courier.apply.courierGroundDire, 'groundDire')
        addTarget(courier.apply.courierFlying, 'flying')
        addTarget(courier.apply.courierFlyingDire, 'flyingDire')
      }
    }
    const requiredSources = Object.values(sources).filter((source): source is string => Boolean(source))
    if (!sources.ground || !sources.flying || requiredSources.some((source) => !archive.has(compiledPathFor(source)))) {
      missing++
    } else {
      for (const [target, kind] of targets) {
        const source = compiledPathFor(sources[kind]!)
        if (!source || !archive.has(source)) {
          missing++
          continue
        }
        if (operations.some((op) => op.target === target)) continue
        operations.push({
          target,
          source,
          kind: 'model',
          renumberSequences: true,
          ...(apply.skin > 0 ? { skin: apply.skin } : {})
        })
      }
    }
  }
  for (const swap of apply.entitySwaps) {
    const target = resolveUnitModelFromMap(unitModels, swap.asset)
    if (target) addOp(target, swap.model, 'model')
    else missing++
  }
  for (const swap of apply.pathSwaps) addOp(swap.from, swap.to, 'model')
  for (const swap of apply.formSwaps || []) addOp(swap.from, swap.to, 'model')
  for (const swap of apply.snapshots) addOp(swap.from, swap.to, 'snapshot')
  const swaps = attackOnly ? apply.particles.filter((p) => ATTACK_FX_RE.test(`${p.from} ${p.to}`)) : apply.particles
  for (const swap of swaps) addOp(swap.from, swap.to, 'particle')
  for (const picture of apply.pictures) addOp(picture.to, picture.from, 'image')

  if (!attackOnly && apply.particleCreate.length > 0) {
    for (const op of operations.filter((o) => o.kind === 'model')) {
      op.injectParticles = [...new Set([...(op.injectParticles || []), ...apply.particleCreate.map((p) => p.path)])]
    }
  }

  if (operations.length === 0) {
    return { level: 'none', operations: [], notes: ['В текущей сборке игры не найдены ресурсы для файловой установки этого предмета'] }
  }
  // Каталог уже отфильтрован по наличию файловых операций: любую показанную конфигурацию
  // можно установить полностью, без статуса «Частично».
  return { level: 'full', operations, notes: [] }
}

export function makeItemSummary(item: CatalogItem, patch: Partial<ItemSummary> & { installable: SupportEvaluation['level']; supportNote: string }): ItemSummary {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    itemType: item.itemType,
    rarity: item.rarity,
    rarityLabel: item.rarityLabel,
    imageUrl: itemImageUrl(item.id),
    ...patch
  }
}

export { ATTACK_FX_RE, baseSlotKey }
