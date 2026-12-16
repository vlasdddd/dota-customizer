import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog } from '../src/main/catalog/build'
import type { CatalogData } from '../src/main/catalog/types'
import { planPack } from '../src/main/pack/planner'
import type { PackConfig } from '../src/shared/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

function heroConfig(targetId: string, title: string, slot: string, itemId: string, itemName: string): PackConfig {
  return {
    id: `cfg:heroes:${targetId}`,
    category: 'heroes',
    targetId,
    title,
    subtitle: '',
    imageUrl: '',
    createdAt: 1,
    updatedAt: 1,
    selections: [{ slot, itemId, itemName, imageUrl: '' }]
  }
}

describe.skipIf(!fs.existsSync(STOCK))('каталог: все части героев, эффекты и модификаторы моделей', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('добавляет оружие с пустым item_slot (раньше такие предметы терялись)', () => {
    expect(data.items['4120']?.name).toContain('Seventy-Seven Seas')
    const kunkka = data.heroes.kunkka
    const weapon = kunkka.slots.find((s) => s.id === 'weapon')
    expect(weapon?.itemIds).toContain('4120')
    // Оружия в каталоге много у разных героев, а не только у Kunkka.
    const weaponCount = Object.values(data.heroes).reduce((sum, hero) => sum + (hero.slots.find((s) => s.id === 'weapon')?.itemIds.length || 0), 0)
    expect(weaponCount).toBeGreaterThan(1000)
  })

  it('Tiny: четыре варианта камней и модели вариантов героя разрешаются', () => {
    for (const id of ['13549', '13550', '13551', '13552', '13553', '13554', '13555', '13556', '13557', '13558', '13559', '13560']) {
      expect(data.items[id], `item ${id}`).toBeDefined()
    }
    expect(data.unitModels['npc_dota_hero_tiny_variant_0']).toBe('models/heroes/tiny/tiny_01/tiny_01.vmdl')
    expect(data.unitModels['npc_dota_hero_tiny_variant_3']).toBe('models/heroes/tiny/tiny_04/tiny_04.vmdl')
    const tiny = data.heroes.tiny
    for (const slot of ['shoulder', 'belt', 'neck', 'back']) {
      expect(tiny.slots.find((s) => s.id === slot)?.itemIds).toContain(slot === 'shoulder' ? '13549' : slot === 'belt' ? '13550' : slot === 'neck' ? '13551' : '13552')
    }
  })

  it('Venomancer: фиолетовые и кислотные варды добавлены и ставятся на стоковых вардов', () => {
    const veno = data.heroes.venomancer
    const ability3 = veno.slots.find((s) => s.id === 'ability3')
    expect(ability3?.itemIds).toEqual(expect.arrayContaining(['6682', '7078']))
    const plan = planPack([heroConfig('venomancer', 'Venomancer', 'ability3', '6682', 'Venomous Deathbringer Ward')], data, archive)
    expect(plan.errors).toEqual([])
    const targets = plan.files.map((f) => f.target)
    expect(targets).toContain('models/heroes/venomancer/venomancer_ward.vmdl_c')
  })

  it('Lotus Swarm (только ambient-эффект) вешается на тело Death Prophet', () => {
    expect(data.items['25481']).toBeDefined()
    const plan = planPack([heroConfig('death_prophet', 'Death Prophet', 'misc', '25481', 'Lotus Swarm')], data, archive)
    const file = plan.files.find((f) => f.target === 'models/heroes/death_prophet/death_prophet.vmdl_c')
    expect(file?.injectParticles).toContain('particles/econ/items/death_prophet/dp_tomb_queen/dp_tomb_queen_misc_ambient.vpcf')
  })

  it('Prismatic Zinogre Mail: skin 3 и оба адресных particle_create (герой и аркана)', () => {
    const item = data.items['35872']
    expect(item).toBeDefined()
    expect(item.apply.skin).toBe(3)
    expect(item.apply.particleCreate).toEqual(expect.arrayContaining([
      { path: 'particles/econ/items/windrunner/mh_windranger_zinogre/wr_zinogre_rainbow_shoulder_ambient.vpcf', asset: 'npc_dota_hero_windrunner' },
      { path: 'particles/econ/items/windrunner/mh_windranger_zinogre/wr_zinogre_rainbow_shoulder_ambient_refit.vpcf', asset: 'models/items/windrunner/windrunner_arcana/wr_arcana_base.vmdl' }
    ]))
    const plan = planPack([heroConfig('windrunner', 'Windranger', 'shoulder', '35872', 'Prismatic Zinogre Mail')], data, archive)
    expect(plan.errors).toEqual([])
    // entity_model с путём модели арканы тоже разрешается, а не теряется.
    expect(plan.files.some((f) => f.target === 'models/items/windrunner/windrunner_arcana/wr_arcana_base.vmdl_c')).toBe(true)
    const body = plan.files.find((f) => f.target === 'models/heroes/windrunner/windrunner.vmdl_c')
    expect(body?.injectParticles).toContain('particles/econ/items/windrunner/mh_windranger_zinogre/wr_zinogre_rainbow_shoulder_ambient.vpcf')
  })

  it('Heaven-Piercing Pauldrons: в плане модель плеча идёт без симуляции ткани', () => {
    const plan = planPack([heroConfig('invoker', 'Invoker', 'shoulder', '5156', 'Heaven-Piercing Pauldrons')], data, archive)
    expect(plan.errors).toEqual([])
    const shoulder = plan.files.find((f) => f.target === 'models/heroes/invoker/invoker_shoulder.vmdl_c')
    expect(shoulder?.source).toBe('models/items/invoker/immortal_armor/immortal_armor.vmdl_c')
    expect(shoulder?.stripCloth).toBe(true)
    expect(shoulder?.injectParticles).toContain('particles/econ/items/invoker/immortal_armor/invoker_armor_ambient.vpcf')
  })

  it('Lina: аркана Fiery Soul кладёт skin 1 на тело героя, а не только на причёску', () => {
    const plan = planPack([heroConfig('lina', 'Lina', 'head', '4794', 'Fiery Soul of the Slayer')], data, archive)
    const body = plan.files.find((f) => f.target === 'models/heroes/lina/lina.vmdl_c')
    expect(body?.skin).toBe(1)
  })

  it('bodygroup_visibility: шляпа Sniper применяет группу head=1 к телу героя', () => {
    expect(data.items['14978']).toBeDefined()
    const plan = planPack([heroConfig('sniper', 'Sniper', 'head', '14978', 'Blacksail Cannoneer Hat')], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/sniper/sniper.vmdl_c')
    expect(body?.bodygroups).toEqual(expect.arrayContaining([
      expect.objectContaining({ model: 'models/heroes/sniper/sniper.vmdl', group: 'head', value: 1 })
    ]))
  })

  it('particle_snapshot и additional_wearable попадают в план установки', () => {
    const sword = planPack([heroConfig('kunkka', 'Kunkka', 'weapon', '4120', 'Sword of the Seventy-Seven Seas')], data, archive)
    const snap = sword.files.find((f) => f.target === 'particles/models/heroes/kunkka/kunkka_sword_default.vsnap_c')
    expect(snap?.kind).toBe('snapshot')
    expect(snap?.source).toBe('particles/models/items/kunkka/sword_admirableadmiral/sword_admirableadmiral.vsnap_c')
  })
})
