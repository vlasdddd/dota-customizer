import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog } from '../src/main/catalog/build'
import { clothControlBones, hasCloth } from '../src/main/game/model-cloth'
import { modelBoneNames } from '../src/main/game/model-attachments'
import { resourceBlocks } from '../src/main/game/resource'
import { PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const RAW_CAPE = 'models/items/windrunner/windrunner_arcana/wr_arcana_cape.vmdl_c'
const STOCK_CAPE = 'models/heroes/windrunner/windrunner_cape.vmdl_c'
const STOCK_BODY = 'models/heroes/windrunner/windrunner.vmdl_c'
const STOCK_HEAD = 'models/heroes/windrunner/windrunner_head.vmdl_c'
const STOCK_SHOULDERS = 'models/heroes/windrunner/windrunner_shoulderpads.vmdl_c'

const hasBlock = (model: Buffer, name: string): boolean => resourceBlocks(model).some((b) => b.name === name)

describe.skipIf(!fs.existsSync(STOCK))('Windranger: плащ арканы сохраняет ткань, остальные наряды — статически запекаются', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  async function withInstalled(check: (installed: VpkArchive) => void): Promise<void> {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-wr-cape-'))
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
      // Полный набор Windranger из конфигурации пользователя.
      const selections: Array<[string, string]> = [
        ['head', '32650'],
        ['shoulder', '35990'],
        ['weapon', '13805'],
        ['offhand_weapon', '13808'],
        ['back', '13804'],
        ['hero_base', '13806']
      ]
      db.saveConfig({
        category: 'heroes', targetId: 'windrunner', title: 'Windranger', subtitle: '', imageUrl: '',
        selections: selections.map(([slot, itemId]) => ({
          slot,
          itemId,
          itemName: data.items[itemId].name,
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

  it('плащ «Cape of the Rising Gale» остаётся сырым с PHYS/AGRP, а волосы и плечи — статический меш', async () => {
    await withInstalled((installed) => {
      const rawCape = archive.read(RAW_CAPE)!
      const cape = installed.read(STOCK_CAPE)
      const body = installed.read(STOCK_BODY)
      const head = installed.read(STOCK_HEAD)
      const shoulders = installed.read(STOCK_SHOULDERS)
      expect(cape).not.toBeNull()
      expect(body).not.toBeNull()
      expect(head).not.toBeNull()
      expect(shoulders).not.toBeNull()

      // Плащ: исходная модель с симуляцией ткани (в игре двигается физикой, как настоящий предмет).
      expect(cape!.equals(rawCape)).toBe(true)
      expect(hasCloth(cape!)).toBe(true)
      expect(hasBlock(cape!, 'PHYS')).toBe(true)
      expect(hasBlock(cape!, 'AGRP')).toBe(true)

      // Тело арканы сохраняет собственную ткань и родные кости плаща.
      expect(hasCloth(body!)).toBe(true)
      const bodyBones = modelBoneNames(body!)
      for (const bone of ['arcana_cape_base_0_l', 'arcana_cape_tail_a_5_r', 'cape_l_01_jnt', 'cape_r_01_jnt']) {
        expect(bodyBones.has(bone), bone).toBe(true)
      }
      const nativeControls = clothControlBones(cape!).filter((b) => bodyBones.has(b))
      expect(nativeControls.length).toBeGreaterThanOrEqual(51)
      // Кости-«капюшон» плаща не дублируются в теле через overlay: их приносит сам сырой плащ.
      expect(bodyBones.has('arcana_hoodie_0')).toBe(false)
      expect(bodyBones.has('arcana_hoodie_end_r')).toBe(false)

      // Волосы и плечи — как в стабильной 0.1.7: статическая запеканка без PHYS/AGRP,
      // иначе в игре они растягиваются и ломают отображение героя.
      expect(hasBlock(head!, 'PHYS')).toBe(false)
      expect(hasBlock(head!, 'AGRP')).toBe(false)
      expect(hasBlock(head!, 'MDAT')).toBe(true)
      expect(hasBlock(shoulders!, 'PHYS')).toBe(false)
      expect(hasBlock(shoulders!, 'AGRP')).toBe(false)
      expect(hasBlock(shoulders!, 'MDAT')).toBe(true)

      // Каждая кость статически запечённых нарядов есть в скелете тела (иначе они отвалятся).
      for (const [label, baked] of [['head', head!], ['shoulders', shoulders!]] as const) {
        const missing = [...modelBoneNames(baked)].filter((bone) => !bodyBones.has(bone))
        expect(missing, label).toEqual([])
      }
    })
  }, 120000)
})
