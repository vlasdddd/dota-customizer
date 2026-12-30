import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { BLADE_OF_TEARS_BURNING_ID, TRAIL_OF_BURNING_DOOM_PARTICLE, buildCatalog } from '../src/main/catalog/build'
import { modelParticleEntries } from '../src/main/game/model-particles'
import { references } from '../src/main/game/resource'
import { planPack } from '../src/main/pack/planner'
import { PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const MORPH_BODY = 'models/heroes/morphling/morphling.vmdl_c'
const BLADE_MODEL = 'models/items/morphling/ethereal_blade/ethereal_blade.vmdl_c'
const ETHEREAL_AMBIENT = 'particles/econ/items/morphling/morphling_ethereal/morphling_ethereal_ambient.vpcf'

function morphConfig(data: CatalogData, armsItemId: string): any {
  const selections: Array<[string, string]> = [
    ['head', '19164'],
    ['shoulder', '19168'],
    ['arms', armsItemId],
    ['back', '19163'],
    ['misc', '19167']
  ]
  return {
    id: 'cfg:heroes:morphling',
    category: 'heroes',
    targetId: 'morphling',
    title: 'Morphling',
    subtitle: '',
    imageUrl: '',
    createdAt: 1,
    updatedAt: 1,
    selections: selections.map(([slot, itemId]) => ({
      slot,
      itemId,
      itemName: data.items[itemId]?.name || itemId,
      imageUrl: '',
      support: 'full'
    }))
  }
}

describe.skipIf(!fs.existsSync(STOCK))('Morphling: Blade of Tears с Trail of Burning Doom', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('в каталоге есть отдельные «горящие» клинки с частицей Trail of Burning Doom', () => {
    const item = data.items[BLADE_OF_TEARS_BURNING_ID]
    expect(item).toBeDefined()
    expect(item.name).toBe('Blade of Tears — Trail of Burning Doom')
    expect(item.rarity).toBe('immortal')
    expect(item.heroIds).toEqual(['morphling'])
    expect(item.slot).toBe('arms')
    expect(item.apply.model).toBe('models/items/morphling/ethereal_blade/ethereal_blade.vmdl')
    expect(item.apply.particleCreate.map((p) => p.path)).toEqual([ETHEREAL_AMBIENT, TRAIL_OF_BURNING_DOOM_PARTICLE])
    // Обычный Blade of Tears не меняется и не получает чужой эффект.
    const plain = data.items['6833']
    expect(plain.apply.particleCreate.map((p) => p.path)).toEqual([ETHEREAL_AMBIENT])
    const arms = data.heroes.morphling.slots.find((s) => s.id === 'arms')!
    expect(arms.itemIds).toContain('6833')
    expect(arms.itemIds).toContain(BLADE_OF_TEARS_BURNING_ID)
  }, 120000)

  it('план Morphling вливает частицу Trail of Burning Doom в модель героя', () => {
    const plan = planPack([morphConfig(data, BLADE_OF_TEARS_BURNING_ID)], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.plans[0].status).toBe('ready')
    const body = plan.files.find((f) => f.target === MORPH_BODY)
    expect(body).toBeDefined()
    expect(body?.injectParticles).toContain(TRAIL_OF_BURNING_DOOM_PARTICLE)
    expect(body?.injectParticles).toContain(ETHEREAL_AMBIENT)
    expect(body?.mergeModels).toContain(BLADE_MODEL)
    // Обычные клинки без самоцвета не получают Trail of Burning Doom.
    const plainPlan = planPack([morphConfig(data, '6833')], data, archive)
    const plainBody = plainPlan.files.find((f) => f.target === MORPH_BODY)
    expect(plainBody?.injectParticles).toContain(ETHEREAL_AMBIENT)
    expect(plainBody?.injectParticles).not.toContain(TRAIL_OF_BURNING_DOOM_PARTICLE)
  }, 120000)

  it('установка Morphling пишет частицу в модель героя и ссылается на неё в ресурсах', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-morph-blade-'))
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
      db.saveConfig(morphConfig(data, BLADE_OF_TEARS_BURNING_ID))
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const body = installed.read(MORPH_BODY)
      expect(body).not.toBeNull()
      const particles = modelParticleEntries(body!).map((p) => p.path)
      expect(particles).toContain(TRAIL_OF_BURNING_DOOM_PARTICLE)
      expect(particles).toContain(ETHEREAL_AMBIENT)
      // Ссылка на частицу должна быть и в таблице ресурсов модели (RERL).
      expect(references(body!).some((r) => /courier_trail_lava\/courier_trail_lava\.vpcf/i.test(r))).toBe(true)
      // Замена Adaptive Strike из Blade of Tears остаётся на месте.
      expect(installed.read('particles/units/heroes/hero_morphling/morphling_adaptive_strike.vpcf_c')).not.toBeNull()
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 180000)
})
