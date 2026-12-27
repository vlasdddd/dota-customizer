import { describe, it, expect, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { staticWearableForHost } from '../src/main/game/model-static-wearable'
import { breakParticleCycles, PackInstaller } from '../src/main/pack/installer'
import { references, resourceBlock, resourceBlocks } from '../src/main/game/resource'
import { readKv3 } from '../src/main/game/kv3'
import { modelAttachmentBones, modelBoneNames } from '../src/main/game/model-attachments'
import { buildCatalog } from '../src/main/catalog/build'
import { Db } from '../src/main/db'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

/** Bounds of the first legacy single-mesh MBUF POSITION stream. */
function legacyPositionBounds(model: Buffer): { min: number[]; max: number[] } {
  const blocks = resourceBlocks(model)
  const vb = blocks.find((b) => b.name === 'MBUF')
  if (!vb) throw new Error('MBUF block missing')
  const raw = model.subarray(vb.at, vb.at + vb.size)
  const u32 = (at: number) => raw.readUInt32LE(at)
  const table = u32(0)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < u32(4); i++) {
    const at = table + i * 24
    const count = u32(at)
    const size = u32(at + 4) & 0x3ffffff
    const fieldsAt = at + 8 + u32(at + 8)
    const fieldCount = u32(at + 12)
    const dataStart = at + 16 + u32(at + 16)
    let posOffset = -1
    for (let k = 0; k < fieldCount; k++) {
      const fa = fieldsAt + k * 56
      if (raw.toString('latin1', fa, fa + 32).replace(/\0.*$/, '').toUpperCase() === 'POSITION') posOffset = u32(fa + 40)
    }
    if (posOffset < 0 || !count || !size) continue
    for (let n = 0; n < count; n++) {
      const p = dataStart + n * size + posOffset
      const xyz = [raw.readFloatLE(p), raw.readFloatLE(p + 4), raw.readFloatLE(p + 8)]
      for (let k = 0; k < 3; k++) {
        if (xyz[k] < min[k]) min[k] = xyz[k]
        if (xyz[k] > max[k]) max[k] = xyz[k]
      }
    }
  }
  return { min, max }
}

describe.skipIf(!fs.existsSync(STOCK))('Pudge fixes', () => {
  const archive = new VpkArchive(STOCK)
  const read = (p: string) => archive.read(p)!
  afterAll(() => archive.close())

  it('Golden Ripper hook is rebound to the arm weapon bone instead of the arcana hh_base hook motion', () => {
    const host = read('models/items/pudge/arcana/pudge_arcana_base.vmdl_c')
    const hook = read('models/items/pudge/harpoon_hook/mesh/harpoon_hook.vmdl_c')
    const out = staticWearableForHost(hook, host)
    expect(out).not.toBe(hook)
    expect(resourceBlocks(out).some((b) => b.name === 'AGRP' || b.name === 'ANIM')).toBe(false)
    const names = [...modelBoneNames(out)]
    expect(names).toContain('weapon_rt_1')
    expect(names).not.toContain('hh_base')
    expect(names).not.toContain('hh_base_bot')
    expect(names).not.toContain('hh_pronga_01')
    // The hook keeps its authored rest pose (inside the arm socket); the item's standalone
    // idle clip rotated it away from the hole.
    const rawBounds = legacyPositionBounds(hook)
    const bakedBounds = legacyPositionBounds(out)
    expect(bakedBounds.min.map((v) => Math.round(v))).toEqual(rawBounds.min.map((v) => Math.round(v)))
    expect(bakedBounds.max.map((v) => Math.round(v))).toEqual(rawBounds.max.map((v) => Math.round(v)))
  })

  it('Pudge arcana Dismember breaks the indirect recursion through its stock parent particles', () => {
    const target = 'particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf_c'
    const source = read('particles/econ/items/pudge/pudge_arcana/pudge_arcana_dismember_default.vpcf_c')
    const extra = new Map<string, { path: string; data: Buffer }>()
    const out = breakParticleCycles(target, source, archive as any, extra)

    expect(references(out)).not.toContain('particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf')
    const frozen = [...extra.values()].find((e) => e.path.includes('/dc_frozen/'))
    expect(frozen).toBeTruthy()
    expect(resourceBlock(frozen!.data, 'DATA').data.equals(resourceBlock(read(target), 'DATA').data)).toBe(true)
    const parents = [...extra.values()].filter((e) => /pudge_arcana_dismember_parent_[ab]_default\.vpcf_c$/i.test(e.path))
    expect(parents).toHaveLength(2)
    for (const parent of parents) {
      const refs = references(parent.data)
      expect(refs.some((r) => r.includes('/dc_frozen/'))).toBe(true)
      expect(refs).not.toContain('particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf')
    }
  })

  it('Golden Ripper bracer и финальная модель хука не возвращают кости hh_*, а эффект следует за weapon_rt_1', async () => {
    const host = read('models/items/pudge/arcana/pudge_arcana_base.vmdl_c')
    const bracer = read('models/items/pudge/harpoon_hook/mesh/harpoon_hook_bracer.vmdl_c')
    const staticBracer = staticWearableForHost(bracer, host)
    expect([...modelBoneNames(staticBracer)].some((n) => /^hh_/i.test(n))).toBe(false)

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-pudge-hook-'))
    let db: Db | null = null
    let installed: VpkArchive | null = null
    try {
      const data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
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
        category: 'heroes', targetId: 'pudge', title: 'Pudge', subtitle: '', imageUrl: '',
        selections: [
          { slot: 'weapon', itemId: '8038', itemName: "Golden Ripper's Reel", imageUrl: '', support: 'full' },
          { slot: 'hero_base', itemId: '7756', itemName: 'Feast of Abscession', imageUrl: '', support: 'full' }
        ]
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const hook = installed.read('models/heroes/pudge/righthook.vmdl_c')!
      const hookBones = modelBoneNames(hook)
      expect(hookBones.has('weapon_rt_1')).toBe(true)
      expect([...hookBones].some((n) => /^hh_/i.test(n))).toBe(false)
      expect(modelAttachmentBones(hook).get('attach_harpoon_base')).toEqual(['weapon_rt_1'])

      const snapPath = 'particles/models/items/pudge/harpoon_hook/mesh/harpoon_hook_new.vsnap_c'
      expect(installed.has(snapPath)).toBe(true)
      const snapRoot = readKv3(resourceBlock(installed.read(snapPath)!, 'DATA').data).root
      const names = snapRoot.kind === 'object' ? snapRoot.members.get('string_list') : undefined
      const snapBones = names?.kind === 'array' ? names.items.map((x) => x.kind === 'string' ? x.value : '') : []
      expect(snapBones.some((n) => /^hh_/i.test(n))).toBe(false)
      expect(snapBones.some((n) => n === 'weapon_rt_1')).toBe(true)
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 30000)
})
