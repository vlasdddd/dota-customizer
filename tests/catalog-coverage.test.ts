import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog, UNUSUAL_NORTHERN_BLIGHT_ID, UNUSUAL_POWDERSLED_CANNON_ID, FROSTBLOOM_PARTICLE, POWDERSLED_CANNON_AMBIENT } from '../src/main/catalog/build'
import { selectCategoryPreviewItems } from '../src/main/catalog/service'
import { CATEGORY_DEFS } from '../src/shared/categories'
import { displacedSequenceNames, numberedAs, withMotionOf } from '../src/main/game/model-sequences'
import { asModel } from '../src/main/game/model-anim'
import type { CatalogData } from '../src/main/catalog/types'
import { readKv3, numberOf } from '../src/main/game/kv3'
import { references, resourceBlock } from '../src/main/game/resource'
import { planPack } from '../src/main/pack/planner'
import { buildTerrainVpk, PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import { modelParticleEntries } from '../src/main/game/model-particles'
import { mergedModel } from '../src/main/game/model-merge'
import { modelBoneNameMap, remapSnapshotBones } from '../src/main/game/model-snapshot-bones'
import type { PackConfig } from '../src/shared/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

function plannedBodyModel(archive: VpkArchive, plain: Buffer, body: { source: string; stripActivities?: string[]; renumberSequences?: boolean }): Buffer {
  const strip = body.stripActivities || []
  let out = archive.read(body.source)!
  expect(out, body.source).not.toBeNull()
  let displaced: string[] | undefined
  if (body.renumberSequences) {
    const numbered = numberedAs(out, plain, strip)
    expect(numbered).not.toBeNull()
    out = numbered!
    displaced = displacedSequenceNames(out, plain, strip)
  }
  if (strip.length) out = asModel(out, strip, displaced)
  return out
}

function sequenceFacts(buffer: Buffer) {
  const kv = readKv3(resourceBlock(buffer, 'ASEQ').data)
  const root: any = kv.root.kind === 'object' ? kv.root : null
  const names: string[] = root?.members.get('m_localSequenceNameArray')?.items?.map((x: any) => (x.kind === 'string' ? x.value : '')) || []
  const byName = new Map<string, string[]>()
  for (const d of root?.members.get('m_localS1SeqDescArray')?.items || []) {
    if (d?.kind !== 'object') continue
    const name = d.members.get('m_sName')?.kind === 'string' ? d.members.get('m_sName').value : ''
    const acts = d.members.get('m_activityArray')?.kind === 'array'
      ? d.members.get('m_activityArray').items.map((a: any) => a?.kind === 'object' && a.members.get('m_name')?.kind === 'string' ? a.members.get('m_name').value : '')
      : []
    byName.set(name, acts)
  }
  return { names, acts: (name: string) => byName.get(name) || [] }
}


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

  it('Shadow Fiend: Demon Eater + Arms of Desolation нумерует последовательности как стоковый SF', () => {
    const stock = archive.read('models/heroes/shadow_fiend/shadow_fiend.vmdl_c')!
    const arcana = archive.read('models/heroes/shadow_fiend/shadow_fiend_arcana.vmdl_c')!
    const renumbered = numberedAs(arcana, stock)
    expect(renumbered).not.toBeNull()
    const body = asModel(renumbered!, ['arcana', 'desolation'])
    const withRun = withMotionOf(body, [
      ['run_anim', 'run_desolation'],
      ['run_haste_anim', 'run_haste_desolation_anim'],
      ['run_injured_anim', 'run_injured_desolation']
    ])
    const seqOf = (b: Buffer) => {
      const kv = readKv3(resourceBlock(b, 'ASEQ').data)
      const root: any = kv.root.kind === 'object' ? kv.root : null
      const names: string[] = root?.members?.get('m_localSequenceNameArray')?.items?.map((x: any) => (x.kind === 'string' ? x.value : '')) || []
      const descs: any[] = root?.members?.get('m_localS1SeqDescArray')?.items || []
      return { names, motion: (name: string) => {
        const d = descs.find((x: any) => x?.kind === 'object' && x.members.get('m_sName')?.kind === 'string' && x.members.get('m_sName').value === name)
        if (!d) return ''
        return JSON.stringify([...d.members.entries()].filter(([k]) => k !== 'm_sName' && k !== 'm_activityArray'), (key, value) => key === 'cell' || key === 'typeAt' ? undefined : value)
      }, acts: (name: string) => {
        const d = descs.find((x: any) => x?.kind === 'object' && x.members.get('m_sName')?.kind === 'string' && x.members.get('m_sName').value === name)
        if (!d) return [] as string[]
        const a = d.members.get('m_activityArray')
        return a?.kind === 'array' ? a.items.map((x: any) => (x.kind === 'object' && x.members.get('m_name')?.kind === 'string' ? x.members.get('m_name').value : '')) : []
      } }
    }
    const stockSeq = seqOf(stock)
    const arcanaSeq = seqOf(body)
    const runFixed = seqOf(withRun)
    expect(arcanaSeq.names.length).toBeGreaterThanOrEqual(stockSeq.names.length)
    // Индекс 41 у стокового SF — run_anim; после перенумерации там тоже обычный бег, а не helper-слой.
    expect(arcanaSeq.names[stockSeq.names.indexOf('run_anim')]).toMatch(/run/i)
    const runIndex = stockSeq.names.indexOf('run_desolation')
    expect(runIndex).toBeGreaterThanOrEqual(0)
    expect(arcanaSeq.names[runIndex]).toBe('run_desolation')
    expect(arcanaSeq.acts('run_desolation')).toContain('ACT_DOTA_RUN')
    expect(arcanaSeq.acts('run_desolation')).not.toContain('desolation')
    const razeIndex = stockSeq.names.indexOf('cast1_shadowraze_a_desolation')
    expect(arcanaSeq.names[razeIndex]).toBe('cast1_shadowraze_a_desolation')
    expect(arcanaSeq.acts('cast1_shadowraze_a_desolation')).toContain('ACT_DOTA_RAZE_1')
    expect(arcanaSeq.acts('cast1_shadowraze_a_desolation')).not.toContain('desolation')
    const fetchRefs = (b: Buffer, name: string): number[] => {
      const kv = readKv3(resourceBlock(b, 'ASEQ').data)
      const root: any = kv.root.kind === 'object' ? kv.root : null
      const d = root?.members.get('m_localS1SeqDescArray')?.items.find((x: any) => x.members.get('m_sName')?.value === name)
      const list = d?.members.get('m_fetch')?.members?.get('m_localReferenceArray')
      return list?.kind === 'array' ? list.items.map((x: any) => (x.kind === 'number' ? Number(numberOf(kv, x)) : -1)) : []
    }
    // Сервер шлёт номер стоковой последовательности run_anim — она должна играть desolation-бег.
    expect(fetchRefs(withRun, 'run_anim')).toEqual(fetchRefs(body, 'run_desolation'))
    expect(fetchRefs(withRun, 'run_anim')).not.toEqual(fetchRefs(body, 'run_anim'))
    expect(runFixed.acts('run_anim')).toEqual(arcanaSeq.acts('run_anim'))
    expect(runFixed.names[stockSeq.names.indexOf('run_anim')]).toMatch(/run/i)
    // В плане тело SF — аркана, получает и снятие activity-модификаторов, и перенумерацию.
    const plan = planPack([{
      id: 'cfg:heroes:nevermore', category: 'heroes', targetId: 'nevermore', title: 'Shadow Fiend', subtitle: '', imageUrl: '', createdAt: 1, updatedAt: 1,
      selections: [
        { slot: 'arms', itemId: '8259', itemName: 'Arms of Desolation', imageUrl: '' },
        { slot: 'hero_base', itemId: '6996', itemName: 'Demon Eater', imageUrl: '' }
      ]
    }], data, archive)
    expect(plan.errors).toEqual([])
    const file = plan.files.find((f) => f.target === 'models/heroes/shadow_fiend/shadow_fiend.vmdl_c')
    expect(file?.source).toBe('models/heroes/shadow_fiend/shadow_fiend_arcana.vmdl_c')
    expect(file?.renumberSequences).toBe(true)
    expect(file?.stripActivities).toEqual(expect.arrayContaining(['arcana', 'desolation']))
  })

  it('Heaven-Piercing Pauldrons: в плане модель плеча идёт без симуляции ткани', () => {
    const plan = planPack([heroConfig('invoker', 'Invoker', 'shoulder', '5156', 'Heaven-Piercing Pauldrons')], data, archive)
    expect(plan.errors).toEqual([])
    const shoulder = plan.files.find((f) => f.target === 'models/heroes/invoker/invoker_shoulder.vmdl_c')
    expect(shoulder?.source).toBe('models/items/invoker/immortal_armor/immortal_armor.vmdl_c')
    expect(shoulder?.stripCloth).toBe(true)
    expect(shoulder?.injectParticles).toContain('particles/econ/items/invoker/immortal_armor/invoker_armor_ambient.vpcf')
  })

  it('Unusual Northern Blight Style — Frostbloom: голова Invoker с ambient-частицей самоцвета 826', () => {
    const item = data.items[UNUSUAL_NORTHERN_BLIGHT_ID]
    expect(item).toBeDefined()
    expect(item.name).toBe('Unusual Northern Blight Style — Frostbloom')
    expect(item.slot).toBe('head')
    expect(item.heroIds).toEqual(['invoker'])
    expect(item.rarity).toBe('unusual')
    expect(item.apply.model).toBe('models/items/invoker/frostivus2018_invoker_keeper_of_magic_head/frostivus2018_invoker_keeper_of_magic_head.vmdl')
    expect(item.apply.particleCreate).toEqual([{ path: FROSTBLOOM_PARTICLE, asset: '' }])
    expect(data.heroes.invoker.slots.find((s) => s.id === 'head')?.itemIds).toContain(UNUSUAL_NORTHERN_BLIGHT_ID)
    // Обычная голова остаётся отдельной карточкой и не получает эффект самоцвета.
    const plain = data.items['12762']
    expect(plain.name).toBe('Northern Blight Style')
    expect(plain.apply.particleCreate).toEqual([])

    const plan = planPack([heroConfig('invoker', 'Invoker', 'head', UNUSUAL_NORTHERN_BLIGHT_ID, item.name)], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    const head = plan.files.find((f) => f.target === 'models/heroes/invoker/invoker_hair.vmdl_c')
    expect(head?.source).toBe('models/items/invoker/frostivus2018_invoker_keeper_of_magic_head/frostivus2018_invoker_keeper_of_magic_head.vmdl_c')
    expect(head?.injectParticles).toEqual([FROSTBLOOM_PARTICLE])

    const plainPlan = planPack([heroConfig('invoker', 'Invoker', 'head', '12762', plain.name)], data, archive)
    expect(plainPlan.errors).toEqual([])
    expect(plainPlan.files.find((f) => f.target === 'models/heroes/invoker/invoker_hair.vmdl_c')?.injectParticles).toBeUndefined()
  })

  it('Unusual Northern Blight Style — Frostbloom ставит эффект на голову, а не на тело героя', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-frostbloom-'))
    let db: Db | null = null
    let installed: VpkArchive | null = null
    try {
      const dataDir = path.join(root, 'data')
      const installDir = path.join(root, 'dota')
      const gameDir = path.join(installDir, 'game', 'dota')
      const modFolder = path.join(installDir, 'game', 'dota_russian')
      fs.mkdirSync(path.join(gameDir, 'cfg'), { recursive: true })
      fs.mkdirSync(modFolder, { recursive: true })
      fs.writeFileSync(path.join(gameDir, 'cfg', 'boot.vcfg'), '"boot"\n{\n\t"UILanguage"\t\t"russian"\n\t"AudioLanguage"\t\t"english"\n}\n')
      fs.writeFileSync(path.join(gameDir, 'pak01_dir.vpk'), 'x')
      fs.writeFileSync(path.join(gameDir, 'pak01_000.vpk'), 'x')
      const info = {
        found: true, installDir, gameDir, version: 'test', versionDate: 'today', build: '1',
        indexHash: archive.indexHash, indexEntries: archive.size, audioLanguage: 'english', uiLanguage: 'russian',
        modFolder: 'dota_russian', modFolderPath: modFolder, modFolderReason: 'test', dotaRunning: false, modFolderFiles: [] as string[]
      }
      const catalog = {
        data, archive, detect: { info, installDir, steam: null }, lastUpdateReport: null,
        refreshDetection: () => { info.modFolderFiles = []; return { info, installDir, steam: null } },
        requireData: () => ({ data, archive }), getBootstrap: () => ({}), initialize: async () => {}, closeArchive: () => {}
      }
      db = new Db(path.join(dataDir, 'test.db'))
      const installer = new PackInstaller({ dataDir, db, catalog: catalog as any, emit: () => {}, isDotaRunning: () => false })
      const item = data.items[UNUSUAL_NORTHERN_BLIGHT_ID]
      db.saveConfig({
        category: 'heroes', targetId: 'invoker', title: 'Invoker', subtitle: '', imageUrl: '',
        selections: [{ slot: 'head', itemId: item.id, itemName: item.name, imageUrl: '', support: 'full' }]
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const head = installed.read('models/heroes/invoker/invoker_hair.vmdl_c')
      expect(head).not.toBeNull()
      expect(modelParticleEntries(head).map((p) => p.path)).toContain(FROSTBLOOM_PARTICLE)
      // Тело Invoker не переопределяется: иначе эффект самоцвета растянулся бы на всего героя.
      expect(installed.has('models/heroes/invoker/invoker.vmdl_c')).toBe(false)
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 30000)

  it('Unusual Powdersled Rookery Cannon — Frostbloom: пушка Techies с ambient-частицей самоцвета 826', () => {
    const item = data.items[UNUSUAL_POWDERSLED_CANNON_ID]
    expect(item).toBeDefined()
    expect(item.name).toBe('Unusual Powdersled Rookery Cannon — Frostbloom')
    expect(item.heroIds).toEqual(['techies'])
    expect(item.rarity).toBe('unusual')
    expect(item.apply.model).toBe('models/items/techies/frostivus2018_techies_squad_penguins_weapon/frostivus2018_techies_squad_penguins_weapon.vmdl')
    expect(item.apply.particleCreate).toEqual([
      { path: POWDERSLED_CANNON_AMBIENT, asset: '' },
      { path: FROSTBLOOM_PARTICLE, asset: '' }
    ])
    expect(data.heroes.techies.slots.find((s) => s.id === 'weapon')?.itemIds).toContain(UNUSUAL_POWDERSLED_CANNON_ID)
    // Обычная пушка остаётся отдельной карточкой и не получает эффект самоцвета.
    const plain = data.items['12834']
    expect(plain.name).toBe('Powdersled Rookery Cannon')
    expect(plain.apply.particleCreate).toEqual([{ path: POWDERSLED_CANNON_AMBIENT, asset: '' }])

    const plan = planPack([heroConfig('techies', 'Techies', 'weapon', UNUSUAL_POWDERSLED_CANNON_ID, item.name)], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    const weapon = plan.files.find((f) => f.target === 'models/heroes/techies/techies_spleen_weapon.vmdl_c')
    expect(weapon?.source).toBe('models/items/techies/frostivus2018_techies_squad_penguins_weapon/frostivus2018_techies_squad_penguins_weapon.vmdl_c')
    expect(weapon?.injectParticles).toEqual([POWDERSLED_CANNON_AMBIENT, FROSTBLOOM_PARTICLE])

    const plainPlan = planPack([heroConfig('techies', 'Techies', 'weapon', '12834', plain.name)], data, archive)
    expect(plainPlan.errors).toEqual([])
    expect(plainPlan.files.find((f) => f.target === 'models/heroes/techies/techies_spleen_weapon.vmdl_c')?.injectParticles).toEqual([POWDERSLED_CANNON_AMBIENT])
  })

  it('Unusual Powdersled Rookery Cannon — Frostbloom ставит эффект на пушку Techies, а не на тело героя', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-techies-frostbloom-'))
    let db: Db | null = null
    let installed: VpkArchive | null = null
    try {
      const dataDir = path.join(root, 'data')
      const installDir = path.join(root, 'dota')
      const gameDir = path.join(installDir, 'game', 'dota')
      const modFolder = path.join(installDir, 'game', 'dota_russian')
      fs.mkdirSync(path.join(gameDir, 'cfg'), { recursive: true })
      fs.mkdirSync(modFolder, { recursive: true })
      fs.writeFileSync(path.join(gameDir, 'cfg', 'boot.vcfg'), '"boot"\n{\n\t"UILanguage"\t\t"russian"\n\t"AudioLanguage"\t\t"english"\n}\n')
      fs.writeFileSync(path.join(gameDir, 'pak01_dir.vpk'), 'x')
      fs.writeFileSync(path.join(gameDir, 'pak01_000.vpk'), 'x')
      const info = {
        found: true, installDir, gameDir, version: 'test', versionDate: 'today', build: '1',
        indexHash: archive.indexHash, indexEntries: archive.size, audioLanguage: 'english', uiLanguage: 'russian',
        modFolder: 'dota_russian', modFolderPath: modFolder, modFolderReason: 'test', dotaRunning: false, modFolderFiles: [] as string[]
      }
      const catalog = {
        data, archive, detect: { info, installDir, steam: null }, lastUpdateReport: null,
        refreshDetection: () => { info.modFolderFiles = []; return { info, installDir, steam: null } },
        requireData: () => ({ data, archive }), getBootstrap: () => ({}), initialize: async () => {}, closeArchive: () => {}
      }
      db = new Db(path.join(dataDir, 'test.db'))
      const installer = new PackInstaller({ dataDir, db, catalog: catalog as any, emit: () => {}, isDotaRunning: () => false })
      const item = data.items[UNUSUAL_POWDERSLED_CANNON_ID]
      db.saveConfig({
        category: 'heroes', targetId: 'techies', title: 'Techies', subtitle: '', imageUrl: '',
        selections: [{ slot: 'weapon', itemId: item.id, itemName: item.name, imageUrl: '', support: 'full' }]
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const weapon = installed.read('models/heroes/techies/techies_spleen_weapon.vmdl_c')
      expect(weapon).not.toBeNull()
      const weaponParticles = modelParticleEntries(weapon).map((p) => p.path)
      expect(weaponParticles).toContain(POWDERSLED_CANNON_AMBIENT)
      expect(weaponParticles).toContain(FROSTBLOOM_PARTICLE)
      // Тело Techies не получает эффект самоцвета: он остаётся только на модели пушки.
      const body = installed.read('models/heroes/techies/techies.vmdl_c')
      if (body) expect(modelParticleEntries(body).map((p) => p.path)).not.toContain(FROSTBLOOM_PARTICLE)
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 30000)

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

  function setConfig(targetId: string, title: string, sels: Array<[string, string, string]>): PackConfig {
    return {
      id: `cfg:heroes:${targetId}`, category: 'heroes', targetId, title, subtitle: '', imageUrl: '', createdAt: 1, updatedAt: 1,
      selections: sels.map(([slot, itemId, itemName]) => ({ slot, itemId, itemName, imageUrl: '' }))
    }
  }

  it('Dark Willow Fairy Godmummer: весь сет из сокровищницы ставится, плащ получает idle-позу, тело — skin 2', () => {
    expect(data.heroes.dark_willow.slots.find((s) => s.id === 'costume')?.itemIds).toEqual(['17684'])
    const plan = planPack([setConfig('dark_willow', 'Dark Willow', [
      ['armor', '34392', 'Fairy Godmummer - Armor'],
      ['head', '34393', 'Fairy Godmummer - Head'],
      ['offhand_weapon', '36267', 'Fairy Godmummer - Offhand'],
      ['belt', '36268', 'Fairy Godmummer - Belt'],
      ['back', '36269', 'Fairy Godmummer - Back']
    ])], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    expect(plan.files).toHaveLength(6)
    expect(plan.files.find((f) => f.target === 'models/heroes/dark_willow/dark_willow_head.vmdl_c')?.source)
      .toBe('models/items/dark_willow/dark_willow_dark_carnival/dark_willow_dark_carnival_head.vmdl_c')
    expect(plan.files.find((f) => f.target === 'models/heroes/dark_willow/dark_willow.vmdl_c')?.skin).toBe(2)
    const wings = plan.files.find((f) => f.target === 'models/heroes/dark_willow/dark_willow_wings.vmdl_c')
    expect(wings?.source).toBe('models/items/dark_willow/dark_willow_dark_carnival/dark_willow_dark_carnival_back.vmdl_c')
    expect(wings?.bakeIdlePose).toBe(true)
    expect(plan.files.find((f) => f.target === 'models/heroes/dark_willow/dark_willow_offhand.vmdl_c')?.bakeIdlePose).toBe(true)
  })

  it('Undying Direstone Desecration - Flesh Golem: ambient голема остаётся на модели голема, последовательности перенумерованы', () => {
    const plan = planPack([heroConfig('undying', 'Undying', 'ability4', '32712', 'Direstone Desecration - Flesh Golem')], data, archive)
    expect(plan.errors).toEqual([])
    const golem = plan.files.find((f) => f.target === 'models/heroes/undying/undying_flesh_golem.vmdl_c')
    expect(golem).toBeDefined()
    expect(golem?.renumberSequences).toBe(true)
    expect(golem?.injectParticles).toContain('particles/econ/items/undying/direstones_corruption/direstones_corruption_golem_ambient.vpcf')
    expect(plan.files.some((f) => f.target === 'models/heroes/undying/undying.vmdl_c')).toBe(false)
  })

  it('Undying Court Fester: все части сета и голем ставятся; голем перенумеровывает последовательности под стокового', () => {
    const plan = planPack([setConfig('undying', 'Undying', [
      ['armor', '36087', 'Court Fester - Armor'],
      ['arms', '36088', 'Court Fester - Arms'],
      ['head', '36089', 'Court Fester - Head'],
      ['ability4', '36090', 'Court Fester - Golem']
    ])], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    expect(plan.files.map((f) => f.target).sort()).toEqual([
      'models/heroes/undying/mesh/undying_arm.vmdl_c',
      'models/heroes/undying/undying_armor.vmdl_c',
      'models/heroes/undying/undying_flesh_golem.vmdl_c',
      'models/heroes/undying/undying_helmet.vmdl_c'
    ])
    const golem = plan.files.find((f) => f.target === 'models/heroes/undying/undying_flesh_golem.vmdl_c')
    expect(golem?.renumberSequences).toBe(true)
    expect(golem?.source).toBe('models/items/undying/flesh_golem/undying_dark_carnival_flesh_golem/undying_dark_carnival_fleshgolem.vmdl_c')
  })

  it('Jakiro Tines of the Pyrexae: головы и хвост вливаются в тело героя, крылья заменяют стоковые', () => {
    const plan = planPack([setConfig('jakiro', 'Jakiro', [
      ['head', '28973', 'Tines of the Pyrexae - Ice Head'],
      ['body_head', '28974', 'Tines of the Pyrexae - Fire Head'],
      ['back', '28972', 'Tines of the Pyrexae - Back'],
      ['tail', '28971', 'Tines of the Pyrexae - Tail']
    ])], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    const body = plan.files.find((f) => f.target === 'models/heroes/jakiro/jakiro.vmdl_c')
    expect(body?.source).toBe('models/heroes/jakiro/jakiro.vmdl_c')
    expect(body?.mergeModels).toEqual([
      'models/items/jakiro/jakiro_singer_of_ice_and_fire_head/jakiro_singer_of_ice_and_fire_head.vmdl_c',
      'models/items/jakiro/jakiro_singer_of_ice_and_fire_body_head/jakiro_singer_of_ice_and_fire_body_head.vmdl_c',
      'models/items/jakiro/jakiro_singer_of_ice_and_fire_tail/jakiro_singer_of_ice_and_fire_tail.vmdl_c'
    ])
    expect(plan.files.find((f) => f.target === 'models/heroes/jakiro/jakiro_wings.vmdl_c')?.source)
      .toBe('models/items/jakiro/jakiro_singer_of_ice_and_fire_back/jakiro_singer_of_ice_and_fire_back.vmdl_c')
    let merged = body!.source ? archive.read(body!.source)! : null
    expect(merged).not.toBeNull()
    for (const donor of body!.mergeModels!) merged = mergedModel(merged!, archive.read(donor)!)!
    const ctrl = readKv3(resourceBlock(merged!, 'CTRL').data)
    const meshes = ctrl.root.kind === 'object' ? ctrl.root.members.get('embedded_meshes') : undefined
    expect(meshes?.kind === 'array' ? meshes.items.length : 0).toBe(8)
  })

  it('Arc Warden Wraithbinder: плечо получает idle-позу гарпий и ambient-эффект', () => {
    const plan = planPack([heroConfig('arc_warden', 'Arc Warden', 'shoulder', '13535', 'Wraithbinder')], data, archive)
    expect(plan.errors).toEqual([])
    const shoulder = plan.files.find((f) => f.target === 'models/heroes/arc_warden/arc_warden_shoulder.vmdl_c')
    expect(shoulder?.source).toBe('models/items/arc_warden/aw_ti9_immortal_shoulders/aw_ti9_immortal_shoulders.vmdl_c')
    expect(shoulder?.bakeIdlePose).toBe(true)
    expect(shoulder?.injectParticles).toContain('particles/econ/items/arc_warden/arc_warden_ti9_immortal/arc_warden_ti9_immortal_ambient.vpcf')
  })

  it('Io: выбранный скин ставится под путь дефолтной модели, остальные скины не меняются', () => {
    const arcana = planPack([heroConfig('wisp', 'Io', 'head', '9235', 'Benevolent Companion')], data, archive)
    expect(arcana.errors).toEqual([])
    expect(arcana.files.find((f) => f.target === 'models/heroes/wisp/wisp.vmdl_c')?.source).toBe('models/items/io/io_ti7/io_ti7.vmdl_c')
    expect(arcana.files.find((f) => f.target === 'models/heroes/wisp/wisp.vmdl_c')?.injectParticles).toBeUndefined()
    expect(arcana.files.find((f) => f.target === 'models/items/io/io_ti7/io_ti7.vmdl_c')).toBeUndefined()
    expect(arcana.files.find((f) => f.target === 'models/items/io/io_calavera/io_calavera.vmdl_c')).toBeUndefined()
    expect(arcana.files.find((f) => f.target === 'models/items/io/dark_carnival_io/dark_carnival_io.vmdl_c')).toBeUndefined()
    // Shared Io particle files are not overridden: equipping another Io skin keeps its particles.
    expect(arcana.files.some((f) => f.kind === 'particle' && f.target.includes('/wisp_'))).toBe(false)

    const altar = planPack([heroConfig('wisp', 'Io', 'head', '23768', 'Altar Ball')], data, archive)
    expect(altar.errors).toEqual([])
    expect(altar.files.find((f) => f.target === 'models/heroes/wisp/wisp.vmdl_c')?.source).toBe('models/items/io/io_calavera/io_calavera.vmdl_c')
    expect(altar.files.find((f) => f.target === 'models/items/io/io_ti7/io_ti7.vmdl_c')).toBeUndefined()
    expect(altar.files.find((f) => f.target === 'models/items/io/io_calavera/io_calavera.vmdl_c')).toBeUndefined()
    expect(altar.files.find((f) => f.target === 'models/items/io/dark_carnival_io/dark_carnival_io.vmdl_c')).toBeUndefined()
  })

  it('слоты без стоковой модели (Morphling, Earthshaker): чужие предметы слота скрываются, выбранный остаётся', () => {
    const invisible = 'models/development/invisiblebox.vmdl_c'
    const morph = planPack([heroConfig('morphling', 'Morphling', 'head', '19164', 'Darktrench Stalker - Head')], data, archive)
    expect(morph.errors).toEqual([])
    const body = morph.files.find((f) => f.target === 'models/heroes/morphling/morphling.vmdl_c')
    expect(body?.mergeModels).toContain('models/items/morphling/abyss_overlord_head/abyss_overlord_head.vmdl_c')
    expect(morph.files.find((f) => f.target === 'models/items/morphling/crown_comets_tail.vmdl_c')?.source).toBe(invisible)
    expect(morph.files.find((f) => f.target === 'models/items/morphling/abyss_overlord_head/abyss_overlord_head.vmdl_c' && f.source === invisible)).toBeUndefined()

    const es = planPack([heroConfig('earthshaker', 'Earthshaker', 'head', '34382', 'Planetfall - Head')], data, archive)
    expect(es.errors).toEqual([])
    expect(es.files.find((f) => f.target === 'models/items/earthshaker/es_cosmic/es_cosmic_head.vmdl_c')?.source).toBe(invisible)
  })

  it('refit-модели других предметов (pathSwaps) получают idle-позу в rest-скелете', () => {
    const drow = planPack([heroConfig('drow_ranger', 'Drow Ranger', 'hero_base', '19090', 'Dread Retribution')], data, archive)
    expect(drow.errors).toEqual([])
    const quiver = drow.files.find((f) => f.target === 'models/heroes/drow/drow_quiver.vmdl_c')
    expect(quiver?.source).toContain('drow_quiver_refit')
    expect(quiver?.bakeIdlePose).toBe(true)

    const qop = planPack([heroConfig('queenofpain', 'Queen of Pain', 'back', '12930', 'Eminence of Ristul')], data, archive)
    expect(qop.errors).toEqual([])
    const shoulders = qop.files.find((f) => f.target === 'models/items/queenofpain/qop_2022_immortal/qop_2022_immortal.vmdl_c')
    expect(shoulders?.source).toContain('qop_2022_immortal_arcana_refit')
    expect(shoulders?.bakeIdlePose).toBe(true)
  })

  it('призывы (Forge Spirits) перенумеровывают последовательности под стоковую модель юнита', () => {
    const plan = planPack([heroConfig('invoker', 'Invoker', 'summon', '6199', 'Arsenal Forge')], data, archive)
    expect(plan.errors).toEqual([])
    const forgePath = data.unitModels['npc_dota_invoker_forged_spirit']
    const target = archive.read(forgePath.replace(/\.vmdl$/i, '.vmdl_c'))
    expect(target, forgePath).not.toBeNull()
    const forge = plan.files.find((f) => f.target === forgePath.replace(/\.vmdl$/i, '.vmdl_c'))
    expect(forge, JSON.stringify(plan.files.map((f) => f.target))).toBeDefined()
    expect(forge?.renumberSequences).toBe(true)
  })

  it('Sniper Ardalan Interdictor: плащ и винтовка передают анимации своих костей в тело героя', () => {
    const plan = planPack([heroConfig('sniper', 'Sniper', 'back', '14972', 'Pack of the Ardalan Interdictor')], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    // Animated wearables are now baked into static host-bone meshes at their stock slot path;
    // the hero body itself stays stock (no overlay animation tracks / extra bones added).
    const body = plan.files.find((f) => f.target === 'models/heroes/sniper/sniper.vmdl_c')
    expect(body?.overlayAnimations).toBeUndefined()
    expect(body?.stripActivities).toEqual(['back'])
    const back = plan.files.find((f) => f.target === 'models/heroes/sniper/cape.vmdl_c')
    expect(back?.source).toBe('models/items/sniper/scifi_sniper_test_back/scifi_sniper_test_back.vmdl_c')
    expect(back?.bakeIdlePose).toBe(true)

    const gunPlan = planPack([heroConfig('sniper', 'Sniper', 'weapon', '14971', 'Weapon of the Ardalan Interdictor')], data, archive)
    expect(gunPlan.errors).toEqual([])
    const gunBody = gunPlan.files.find((f) => f.target === 'models/heroes/sniper/sniper.vmdl_c')
    expect(gunBody?.overlayAnimations).toBeUndefined()
    expect(gunBody?.stripActivities).toEqual(['gun'])
    const gun = gunPlan.files.find((f) => f.target === 'models/heroes/sniper/weapon.vmdl_c')
    expect(gun?.bakeIdlePose).toBe(true)
  })

  it('Предметы без activity: собственные анимации уникальных костей переносятся в тело героя', () => {
    const plan = planPack([heroConfig('venomancer', 'Venomancer', 'arms', '5533', "Aktok's Emissaries")], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/venomancer/venomancer.vmdl_c')
    expect(body?.overlayAnimations).toEqual(['models/items/venomancer/veno_2021_immortal_arms/veno_2021_immortal_arms.vmdl_c'])
  })

  it('Центавр (одежда тянет ткань): копии предметов под стоковыми путями получают stripCloth', () => {
    const plan = planPack([heroConfig('centaur', 'Centaur', 'head', '8008', 'Infernal Chieftain')], data, archive)
    expect(plan.errors).toEqual([])
    const head = plan.files.find((f) => f.target === 'models/heroes/centaur/headitem.vmdl_c')
    expect(head?.source).toBe('models/items/centaur/centaur_ti6_immortal/mesh/centaur_ti6_immortal_model.vmdl_c')
    expect(head?.stripCloth).toBe(true)
  })

  it('Персона Anti-Mage: анимации оружия переносятся в модель персоны, а не в стоковое тело', () => {
    const plan = planPack([setConfig('antimage', 'Anti-Mage', [
      ['persona_selector', '13783', "The Disciple's Path"],
      ['weapon_persona_1', '34609', 'Daemon Hunter - Weapon']
    ])], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/antimage/antimage.vmdl_c')
    expect(body?.source).toBe('models/heroes/antimage_female/antimage_female.vmdl_c')
    expect(body?.overlayAnimations).toEqual(['models/items/antimage_female/balisong_huntress/am_balisong_weapon.vmdl_c'])
    expect(body?.stripActivities).toEqual(['monster_weapon'])
  })
  it('Lifestealer Automaton Persona: модель нумеруется как стоковый герой без null', () => {
    const slot = data.heroes.life_stealer.slots.find((s) => s.itemIds.includes('31136'))!
    const plan = planPack([heroConfig('life_stealer', 'Lifestealer', slot.id, '31136', 'Lifestealer Automaton Persona')], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/life_stealer/life_stealer.vmdl_c')
    expect(body?.source).toContain('ls_carnival_body')
    const plain = archive.read(body!.target)!
    const installed = plannedBodyModel(archive, plain, body!)
    const stock = sequenceFacts(plain)
    const seq = sequenceFacts(installed)
    for (const name of ['run_anim', 'idle_anim', 'attack_anim']) {
      const target = seq.names[stock.names.indexOf(name)]
      expect(target, name).toBeTruthy()
      expect(seq.acts(target).some((a) => a.startsWith('ACT_')), `${name} -> ${target}`).toBe(true)
    }
  })

  it('QoP Eminence of Ristul: хлыст по земле (idle_alt), loadout, spawn и 2022-стиль', () => {
    const plan = planPack([setConfig('queenofpain', 'Queen of Pain', [
      ['shoulder', '23697', 'Bloodfeather Frock'],
      ['back', '12930', 'Eminence of Ristul']
    ])], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/queenofpain/queenofpain.vmdl_c')
    expect(body?.source).toContain('queenofpain_arcana')
    expect(body?.stripActivities).toEqual(expect.arrayContaining(['arcana', 'qop_2022']))
    // The arcana path swap gives the 2022 immortal frock the arcana refit model. It is static-
    // baked onto the hero bones by the installer; its ambient particles (only the arcana-level
    // variant, not the old non-arcana one) are attached to the hero body which keeps the refit
    // skeleton for their named snapshot bones.
    const shoulders = plan.files.find((f) => f.target === 'models/heroes/queenofpain/shoulders.vmdl_c')
    expect(shoulders?.source).toBe('models/items/queenofpain/qop_2022_immortal/qop_2022_immortal_arcana_refit.vmdl_c')
    expect(shoulders?.injectParticles).toBeUndefined()
    expect(body?.injectParticles).toEqual([
      'particles/econ/items/queen_of_pain/qop_2022_immortal/queen_arcana_2022_ambient.vpcf'
    ])
    expect(body?.overlayAnimations).toEqual(['models/items/queenofpain/qop_2022_immortal/qop_2022_immortal_arcana_refit.vmdl_c'])
    // Ambient particle children still name the old frock snapshots; the refit snapshot bytes are
    // put under those paths (same name, and the neck's qop_arcana_2022_* name).
    const oldSnapDir = 'particles/models/items/queenofpain/qop_2022_immortal/qop_2022_immortal/'
    const refitSnapDir = 'particles/models/items/queenofpain/qop_2022_immortal/qop_2022_immortal_arcana_refit/'
    expect(plan.files.find((f) => f.target === `${oldSnapDir}qop_2022_dress_edge_left_fx.vsnap_c`)?.source)
      .toBe(`${refitSnapDir}qop_2022_dress_edge_left_fx.vsnap_c`)
    const edgePlan = plan.files.find((f) => f.target === `${oldSnapDir}qop_2022_dress_edge_left_fx.vsnap_c`)!
    expect(edgePlan.snapshotPoseFrom).toContain('qop_2022_immortal_arcana_refit.vmdl_c')
    expect(edgePlan.snapshotHostModel).toContain('queenofpain_arcana.vmdl_c')
    expect(plan.files.find((f) => f.target === `${oldSnapDir}qop_2022_dress_neck_left_fx.vsnap_c`)?.source)
      .toBe(`${refitSnapDir}qop_arcana_2022_dress_neck_left_fx.vsnap_c`)
    // Direct refit snapshot paths used by the neck children are overridden too so their bone
    // names are collapsed to the hero body's base bones (same ancestors as the baked dress).
    const refitNeck = plan.files.find((f) => f.target === `${refitSnapDir}qop_arcana_2022_dress_neck_left_fx.vsnap_c`)
    expect(refitNeck?.snapshotPoseFrom).toContain('qop_2022_immortal_arcana_refit.vmdl_c')
    // Spot-check the remap: refit-only skirt bones become host body bones.
    const remappedEdge = remapSnapshotBones(
      archive.read(edgePlan.source)!,
      archive.read(edgePlan.snapshotPoseFrom!)!,
      modelBoneNameMap(archive.read(edgePlan.snapshotHostModel!)!)
    )
    expect(remappedEdge).not.toBeNull()
    const snapKv = readKv3(resourceBlock(remappedEdge!, 'DATA').data)
    const snapBones = (snapKv.root as any).members.get('string_list').items.map((x: any) => x.kind === 'string' ? x.value : '')
    expect(snapBones.some((n: string) => /^ImmortalSkirt/i.test(n))).toBe(false)
    expect(snapBones).toContain('Root_0')
    const plain = archive.read(body!.target)!
    const installed = plannedBodyModel(archive, plain, body!)
    const stock = sequenceFacts(plain)
    const seq = sequenceFacts(installed)
    const target = (name: string) => seq.names[stock.names.indexOf(name)]
    expect(target('idle_alt')).toBe('qop_arc_idle_rare_2022')
    expect(seq.acts(target('idle_alt'))).toContain('ACT_DOTA_IDLE_RARE')
    expect(target('idle1')).toBe('qop_arc_idle_2022')
    expect(target('run_anim')).toBe('qop_arc_run_2022')
    expect(target('loadout')).toBe('qop_arc_loadout_2022')
    expect(target('loadout_spawn')).toBe('qop_arc_loadout_spawn_2022')
    expect(seq.acts(target('loadout_spawn'))).toContain('ACT_DOTA_SPAWN')
    // With Bloodfeather Boots selected too, the selected item's refit model wins over the arcana
    // default black legs path swap, while the refit frock stays on the shoulders slot.
    const full = planPack([setConfig('queenofpain', 'Queen of Pain', [
      ['head', '5157', 'Shade of Anguish'],
      ['shoulder', '23697', 'Bloodfeather Frock'],
      ['back', '12930', 'Eminence of Ristul'],
      ['legs', '24100', 'Bloodfeather Boots']
    ])], data, archive)
    expect(full.errors).toEqual([])
    const fullShoulders = full.files.find((f) => f.target === 'models/heroes/queenofpain/shoulders.vmdl_c')
    expect(fullShoulders?.source).toContain('qop_2022_immortal_arcana_refit')
    expect(full.files.find((f) => f.target === 'models/heroes/queenofpain/queenofpain_legs.vmdl_c')?.source)
      .toContain('qop_2022_immortal_legs_arcana_refit')
    expect(full.files.some((f) => f.target === 'particles/msg_fx/msg_deny.vpcf_c')).toBe(false)
  })

  it('Earthshaker arcana/totem: shared gameplay items/status particles and item sounds are not overridden', () => {
    const plan = planPack([setConfig('earthshaker', 'Earthshaker', [
      ['head', '34382', 'Planetfall - Head'],
      ['arms', '7293', 'Bracers of the Cavern Luminar'],
      ['belt', '17857', 'Herald of the Gar Beast - Belt'],
      ['hero_base', '12692', 'Planetfall']
    ])], data, archive)
    expect(plan.errors).toEqual([])
    const targets = new Set(plan.files.map((f) => f.target))
    // Techies' Blast Off stun uses generic_stunned; overwriting it globally would show
    // Earthshaker's arcana stun effect on every hero. Same for shared blink/status null effects.
    expect(targets.has('particles/generic_gameplay/generic_stunned.vpcf_c')).toBe(false)
    expect(targets.has('particles/status_fx/status_effect_null.vpcf_c')).toBe(false)
    expect(targets.has('particles/items_fx/blink_dagger_start.vpcf_c')).toBe(false)
    expect(targets.has('particles/items_fx/blink_dagger_end.vpcf_c')).toBe(false)
    // Hero-owned particles are still swapped, except Earthshaker's empty Enchant Totem hook
    // placeholders also played by Techies Blast Off! (cast / landing impact).
    expect(targets.has('particles/units/heroes/hero_earthshaker/earthshaker_totem_blur.vpcf_c')).toBe(true)
    expect(targets.has('particles/units/heroes/hero_earthshaker/earthshaker_totem_buff.vpcf_c')).toBe(true)
    expect(targets.has('particles/units/heroes/hero_earthshaker/earthshaker_totem_leap_blur.vpcf_c')).toBe(true)
    expect(targets.has('particles/units/heroes/hero_earthshaker/earthshaker_totem_cast.vpcf_c')).toBe(false)
    expect(targets.has('particles/units/heroes/hero_earthshaker/earthshaker_totem_blur_impact.vpcf_c')).toBe(true)
    // Techies Blast Off! also calls the stock cast hook path; keep that global path stock and
    // carry Earthshaker's cast effect as a child of his own Enchant Totem buff particle instead.
    const buffPlan = plan.files.find((f) => f.target === 'particles/units/heroes/hero_earthshaker/earthshaker_totem_buff.vpcf_c')!
    expect(buffPlan.particleChildren?.some((p) => /earthshaker_arcana_totem_cast_ti6_combined\.vpcf$/i.test(p))).toBe(true)
    expect(plan.soundSwaps.some((s) => s.sound === 'DOTA_Item.BlinkDagger.Activate')).toBe(false)
    expect(plan.soundSwaps.some((s) => s.sound === 'Hero_EarthShaker.Totem')).toBe(true)
  })

  it('Juggernaut Bladeform Legacy: меч на 485, лоадаут, спавн и редкие idle', () => {
    const plan = planPack([heroConfig('juggernaut', 'Juggernaut', 'hero_base', '9059', 'Bladeform Legacy')], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/juggernaut/juggernaut.vmdl_c')
    expect(body?.source).toContain('juggernaut_arcana')
    expect(body?.stripActivities).toEqual(expect.arrayContaining(['arcana', 'arcana_style']))
    const plain = archive.read(body!.target)!
    const installed = plannedBodyModel(archive, plain, body!)
    const stock = sequenceFacts(plain)
    const seq = sequenceFacts(installed)
    const target = (name: string) => seq.names[stock.names.indexOf(name)]
    expect(target('loadout_default_anim')).toBe('arcana_loadout_v3')
    expect(seq.acts('arcana_loadout_v3')).toContain('ACT_DOTA_LOADOUT')
    expect(seq.acts('arcana_loadout_v3')).not.toContain('arcana_style')
    expect(target('loadout_default_spawn_anim')).toBe('arcana_loadout_spawn_v2')
    expect(target('spawn01_anim')).toBe('arcana_spawn')
    expect(seq.acts('arcana_spawn')).toContain('ACT_DOTA_SPAWN')
    expect(seq.acts('arcana_spawn')).not.toContain('arcana')
    expect(target('idle_spin_sword')).toBe('idle_agg_spin_sword')
    expect(target('idle2_anim')).toBe('idle2_reverse_rare')
    expect(seq.acts('idle_reverse_injured')).toEqual(expect.arrayContaining(['ACT_DOTA_IDLE', 'injured']))
  })

  it('Lina Fiery Soul: пламя сжигает старую стойку, но оставляет стойку с огнём и эмоцию на лице', () => {
    const plan = planPack([heroConfig('lina', 'Lina', 'hero_base', '4794', 'Fiery Soul of the Slayer')], data, archive)
    const body = plan.files.find((f) => f.target === 'models/heroes/lina/lina.vmdl_c')
    const plain = archive.read(body!.target)!
    const installed = plannedBodyModel(archive, plain, body!)
    const stock = sequenceFacts(plain)
    const seq = sequenceFacts(installed)
    expect(seq.names[stock.names.indexOf('loadout')]).toBe('loadout_fierysoul_anim')
    expect(seq.acts('loadout_fierysoul_anim')).toEqual(['ACT_DOTA_LOADOUT'])
    expect(seq.acts('loadout')).not.toContain('ACT_DOTA_LOADOUT')
    expect(seq.acts('loadout_alt_facial')).toEqual(['ACT_DOTA_LOADOUT'])
    expect(seq.names[stock.names.indexOf('loadout_spawn')]).toBe('loadout_spawn_fiery_soul')
    expect(seq.acts('loadout_spawn_fiery_soul')).toEqual(expect.arrayContaining(['ACT_DOTA_SPAWN', 'loadout']))
  })

  it('Anti-Mage Kirin: активный модификатор персоны не стирает стоковые анимации', () => {
    const slot = data.heroes.antimage.slots.find((s) => s.itemIds.includes('34227'))!
    const plan = planPack([heroConfig('antimage', 'Anti-Mage', slot.id, '34227', 'Кириновые наплечники и пояс')], data, archive)
    expect(plan.errors).toEqual([])
    const body = plan.files.find((f) => f.target === 'models/heroes/antimage/antimage.vmdl_c')
    const plain = archive.read(body!.target)!
    const installed = plannedBodyModel(archive, plain, body!)
    const stock = sequenceFacts(plain)
    const seq = sequenceFacts(installed)
    const target = (name: string) => seq.names[stock.names.indexOf(name)]
    expect(target('idle_anim')).toBe('idle')
    expect(seq.acts('idle')).toContain('ACT_DOTA_IDLE')
    expect(target('attack_anim')).toBe('attack')
    expect(seq.acts('attack')).toContain('ACT_DOTA_ATTACK')
    expect(target('run_anim')).toBe('run')
    expect(seq.acts('run')).toContain('ACT_DOTA_RUN')
  })

  it('Ландшафт: ссылки внутри карты переименовываются из maps/dota_<word> в maps/dota', () => {
    const mapsDir = path.join(path.dirname(STOCK), 'maps')
    const built = buildTerrainVpk(path.join(mapsDir, 'dota_spring.vpk'), 'spring')
    expect(built.entries).toContain('maps/dota.vmap_c')
    expect(built.entries.some((p) => /dota_spring/i.test(p))).toBe(false)
    const temp = path.join(os.tmpdir(), `dc-terrain-${process.pid}.vpk`)
    fs.writeFileSync(temp, built.buffer)
    try {
      const map = new VpkArchive(temp)
      const vmapRefs = references(map.read('maps/dota.vmap_c')!)
      expect(vmapRefs.some((r) => r.toLowerCase().startsWith('maps/dota/entities/'))).toBe(true)
      expect(vmapRefs.every((r) => !/dota_spring/i.test(r))).toBe(true)
      const world = map.read('maps/dota/world.vwrld_c')
      if (world) expect(references(world).every((r) => !/dota_spring/i.test(r))).toBe(true)
      map.close()
    } finally {
      fs.rmSync(temp, { force: true })
    }
  })

  it('Курьеры: меняются все четыре стоковые модели (Radiant/Dire, земля/полёт), нумеруются под донки и получают skin', () => {
    const courierConfig = (itemId: string, itemName: string): PackConfig => ({
      id: `cfg:couriers:${itemId}`, category: 'couriers', targetId: itemId, title: itemName, subtitle: '', imageUrl: '', createdAt: 1, updatedAt: 1,
      selections: [{ itemId, itemName, imageUrl: '', support: 'full' }]
    })
    const targets: Record<string, string> = {
      'models/props_gameplay/donkey.vmdl_c': 'courierGround',
      'models/props_gameplay/donkey_dire.vmdl_c': 'courierGroundDire',
      'models/props_gameplay/donkey_wings.vmdl_c': 'courierFlying',
      'models/props_gameplay/donkey_dire_wings.vmdl_c': 'courierFlyingDire'
    }
    const drodo = data.items['10003']!
    const drodoPlan = planPack([courierConfig('10003', drodo.name)], data, archive)
    expect(drodoPlan.errors).toEqual([])
    const courierModels = drodoPlan.files.filter((f) => f.kind === 'model')
    expect(courierModels.length).toBeGreaterThan(400)
    for (const [target, field] of Object.entries(targets)) {
      const file = drodoPlan.files.find((f) => f.target === target)
      const expected = (drodo.apply as any)[field] as string
      expect(file?.source, target).toBe(expected.toLowerCase().replace(/\.vmdl$/, '.vmdl_c'))
      expect(file?.renumberSequences, target).toBe(true)
    }
    // The match may load an equipped courier's own item path instead of Default Courier's donkey.
    // That path must show the selected look too, not the inventory courier left behind.
    const paidCourierPath = 'models/courier/baby_rosh/babyroshan.vmdl_c'
    expect(drodoPlan.files.find((f) => f.target === paidCourierPath)?.source)
      .toBe(drodo.apply.courierGround!.toLowerCase().replace(/\.vmdl$/, '.vmdl_c'))
    expect(drodoPlan.files.find((f) => f.target === paidCourierPath)?.renumberSequences).toBe(true)
    const styledCourierPath = 'models/courier/smeevil_mammoth/smeevil_mammoth.vmdl_c'
    expect(data.items['10174']?.apply.courierModelPaths?.some((p) => p.path.toLowerCase() === 'models/courier/smeevil_mammoth/smeevil_mammoth.vmdl')).toBe(true)
    expect(drodoPlan.files.find((f) => f.target === styledCourierPath)?.source)
      .toBe(drodo.apply.courierGround!.toLowerCase().replace(/\.vmdl$/, '.vmdl_c'))
    expect(drodoPlan.files.find((f) => f.target === styledCourierPath)?.renumberSequences).toBe(true)
    // A courier with distinct Dire models puts its Dire models on the Dire stock paths.
    const distinct = Object.values(data.items).find((it) => it.prefab === 'courier' && !it.baseItem && it.apply.courierGroundDire && it.apply.courierGroundDire !== it.apply.courierGround)!
    const distinctPlan = planPack([courierConfig(distinct.id, distinct.name)], data, archive)
    expect(distinctPlan.files.find((f) => f.target === 'models/props_gameplay/donkey_dire.vmdl_c')?.source)
      .toBe(distinct.apply.courierGroundDire!.toLowerCase().replace(/\.vmdl$/, '.vmdl_c'))
    expect(distinctPlan.files.find((f) => f.target === 'models/props_gameplay/donkey.vmdl_c')?.source)
      .toBe(distinct.apply.courierGround!.toLowerCase().replace(/\.vmdl$/, '.vmdl_c'))
    const sharedTeamPath = Object.values(data.items)
      .filter((it) => it.prefab === 'courier')
      .flatMap((it) => it.apply.courierModelPaths || [])
      .find((model, _index, all) => all.some((other) =>
        other.path.toLowerCase() === model.path.toLowerCase()
        && other.kind === model.kind
        && other.dire !== model.dire
      ))
    expect(sharedTeamPath).toBeDefined()
    const sharedTarget = sharedTeamPath!.path.toLowerCase().replace(/\.vmdl$/, '.vmdl_c')
    const sharedSource = sharedTeamPath!.kind === 'ground' ? distinct.apply.courierGround : distinct.apply.courierFlying
    expect(distinctPlan.files.find((f) => f.target === sharedTarget)?.source)
      .toBe(sharedSource!.toLowerCase().replace(/\.vmdl$/, '.vmdl_c'))
    // Skin couriers carry their material set.
    const golden = data.items['10096']!
    expect(golden.apply.skin).toBeGreaterThan(0)
    const goldenPlan = planPack([courierConfig('10096', golden.name)], data, archive)
    expect(goldenPlan.files.find((f) => f.target === 'models/props_gameplay/donkey.vmdl_c')?.skin).toBe(golden.apply.skin)
    // Star Ladder Grillhound has no bind pose of its own; it still numbers under the donkey.
    const star = data.items['10159']!
    const starSource = star.apply.courierGround!.toLowerCase().replace(/\.vmdl$/, '.vmdl_c')
    expect(numberedAs(archive.read(starSource)!, archive.read('models/props_gameplay/donkey.vmdl_c')!)).not.toBeNull()
  })

  it('обложки категорий: у каждой не-геройской категории есть до трёх предметов с иконками', () => {
    for (const category of CATEGORY_DEFS.filter((c) => c.id !== 'heroes')) {
      const picked = selectCategoryPreviewItems(data, category.id)
      expect(picked.length, category.id).toBeGreaterThan(0)
      expect(picked.length, category.id).toBeLessThanOrEqual(3)
      expect(new Set(picked.map((i) => i.id)).size, category.id).toBe(picked.length)
      for (const item of picked) expect(item.imageInventory, `${category.id}: ${item.id}`).toBeTruthy()
    }
    expect(selectCategoryPreviewItems(data, 'heroes')).toEqual([])
  })

})
