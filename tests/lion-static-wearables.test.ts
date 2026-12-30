import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog } from '../src/main/catalog/build'
import { resourceBlocks } from '../src/main/game/resource'
import { modelBoneNames } from '../src/main/game/model-attachments'
import {
  modernStaticWearableForHost,
  prepareModernWearableCodec,
  staticWearableForHost,
  withAgrpFromDataSkeleton
} from '../src/main/game/model-static-wearable'
import { PackInstaller } from '../src/main/pack/installer'
import { Db } from '../src/main/db'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const LION_BODY = 'models/heroes/lion/lion.vmdl_c'
const LION_ARMS = 'models/heroes/lion/lion_demonarm.vmdl_c'
const LION_CAPE = 'models/heroes/lion/lion_cape.vmdl_c'
const RAW_ARMS = 'models/items/lion/lion_dungeon_poacher_arms/lion_dungeon_poacher_arms.vmdl_c'
const RAW_CAPE = 'models/items/lion/mana_drain_immortal/mesh/mana_drain_immortal_model.vmdl_c'

const blocksOf = (model: Buffer): Set<string> => new Set(resourceBlocks(model).map((b) => b.name))

/** Позиции выборки вершин из первого MBUF (по полю POSITION). */
function somePositions(model: Buffer): Array<[number, number, number]> {
  const block = resourceBlocks(model).find((b) => b.name === 'MBUF')
  if (!block) return []
  const raw = model.subarray(block.at, block.at + block.size)
  const u32 = (at: number) => raw.readUInt32LE(at)
  const vbAt = u32(0)
  const vbCount = u32(4)
  const out: Array<[number, number, number]> = []
  for (let i = 0; i < vbCount; i++) {
    const at = vbAt + i * 24
    const count = u32(at)
    const size = u32(at + 4) & 0x3ffffff
    const fieldsAt = at + 8 + u32(at + 8)
    const fieldCount = u32(at + 12)
    const dataStart = at + 16 + u32(at + 16)
    let pos = -1
    for (let k = 0; k < fieldCount; k++) {
      const fa = fieldsAt + k * 56
      const name = raw.toString('latin1', fa, fa + 32).replace(/\0.*$/, '').toUpperCase()
      if (name === 'POSITION') pos = u32(fa + 40)
    }
    if (pos < 0 || u32(at + 20) !== count * size) continue
    const step = Math.max(1, Math.floor(count / 300))
    for (let n = 0; n < count; n += step) {
      const p = dataStart + n * size + pos
      out.push([raw.readFloatLE(p), raw.readFloatLE(p + 4), raw.readFloatLE(p + 8)])
    }
  }
  return out
}

