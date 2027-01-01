import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog } from '../src/main/catalog/build'
import { readKv3, numberOf, type Kv3Node } from '../src/main/game/kv3'
import { resourceBlock, resourceBlocks } from '../src/main/game/resource'
import { nameHash, withStockHitboxes } from '../src/main/game/model-hitboxes'
import { PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const WISP_BODY = 'models/heroes/wisp/wisp.vmdl_c'
const IO_ARCANA = 'models/items/io/io_ti7/io_ti7.vmdl_c'
const IO_ALTAR = 'models/items/io/io_calavera/io_calavera.vmdl_c'

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)
const items = (n: Kv3Node | undefined) => (n?.kind === 'array' ? n.items : [])
const textOf = (n: Kv3Node | undefined) => (n?.kind === 'string' ? n.value : '')
const numOf = (kv: Parameters<typeof numberOf>[0], n: Kv3Node | undefined): number => (n?.kind === 'number' ? numberOf(kv, n) : NaN)

interface HitboxSetInfo { name: string; boxes: Array<{ bone: string; boneHash: number; min: number[]; max: number[] }> }

function hitboxSets(model: Buffer): HitboxSetInfo[] {
  const blocks = resourceBlocks(model).filter((b) => b.name === 'MDAT')
  for (let i = 0; i < blocks.length; i++) {
    const kv = readKv3(resourceBlock(model, 'MDAT', i).data)
    const sets = items(member(kv.root, 'm_hitboxsets'))
    if (!sets.length) continue
    return sets.map((set) => {
      const value = member(set, 'value')
      return {
        name: textOf(member(value, 'm_name')),
        boxes: items(member(value, 'm_HitBoxes')).map((box) => ({
          bone: textOf(member(box, 'm_sBoneName')),
          boneHash: numOf(kv, member(box, 'm_nBoneNameHash')),
          min: items(member(box, 'm_vMinBounds')).map((n) => numOf(kv, n)),
          max: items(member(box, 'm_vMaxBounds')).map((n) => numOf(kv, n))
        }))
      }
    })
  }
  return []
}

function boneFlag(model: Buffer, bone: string): number {
  const kv = readKv3(resourceBlock(model, 'DATA').data)
  const sk = member(kv.root, 'm_modelSkeleton')
  const names = items(member(sk, 'm_boneName')).map(textOf)
  const flags = items(member(sk, 'm_nFlag'))
  const at = names.findIndex((n) => n.toLowerCase() === bone.toLowerCase())
  return at >= 0 ? numOf(kv, flags[at]) : NaN
}

describe.skipIf(!fs.existsSync(STOCK))('Io: хитбоксы для выбора и атаки в матче', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('аркана Io (io_ti7) идёт без хитбоксов; withStockHitboxes переносит их из стоковой модели', () => {
    const stock = archive.read(WISP_BODY)!
    const arcana = archive.read(IO_ARCANA)!
    expect(hitboxSets(arcana)).toEqual([])
    const stockSets = hitboxSets(stock)
    expect(stockSets.map((s) => s.name)).toEqual(['default', 'select_low', 'select_high', 'hands', 'head'])

    const fixed = withStockHitboxes(arcana, stock)
    expect(fixed).not.toBe(arcana)
    const sets = hitboxSets(fixed)
    expect(sets.map((s) => s.name)).toEqual(['default', 'select_low', 'select_high', 'hands', 'head'])
    const rootHash = nameHash('root_immortal')
    for (const set of sets) {
      expect(set.boxes.length).toBe(1)
      expect(set.boxes[0].bone).toBe('root_immortal')
      expect(set.boxes[0].boneHash).toBe(rootHash)
    }
    // Размеры стоковых боксов сохранены (в локальном пространстве корневой кости).
    expect(sets[0].boxes[0].min).toEqual(stockSets[0].boxes[0].min)
    expect(sets[0].boxes[0].max).toEqual(stockSets[0].boxes[0].max)
    // Кости выставлен флаг хитбокса (0x100), как у стоковой модели.
    expect(boneFlag(fixed, 'root_immortal') & 0x100).toBe(0x100)
    expect(boneFlag(stock, 'root') & 0x100).toBe(0x100)
    // Повторный вызов и модель с уже готовыми хитбоксами не меняются.
    expect(withStockHitboxes(fixed, stock)).toBe(fixed)
    expect(withStockHitboxes(stock, stock)).toBe(stock)
    expect(hitboxSets(archive.read(IO_ALTAR)!).map((s) => s.boxes[0].bone)).toContain('io_muerta_root')
  }, 60000)

  it('установка Io с арканой пишет модель с хитбоксами на корневой кости арканы', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-wisp-hitbox-'))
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
      const item = data.items['9235']
      db.saveConfig({
        category: 'heroes', targetId: 'wisp', title: 'Io', subtitle: '', imageUrl: '',
        selections: [{ slot: 'head', itemId: '9235', itemName: item.name, imageUrl: '', support: 'full' }]
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const body = installed.read(WISP_BODY)
      expect(body).not.toBeNull()
      const sets = hitboxSets(body!)
      expect(sets.map((s) => s.name)).toEqual(['default', 'select_low', 'select_high', 'hands', 'head'])
      for (const set of sets) {
        expect(set.boxes.length).toBeGreaterThan(0)
        for (const box of set.boxes) {
          expect(box.bone).toBe('root_immortal')
          expect(box.boneHash).toBe(nameHash('root_immortal'))
        }
      }
      expect(boneFlag(body!, 'root_immortal') & 0x100).toBe(0x100)
      // Модель по-прежнему является аркадной моделью (не заменена стоковой).
      expect(body!.length).toBeGreaterThan(archive.read(IO_ARCANA)!.length)
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 180000)
})
