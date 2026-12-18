import type { Attr, CategoryId, CategoryMeta } from '../../shared/types'

export const CATALOG_SCHEMA_VERSION = 16

export interface ParticleSwap {
  /** исходный (стоковый) путь .vpcf из items_game */
  from: string
  /** путь частицы выбранного предмета .vpcf */
  to: string
}

/** Частица particle_create: asset — сущность/модель, на которой игра создаёт эффект ('' — сама вещь). */
export interface CreatedParticle {
  path: string
  asset: string
  /** Уровень арканы героя, при котором действует этот particle_create (если задан). */
  requiredArcanaLevel?: number
}

/** Правило видимости части модели (bodygroup_visibility): group получает значение value на модели model. */
export interface BodygroupRule {
  model: string
  group: string
  value: number
}

export interface SummonSwap {
  asset: string
  model: string
}

export interface EntitySwap {
  /** имя сущности из npc_units (npc_dota_...) или путь модели */
  asset: string
  /** модель, которая ставится вместо стоковой */
  model: string
}

export interface CourierModelPath {
  path: string
  kind: 'ground' | 'flying'
  dire: boolean
}

export interface ItemApplySource {
  model: string | null
  summon: SummonSwap | null
  /** замены сущностей: entity_model, entity_clientside_model (герои, варды, постройки, крипы, Рошан...) */
  entitySwaps: EntitySwap[]
  /** прямые файловые замены путь→путь: model, npc_material_override */
  pathSwaps: ParticleSwap[]
  /** замены модели-формы героя (hero_model_change): стоковая форма (голем, демон, дракон) → модель предмета */
  formSwaps: ParticleSwap[]
  /** замены снимков частиц particle_snapshot: файл .vsnap предмета ставится под стоковый путь */
  snapshots: ParticleSwap[]
  particles: ParticleSwap[]
  /** парные эффекты particle_combined: при наличии обоих предметов источник from заменяется на to */
  particleCombined: ParticleSwap[]
  /** частицы particle_create, которые игра создаёт на герое/модели предмета (не только витрина) */
  particleCreate: CreatedParticle[]
  /** выбранный набор материалов модели (model_skin) */
  skin: number
  /** правила видимости частей моделей (bodygroup_visibility) */
  bodygroups: BodygroupRule[]
  /** дополнительные носимые модели предмета (additional_wearable) */
  additionalModels: string[]
  /** эффекты атаки Diretide (diretide_effect asset emblem_attack_effect): частицы attack_modifier_* */
  attackEffects: string[]
  /** замены звуковых событий (sound, chatwheel): from — стоковое событие, to — событие предмета */
  sounds: ParticleSwap[]
  /** критерии голосовых реплик (response_criteria): key — критерий (обычно customresponse), value — значение */
  responseCriteria: Array<{ key: string; value: string }>
  /** замены изображений (иконки способностей, портреты, иконки миникарты): from — файл предмета, to — стоковый путь */
  pictures: ParticleSwap[]
  /** модификаторы анимаций activity (например arcana), которые нужно снять с модели героя */
  activities: string[]
  /** Уровень арканы, который предмет даёт герою (arcana_level). */
  arcanaLevel?: number
  /** модели курьера (обычная и летающая) из courier/courier_flying */
  courierGround: string | null
  courierFlying: string | null
  courierGroundDire?: string | null
  courierFlyingDire?: string | null
  /** Все пути моделей курьера из всех стилей items_game (цели для подмены в матче). */
  courierModelPaths?: CourierModelPath[]
  /** погодная частица по weather_type из items_game */
  weatherParticle: string | null
  /** предмет-переключатель персоны (persona_selector) */
  persona: boolean
  /** слово ландшафта из map_override: maps/dota.vmap → maps/dota_<word>.vmap */
  terrainWord: string | null
  /** полная модель героя для арканы (эвристика по ресурсам конкретной сборки) */
  heroModelOverride: string | null
  /** типы модификаторов, которые файловая установка не умеет применять */
  unsupportedTypes: string[]
  /** все типы модификаторов (для диагностики и категории эффектов атаки) */
  modifierTypes: string[]
}

export interface CatalogItem {
  id: string
  name: string
  description: string
  itemType: string
  slot: string
  prefab: string
  rarity: string
  rarityLabel: string
  imageInventory: string | null
  baseItem: boolean
  heroIds: string[]
  apply: ItemApplySource
}

export interface CatalogSlot {
  id: string
  label: string
  icon: string
  isPersona: boolean
  defaultItemId: string
  defaultItemName: string
  defaultModel: string | null
  defaultUnitModel: string | null
  itemIds: string[]
}

export interface CatalogHero {
  id: string
  key: string
  heroId: number
  name: string
  model: string
  /** модель персоны из scripts/npc/heroes (Persona → 1 → Model), если персона есть */
  personaModel: string | null
  roles: string[]
  complexity: number
  attr: Attr
  order: number
  slots: CatalogSlot[]
}

export interface CatalogCategoryData {
  meta: CategoryMeta
  itemIds: string[]
}

export interface CatalogData {
  schemaVersion: number
  builtAt: number
  gameVersion: string
  stamp: string
  indexHash: string
  heroes: Record<string, CatalogHero>
  heroOrder: string[]
  items: Record<string, CatalogItem>
  /** стоковые модели юнитов из npc_units.txt: npc_dota_... → models/...vmdl */
  unitModels: Record<string, string>
  categories: Record<CategoryId, CatalogCategoryData>
}
