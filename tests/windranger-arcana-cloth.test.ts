import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog, compiledPathFor } from '../src/main/catalog/build'
import { clothControlBones, hasCloth } from '../src/main/game/model-cloth'
import { modelBoneNames } from '../src/main/game/model-attachments'
import { resourceBlocks } from '../src/main/game/resource'
import { PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const ARCANA = '13806'
const ARCANA_CAPE = '13804'
const RAW_CAPE = 'models/items/windrunner/windrunner_arcana/wr_arcana_cape.vmdl_c'
const STOCK_CAPE = 'models/heroes/windrunner/windrunner_cape.vmdl_c'
const STOCK_BODY = 'models/heroes/windrunner/windrunner.vmdl_c'

describe.skipIf(!fs.existsSync(STOCK))('Windranger: ткань плаща арканы не теряется при установке', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  /** Устанавливает выбранные предметы Windranger во временную песочницу и отдаёт собранный pak. */
  async function withInstalled(
    selections: Array<{ slot: string; itemId: string }>,
    check: (installed: VpkArchive) => void
  ): Promise<void> {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-wr-cloth-'))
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
      const item = (id: string) => data.items[id]
      db.saveConfig({
        category: 'heroes', targetId: 'windrunner', title: 'Windranger', subtitle: '', imageUrl: '',
        selections: selections.map((s) => ({
          slot: s.slot,
          itemId: s.itemId,
          itemName: item(s.itemId).name,
          imageUrl: '',
          support: 'full'
        }))
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      check(installed)
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }

  it('Cape of the Rising Gale: кости симуляции ткани и физика плаща остаются в модели', () => {
    const rawCape = archive.read(RAW_CAPE)
    expect(rawCape).not.toBeNull()
    expect(hasCloth(rawCape!)).toBe(true)
    const controls = clothControlBones(rawCape!)
    expect(controls).toContain('arcana_cape_base_0_l')
    expect(controls).toContain('arcana_cape_tail_a_5_r')
    expect(controls).toContain('cape_l_01_jnt')
    expect(controls.some((name) => name.startsWith('$'))).toBe(false)
    expect(clothControlBones(null)).toEqual([])
  }, 30000)

  it('аркана + плащ: плащ пишется сырым (PHYS/AGRP на месте), а его кости ткани есть у тела героя', async () => {
    await withInstalled([
      { slot: 'hero_base', itemId: ARCANA },
      { slot: 'back', itemId: ARCANA_CAPE }
    ], (installed) => {
      const rawCape = archive.read(RAW_CAPE)!
      const cape = installed.read(STOCK_CAPE)
      const body = installed.read(STOCK_BODY)
      expect(cape).not.toBeNull()
      expect(body).not.toBeNull()
      // Раньше плащ запекался в статический меш без PHYS — в игре он замирал.
      expect(cape!.equals(rawCape)).toBe(true)
      expect(hasCloth(cape!)).toBe(true)
      expect(resourceBlocks(cape!).some((b) => b.name === 'PHYS')).toBe(true)
      expect(resourceBlocks(cape!).some((b) => b.name === 'AGRP')).toBe(true)
      // Тело арканы сохраняет собственную симуляцию ткани и несёт все контрольные кости плаща.
      expect(hasCloth(body!)).toBe(true)
      const bodyBones = modelBoneNames(body!)
      const missing = clothControlBones(cape!).filter((name) => !bodyBones.has(name))
      expect(missing).toEqual([])
      expect(bodyBones.has('arcana_cape_base_0_l')).toBe(true)
      expect(bodyBones.has('arcana_cape_tail_a_end_r')).toBe(true)
    })
  }, 120000)

  it('плащ без общих костей ткани у героя по-прежнему запекается статически', async () => {
    // Spine of the Westwood (refit для арканы): его кости ткани (cape_upper_*, cape_main_*) не входят
    // в скелет тела Windranger, поэтому модель, как и раньше, запекается в статический меш.
    const westwood = data.items['30970']
    expect(westwood?.apply.model).toBeTruthy()
    const rawBack = archive.read(compiledPathFor(westwood.apply.model!))
    expect(hasCloth(rawBack!)).toBe(true)
    await withInstalled([
      { slot: 'hero_base', itemId: ARCANA },
      { slot: 'back', itemId: '30970' }
    ], (installed) => {
      const baked = installed.read(STOCK_CAPE)
      expect(baked).not.toBeNull()
      expect(hasCloth(baked!)).toBe(false)
      expect(resourceBlocks(baked!).some((b) => b.name === 'PHYS')).toBe(false)
      expect(resourceBlocks(baked!).some((b) => b.name === 'MDAT')).toBe(true)
    })
  }, 120000)
})
