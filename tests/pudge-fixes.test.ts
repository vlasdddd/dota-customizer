import { describe, it, expect, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VpkArchive } from '../src/main/game/vpk'
import { staticWearableForHost } from '../src/main/game/model-static-wearable'
import { breakParticleCycles, PackInstaller } from '../src/main/pack/installer'
import { references, resourceBlock, resourceBlocks } from '../src/main/game/resource'
import { readKv3, numberOf } from '../src/main/game/kv3'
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

/** Sequence names in local order and their activity lists, read from ASEQ. */
function sequenceFacts(model: Buffer): { names: string[]; activity: (name: string) => string[] } {
  const kv = readKv3(resourceBlock(model, 'ASEQ').data)
  const root = kv.root.kind === 'object' ? kv.root : null
  const namesNode = root?.members.get('m_localSequenceNameArray')
  const names = namesNode?.kind === 'array'
    ? namesNode.items.map((x) => (x.kind === 'string' ? x.value : ''))
    : []
  const byName = new Map<string, string[]>()
  const descs = root?.members.get('m_localS1SeqDescArray')
  for (const desc of descs?.kind === 'array' ? descs.items : []) {
    if (desc.kind !== 'object') continue
    const nameNode = desc.members.get('m_sName')
    const name = nameNode?.kind === 'string' ? nameNode.value : ''
    const actsNode = desc.members.get('m_activityArray')
    const acts = actsNode?.kind === 'array'
      ? actsNode.items.map((a) => {
        if (a.kind !== 'object') return ''
        const n = a.members.get('m_name')
        return n?.kind === 'string' ? n.value : ''
      })
      : []
    if (name) byName.set(name, acts)
  }
  return { names, activity: (name) => byName.get(name) ?? [] }
}