describe.skipIf(!fs.existsSync(STOCK))('Lion: наряды запекаются в статические модели на костях тела', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(async () => {
    await prepareModernWearableCodec()
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('наручи с пушкой (сжатый MBUF, packed-нормали dxgi 42) переводятся в статический меш на костях Lion', () => {
    const host = archive.read(LION_BODY)!
    const raw = archive.read(RAW_ARMS)!
    const hostBones = modelBoneNames(host)
    expect(blocksOf(raw).has('AGRP')).toBe(true)
    const baked = staticWearableForHost(raw, host, { allowMultipleMeshes: true })
    expect(baked).not.toBe(raw)
    const blocks = blocksOf(baked)
    for (const removed of ['AGRP', 'PHYS', 'ANIM', 'ASEQ']) expect(blocks.has(removed), removed).toBe(false)
    expect(blocks.has('MDAT')).toBe(true)
    expect(blocks.has('MBUF')).toBe(true)
    const bones = [...modelBoneNames(baked)]
    expect(bones.length).toBeGreaterThan(0)
    expect(bones.filter((b) => !hostBones.has(b))).toEqual([])
    // Все вершины остались конечными числами (декодирование сжатых буферов и нормалей).
    for (const pos of somePositions(baked)) {
      for (const v of pos) expect(Number.isFinite(v)).toBe(true)
    }
    // Упакованные нормали (dxgi 42) переписаны в старый формат (dxgi 28), который ждёт комбайнер.
    const mbuf = baked.subarray(resourceBlocks(baked).find((b) => b.name === 'MBUF')!.at)
    const vb = mbuf.readUInt32LE(0)
    const fieldsAt = vb + 8 + mbuf.readUInt32LE(vb + 8)
    const formats = new Map<string, number>()
    for (let k = 0; k < mbuf.readUInt32LE(vb + 12); k++) {
      const fa = fieldsAt + k * 56
      formats.set(mbuf.toString('latin1', fa, fa + 32).replace(/\0.*$/, ''), mbuf.readUInt32LE(fa + 36))
    }
    expect(formats.get('NORMAL')).toBe(28)
  }, 60000)

  it('плащ Tyrian Mulctant Pall (современный MVTX/MIDX без AGRP) запекается статически с сохранением формы', () => {
    const host = archive.read(LION_BODY)!
    const raw = archive.read(RAW_CAPE)!
    const hostBones = modelBoneNames(host)
    const legacy = modernStaticWearableForHost(raw, host, { keepAgrp: true, preserveRestPose: true })
    expect(legacy).not.toBe(raw)
    // AGRP в исходной модели нет — он строится из DATA-скелета, чтобы запечь плащ на кости тела.
    expect(blocksOf(legacy).has('AGRP')).toBe(false)
    const staged = withAgrpFromDataSkeleton(legacy)
    expect(blocksOf(staged).has('AGRP')).toBe(true)
    const baked = staticWearableForHost(staged, host, { preserveRestPose: true, allowMultipleMeshes: true })
    expect(baked).not.toBe(legacy)
    const blocks = blocksOf(baked)
    for (const removed of ['AGRP', 'PHYS', 'ANIM', 'ASEQ', 'MVTX', 'MIDX']) expect(blocks.has(removed), removed).toBe(false)
    const bones = [...modelBoneNames(baked)]
    expect(bones.filter((b) => !hostBones.has(b))).toEqual([])
    // Отдыхающая поза — это исходная форма плаща (скелет DATA совпадает с bind-позой).
    const before = somePositions(legacy)
    const after = somePositions(baked)
    expect(before.length).toBeGreaterThan(0)
    expect(after.length).toBe(before.length)
    let maxDiff = 0
    for (let i = 0; i < before.length; i++) {
      const d = Math.hypot(before[i][0] - after[i][0], before[i][1] - after[i][1], before[i][2] - after[i][2])
      if (d > maxDiff) maxDiff = d
    }
    expect(maxDiff).toBeLessThan(0.05)
  }, 60000)

  it('установка Lion (Cannonroar Confessor - Arms + Tyrian Mulctant Pall) пишет оба наряда статическими', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-lion-static-'))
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
        category: 'heroes', targetId: 'lion', title: 'Lion', subtitle: '', imageUrl: '',
        selections: [
          { slot: 'arms', itemId: '25680', itemName: data.items['25680'].name, imageUrl: '', support: 'full' },
          { slot: 'back', itemId: '35385', itemName: data.items['35385'].name, imageUrl: '', support: 'full' }
        ]
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const body = installed.read(LION_BODY)
      const arms = installed.read(LION_ARMS)
      const cape = installed.read(LION_CAPE)
      expect(body).not.toBeNull()
      expect(arms).not.toBeNull()
      expect(cape).not.toBeNull()
      const bodyBones = modelBoneNames(body!)
      for (const [label, model, rawPath] of [['arms', arms!, RAW_ARMS], ['cape', cape!, RAW_CAPE]] as const) {
        const blocks = blocksOf(model)
        for (const removed of ['AGRP', 'PHYS', 'ANIM', 'ASEQ', 'MVTX', 'MIDX']) {
          expect(blocks.has(removed), `${label}: ${removed}`).toBe(false)
        }
        const missing = [...modelBoneNames(model)].filter((b) => !bodyBones.has(b))
        expect(missing, label).toEqual([])
        // Не «сырая» модель предмета: иначе в игре она ломается при объединении с телом.
        expect(model.equals(archive.read(rawPath)!), label).toBe(false)
      }
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 180000)
})
