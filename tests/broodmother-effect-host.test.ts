import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog } from '../src/main/catalog/build'
import { modelAttachmentBones } from '../src/main/game/model-attachments'
import { modelParticleEntries } from '../src/main/game/model-particles'
import { modelBindBonePositions } from '../src/main/game/model-static-wearable'
import { bindMoveBetween, movedSnapshot, snapshotBindFit, snapshotSkinPoints } from '../src/main/game/model-snapshot-bones'
import { readKv3, numberOf, type Kv3Node } from '../src/main/game/kv3'
import { resourceBlock } from '../src/main/game/resource'
import { PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const BROOD_HERO = 'models/heroes/broodmother/broodmother.vmdl_c'
const BROOD_HAIR = 'models/heroes/broodmother/broodmother_hair.vmdl_c'
const BROOD_ABDOMEN = 'models/heroes/broodmother/broodmother_abdomen.vmdl_c'
const BROOD_BACK = 'models/items/broodmother/strangling_gloom_back/strangling_gloom_back.vmdl_c'
const HEAD_PARTICLE = 'particles/econ/items/broodmother/bm_cc_2022_head/bm_cc_2022_head.vpcf'
const BACK_PARTICLE = 'particles/econ/items/broodmother/bm_cc_2022_back/bm_cc_2022_back.vpcf'
const BACK_SNAPSHOT = 'particles/models/items/broodmother/strangling_gloom_back/strangling_gloom_back/strangling_gloom_back_fx.vsnap_c'

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)
const items = (n: Kv3Node | undefined) => (n?.kind === 'array' ? n.items : [])
const textOf = (n: Kv3Node | undefined) => (n?.kind === 'string' ? n.value : '')
const numOf = (kv: Parameters<typeof numberOf>[0], n: Kv3Node | undefined): number => (n?.kind === 'number' ? numberOf(kv, n) : NaN)

function snapshotBones(snapshot: Buffer): string[] {
  const kv = readKv3(resourceBlock(snapshot, 'DATA').data)
  return items(member(kv.root, 'string_list')).map(textOf)
}