describe.skipIf(!fs.existsSync(STOCK))('Pudge fixes', () => {
  const archive = new VpkArchive(STOCK)
  const read = (p: string) => archive.read(p)!
  afterAll(() => archive.close())

  it('Golden Ripper keeps the arcana hook socket hh_base, and falls back to weapon_rt_1 on a plain body', () => {
    const host = read('models/items/pudge/arcana/pudge_arcana_base.vmdl_c')
    const hook = read('models/items/pudge/harpoon_hook/mesh/harpoon_hook.vmdl_c')
    const out = staticWearableForHost(hook, host)
    expect(out).not.toBe(hook)
    expect(resourceBlocks(out).some((b) => b.name === 'AGRP' || b.name === 'ANIM')).toBe(false)
    const names = [...modelBoneNames(out)]
    expect(names).toContain('weapon_rt_1')
    // The arcana body animates hh_base in its harpoon clips and that bone is the arm socket.
    expect(names).toContain('hh_base')
    expect(names).not.toContain('hh_base_bot')
    expect(names.some((n) => /^hh_prong/i.test(n))).toBe(false)
    expect(modelAttachmentBones(out).get('attach_harpoon_base')).toEqual(['hh_base'])
    // The hook keeps its authored rest pose (inside the arm socket); the item's standalone
    // idle clip rotated it away from the hole.
    const rawBounds = legacyPositionBounds(hook)
    const bakedBounds = legacyPositionBounds(out)
    expect(bakedBounds.min.map((v) => Math.round(v))).toEqual(rawBounds.min.map((v) => Math.round(v)))
    expect(bakedBounds.max.map((v) => Math.round(v))).toEqual(rawBounds.max.map((v) => Math.round(v)))

    // The plain Pudge body has no hh_base: there the hook follows the right-hand weapon bone.
    const plainHost = read('models/heroes/pudge/pudge.vmdl_c')
    const plainOut = staticWearableForHost(hook, plainHost)
    const plainNames = [...modelBoneNames(plainOut)]
    expect(plainNames).toContain('weapon_rt_1')
    expect(plainNames).not.toContain('hh_base')
    expect(plainNames.some((n) => /^hh_prong/i.test(n))).toBe(false)
    expect(modelAttachmentBones(plainOut).get('attach_harpoon_base')).toEqual(['weapon_rt_1'])
    const plainBounds = legacyPositionBounds(plainOut)
    expect(plainBounds.min.map((v) => Math.round(v))).toEqual(rawBounds.min.map((v) => Math.round(v)))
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

  it("Golden Ripper bracer, arcana hook and final model bind to hh_base, and harpoon clips drive it", async () => {
    const host = read('models/items/pudge/arcana/pudge_arcana_base.vmdl_c')
    const hostBones = modelBoneNames(host)
    const bracer = read('models/items/pudge/harpoon_hook/mesh/harpoon_hook_bracer.vmdl_c')
    const staticBracer = staticWearableForHost(bracer, host)
    const bracerBones = [...modelBoneNames(staticBracer)]
    expect(bracerBones.every((n) => hostBones.has(n))).toBe(true)
    expect(bracerBones.some((n) => /^hh_prong|^hh_base_bot/i.test(n))).toBe(false)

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
          { slot: 'head', itemId: '26084', itemName: 'Cursed Cryptbreaker - Head', imageUrl: '', support: 'full' },
          { slot: 'shoulder', itemId: '7742', itemName: 'Golden Scavenging Guttleslug', imageUrl: '', support: 'full' },
          { slot: 'arms', itemId: '13789', itemName: "Pudge's Bare Arm", imageUrl: '', support: 'full' },
          { slot: 'weapon', itemId: '8038', itemName: "Golden Ripper's Reel", imageUrl: '', support: 'full' },
          { slot: 'offhand_weapon', itemId: '26086', itemName: 'Cursed Cryptbreaker - Off-Hand Weapon', imageUrl: '', support: 'full' },
          { slot: 'back', itemId: '29687', itemName: 'Feast of Abscession - Back', imageUrl: '', support: 'full' },
          { slot: 'belt', itemId: '7991', itemName: 'Belt of the Royal Butcher', imageUrl: '', support: 'full' },
          { slot: 'hero_base', itemId: '7756', itemName: 'Feast of Abscession', imageUrl: '', support: 'full' }
        ]
      })
      const report = await installer.install()
      expect(report.ok, report.error ?? '').toBe(true)
      installed = new VpkArchive(path.join(modFolder, 'pak30_dir.vpk'))
      const hook = installed.read('models/heroes/pudge/righthook.vmdl_c')!
      const hookBones = modelBoneNames(hook)
      expect(hookBones.has('weapon_rt_1')).toBe(true)
      expect(hookBones.has('hh_base')).toBe(true)
      expect([...hookBones].some((n) => /^hh_prong|^hh_base_bot/i.test(n))).toBe(false)
      expect(modelAttachmentBones(hook).get('attach_harpoon_base')).toEqual(['hh_base'])

      const snapPath = 'particles/models/items/pudge/harpoon_hook/mesh/harpoon_hook_new.vsnap_c'
      expect(installed.has(snapPath)).toBe(true)
      const snapRoot = readKv3(resourceBlock(installed.read(snapPath)!, 'DATA').data).root
      const names = snapRoot.kind === 'object' ? snapRoot.members.get('string_list') : undefined
      const snapBones = names?.kind === 'array' ? names.items.map((x) => x.kind === 'string' ? x.value : '') : []
      expect(snapBones).toContain('hh_base')
      expect(snapBones.some((n) => /^hh_prong|^hh_base_bot/i.test(n))).toBe(false)

      // With the full Golden Ripper + arcana loadout the hero body must play the harpoon variants
      // of the stock sequences: their hh_base bone puts the hook into the arm socket. Plain arcana
      // clips (arc_mid_pudge_idle, arc_high_pudge_loadout_ti7) move hh_base away to the belt, so
      // the unplaced plain variants lose their activities and only the harpoon clips compete.
      const stockPlain = read('models/heroes/pudge/pudge.vmdl_c')
      const body = installed.read('models/heroes/pudge/pudge.vmdl_c')!
      const stockSeq = sequenceFacts(stockPlain)
      const bodySeq = sequenceFacts(body)
      for (const stockName of ['pudge_idle_anim', 'pudge_loadout', 'pudge_run_haste_anim']) {
        const at = stockSeq.names.indexOf(stockName)
        expect(at).toBeGreaterThanOrEqual(0)
        const mapped = bodySeq.names[at]
        expect(mapped, `${stockName} -> ${mapped}`).toMatch(/(^|_)hh(_|$)/i)
      }
      expect(bodySeq.activity('arc_mid_pudge_idle')).not.toContain('ACT_DOTA_IDLE')
      expect(bodySeq.activity('arc_pudge_loadout')).not.toContain('ACT_DOTA_LOADOUT')
      // Also silence the other plain arcana variants that would otherwise be chosen first while
      // standing (rare idle), attacking or loading out: they move hh_base away from the hand.
      for (const name of ['arc_idle_rare_buttscratch', 'arc_idle_rare_groundscratch']) {
        expect(bodySeq.activity(name), name).not.toContain('ACT_DOTA_IDLE_RARE')
      }
      for (const name of ['arc_attack_alt_1', 'arc_attack_alt_2', 'arc_attack_alt_3']) {
        expect(bodySeq.activity(name), name).not.toContain('ACT_DOTA_ATTACK')
      }
      for (const name of ['arc_high_pudge_loadout_ti7', 'arc_high_pudge_loadout_ti7_ao']) {
        expect(bodySeq.activity(name), name).not.toContain('ACT_DOTA_LOADOUT')
      }
      expect(bodySeq.activity('hh_arc_idle_rare_buttscratch')).toContain('ACT_DOTA_IDLE_RARE')
      expect(bodySeq.activity('hh_arc_attack_alt_1')).toContain('ACT_DOTA_ATTACK')
      expect(bodySeq.activity('hh_loadout_ti7')).toContain('ACT_DOTA_LOADOUT')

      // Pudge's hook projectile particle renders the weapon model. It must get the hook-only copy,
      // not the combined hook+bracer file (otherwise the bracer/reel flies with the thrown hook).
      const projectilePath = 'models/dc_generated/pudge_righthook_only.vmdl_c'
      expect(installed.has(projectilePath)).toBe(true)
      expect(resourceBlocks(installed.read(projectilePath)!).filter((b) => b.name === 'MDAT')).toHaveLength(1)
      for (const particlePath of [
        'particles/econ/items/pudge/pudge_ti6_immortal_gold/pudge_ti6_meathook_gold_hook.vpcf_c',
        'particles/units/heroes/hero_pudge/pudge_meathook_hook.vpcf_c'
      ]) {
        const particle = installed.read(particlePath)
        expect(particle, particlePath).not.toBeNull()
        const refs = references(particle!)
        expect(refs).toContain('models/dc_generated/pudge_righthook_only.vmdl')
        expect(refs).not.toContain('models/heroes/pudge/righthook.vmdl')
        const root = readKv3(resourceBlock(particle!, 'DATA').data).root
        const renderer = root.kind === 'object' ? (root.members.get('m_Renderers') as any)?.items?.[0] : undefined
        expect(renderer?.members?.get('m_EconSlotName')?.value).toBe('')
        const modelCp = renderer?.members?.get('m_nModelCP')
        expect(modelCp?.kind === 'number' ? numberOf(readKv3(resourceBlock(particle!, 'DATA').data), modelCp) : null).toBe(-1)
      }

      // Arcana Dismember's shared glow ropes read their colour from CP15, whose fallback in our
      // file-only install is white. They are tinted warm red so chains do not get a white aura.
      for (const ambientPath of [
        'particles/econ/items/pudge/pudge_arcana/shared/pudge_arcana_dismember_chain_ambient.vpcf_c',
        'particles/econ/items/pudge/pudge_arcana/shared/pudge_arcana_dismember_hook_ambient.vpcf_c'
      ]) {
        expect(installed.has(ambientPath), ambientPath).toBe(true)
        const ambient = installed.read(ambientPath)!
        const kv = readKv3(resourceBlock(ambient, 'DATA').data)
        let max: number[] | null = null
        const walk = (node: any): void => {
          if (!node) return
          if (node.kind === 'object') {
            const cls = node.members.get('_class')
            const cp = node.members.get('m_nCPInput')
            const out = node.members.get('m_vOutputMax')
            if (cls?.value === 'C_INIT_RemapCPtoVector' && cp?.kind === 'number'
              && Math.trunc(numberOf(kv, cp)) === 15 && out?.kind === 'array') {
              max = out.items.map((x: any) => (x.kind === 'number' ? numberOf(kv, x) : NaN))
            }
            for (const value of node.members.values()) walk(value)
          } else if (node.kind === 'array') {
            for (const item of node.items) walk(item)
          }
        }
        walk(kv.root)
        expect(max, ambientPath).not.toBeNull()
        expect(max![0]).toBeGreaterThan(max![1])
        expect(max![1]).toBeLessThan(0.6)
      }

      // All Dismember gib variants (not only the default one) call the stock pudge_dismember_null
      // placeholder from their parent particles. Each variant's parents must point at the frozen
      // empty stock placeholder, never at the replaced path (which is the arcana effect and would
      // spawn an extra default Dismember / white aura on top of the variant).
      const stockDismemberNull = read('particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf_c')
      for (const variant of ['default', 'fire', 'electric', 'ice', 'ethereal', 'stone', 'wood', 'goo', 'motor']) {
        for (const side of ['a', 'b']) {
          const parentPath = `particles/econ/items/pudge/pudge_arcana/${variant}/pudge_arcana_dismember_parent_${side}_${variant}.vpcf_c`
          const parent = installed.read(parentPath)
          expect(parent, parentPath).not.toBeNull()
          const refs = references(parent!)
          expect(
            refs.some((r) => r.replace(/_c$/i, '').toLowerCase() === 'particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf'),
            parentPath
          ).toBe(false)
          const frozenRef = refs.find((r) => /dc_frozen/i.test(r))
          expect(frozenRef, parentPath).toBeTruthy()
          const frozen = installed.read(/_c$/i.test(frozenRef!) ? frozenRef! : `${frozenRef}_c`)!
          expect(resourceBlock(frozen, 'DATA').data.equals(resourceBlock(stockDismemberNull, 'DATA').data)).toBe(true)
        }
      }
    } finally {
      installed?.close()
      db?.close()
      try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* Windows may hold files briefly */ }
    }
  }, 30000)
})