async function installConfig(
  archive: VpkArchive,
  data: CatalogData,
  targetId: string,
  title: string,
  selections: Array<{ slot: string; itemId: string }>,
  check: (installed: VpkArchive) => void
): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-install-'))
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
    db.saveConfig({
      category: 'heroes', targetId, title, subtitle: '', imageUrl: '',
      selections: selections.map(({ slot, itemId }) => ({ slot, itemId, itemName: data.items[itemId].name, imageUrl: '', support: 'full' }))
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

describe.skipIf(!fs.existsSync(STOCK))('Broodmother: эффект сета Widow of the Undermount Gloom остаётся на теле', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('снимок дыма спины лежит в bind-пространстве модели предмета, а не тела героя', () => {
    const original = archive.read(BACK_SNAPSHOT)!
    const points = snapshotSkinPoints(original)
    expect(points.length).toBeGreaterThan(0)
    const itemPlaces = modelBindBonePositions(archive.read(BROOD_BACK)!)
    const heroPlaces = modelBindBonePositions(archive.read(BROOD_HERO)!)
    const fitItem = snapshotBindFit(points, itemPlaces)
    const fitHero = snapshotBindFit(points, heroPlaces)
    expect(fitItem).not.toBeNull()
    expect(fitHero).not.toBeNull()
    // Точки снимка заметно ближе к костям спины модели предмета, чем к телу героя.
    expect(fitHero! - fitItem!).toBeGreaterThan(20)
    // Кости снимка, несущие вес, есть в скелете предмета.
    expect(itemPlaces.has('butt_r1c0')).toBe(true)
    // Перенос снимка в bind-позу тела героя — поворот на четверть влево (корень предмета
    // повёрнут на -90°), сдвиг почти нулевой; после переноса точки так же близки к телу героя.
    const move = bindMoveBetween(itemPlaces, heroPlaces)
    expect(move).not.toBeNull()
    expect(move!.turns).toBe(1)
    expect(Math.abs(move!.by[0]) + Math.abs(move!.by[1]) + Math.abs(move!.by[2])).toBeLessThan(1)
    const moved = movedSnapshot(original, move!)!
    expect(moved).not.toBeNull()
    const movedPoints = snapshotSkinPoints(moved)
    expect(movedPoints.length).toBe(points.length)
    const p0 = points[0].position
    const m0 = movedPoints[0].position
    expect(m0[0]).toBeCloseTo(-p0[1] + move!.by[0], 1)
    expect(m0[1]).toBeCloseTo(p0[0] + move!.by[1], 1)
    expect(m0[2]).toBeCloseTo(p0[2] + move!.by[2], 1)
    expect(snapshotBindFit(movedPoints, heroPlaces)!).toBeCloseTo(fitItem!, 0)
  }, 60000)

  it('установка сета переносит дым спины на тело героя и пересобирает снимок в bind-позу тела', async () => {
    expect(data.items['19780'].name).toBe('Widow of the Undermount Gloom - Back')
    const originalPoint = snapshotSkinPoints(archive.read(BACK_SNAPSHOT)!)[0].position
    await installConfig(archive, data, 'broodmother', 'Broodmother', [
      { slot: 'head', itemId: '19779' },
      { slot: 'back', itemId: '19780' },
      { slot: 'legs', itemId: '19777' },
      { slot: 'ability1', itemId: '19775' },
      { slot: 'misc', itemId: '19776' }
    ], (installed) => {
      // Дым спины висит на теле героя (в матче модель предмета вшивается в него), а не на
      // отдельной модели живота, чей скелет игра при этом не сохраняет.
      const body = installed.read(BROOD_HERO)
      expect(body).not.toBeNull()
      const bodyParticles = modelParticleEntries(body!).map((p) => p.path)
      expect(bodyParticles).toContain(BACK_PARTICLE)
      expect(bodyParticles).not.toContain(HEAD_PARTICLE)
      const abdomen = installed.read(BROOD_ABDOMEN)
      expect(abdomen).not.toBeNull()
      expect(modelParticleEntries(abdomen!).map((p) => p.path)).not.toContain(BACK_PARTICLE)
      // Глаза — на модели головы, её крепления eye_* на месте.
      const hair = installed.read(BROOD_HAIR)
      expect(hair).not.toBeNull()
      expect(modelParticleEntries(hair!).map((p) => p.path)).toContain(HEAD_PARTICLE)
      expect([...modelAttachmentBones(hair!).keys()]).toEqual(expect.arrayContaining(['eye_a', 'eye_b', 'eye_c', 'eye_d']))
      // Снимок перенесён в bind-позу тела героя: та же четверть поворота, кости снимка
      // разрешаются в скелете тела (root и butt_*), точки остаются над спиной.
      const snapshot = installed.read(BACK_SNAPSHOT)
      expect(snapshot).not.toBeNull()
      const bones = snapshotBones(snapshot!).map((n) => n.toLowerCase())
      expect(bones).toEqual(expect.arrayContaining(['root', 'butt_r0c0', 'butt_r1c0', 'butt_r2c0', 'butt_end']))
      const moved = snapshotSkinPoints(snapshot!)
      expect(moved.length).toBe(66)
      const p = moved[0].position
      expect(p[0]).toBeCloseTo(-originalPoint[1], 0)
      expect(p[1]).toBeCloseTo(originalPoint[0], 0)
      expect(p[2]).toBeCloseTo(originalPoint[2], 0)
      const bodyPlaces = modelBindBonePositions(body!)
      expect(snapshotBindFit(moved, bodyPlaces)!).toBeLessThan(60)
    })
  }, 180000)

  it('снимок, снятый с тела героя, по-прежнему остаётся на теле (Golden Nether Lord\u2019s Hat)', async () => {
    const PUGNA_PARTICLE = 'particles/econ/items/pugna/pugna_ward_golden_nether_lord/pugna_gold_ambient_hat.vpcf'
    await installConfig(archive, data, 'pugna', 'Pugna', [{ slot: 'head', itemId: '7460' }], (installed) => {
      const body = installed.read('models/heroes/pugna/pugna.vmdl_c')
      expect(body).not.toBeNull()
      expect(modelParticleEntries(body!).map((p) => p.path)).toContain(PUGNA_PARTICLE)
      const head = installed.read('models/heroes/pugna/pugna_head.vmdl_c')
      expect(head).not.toBeNull()
      expect(modelParticleEntries(head!).map((p) => p.path)).not.toContain(PUGNA_PARTICLE)
    })
  }, 180000)
})
