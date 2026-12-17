import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { staticWearableForHost } from '../src/main/game/model-static-wearable'
import { alignIoBodyToStock } from '../src/main/game/model-root-shift'
import { mergedModel } from '../src/main/game/model-merge'
import { modelBoneNames } from '../src/main/game/model-attachments'
import { readKv3, numberOf } from '../src/main/game/kv3'
import { resourceBlock, resourceBlocks } from '../src/main/game/resource'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

const get = (n: any, key: string): any => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: any): any[] => (n?.kind === 'array' ? n.items : [])
const text = (n: any): string => (n?.kind === 'string' ? n.value : '')
const num = (kv: any, n: any): number => (n?.kind === 'number' ? numberOf(kv, n) : 0)

interface VbInfo { count: number; size: number; start: number; fields: Array<{ name: string; offset: number; dxgi: number }> }

function vertexBuffer(model: Buffer): VbInfo {
  const blocks = resourceBlocks(model)
  const ctrlBlock = blocks.find((b) => b.name === 'CTRL')!
  const ctrl = readKv3(model.subarray(ctrlBlock.at, ctrlBlock.at + ctrlBlock.size))
  const mesh = list(get(ctrl.root, 'embedded_meshes'))[0]
  const vbIndex = num(ctrl, get(mesh, 'vbib_block'))
  const block = blocks[vbIndex]
  const raw = model.subarray(block.at, block.at + block.size)
  const u32 = (at: number) => raw.readUInt32LE(at)
  const at = u32(0)
  const fields: VbInfo['fields'] = []
  for (let k = 0; k < u32(at + 12); k++) {
    const fa = at + 8 + u32(at + 8) + k * 56
    fields.push({
      name: raw.toString('latin1', fa, fa + 32).replace(/\0.*$/, ''),
      dxgi: u32(fa + 36),
      offset: u32(fa + 40)
    })
  }
  return { count: u32(at), size: u32(at + 4) & 0x3ffffff, start: at + 16 + u32(at + 16), fields }
}

describe.skipIf(!fs.existsSync(STOCK))('an item with its own skeleton made into a static wearable', () => {
  const archive = fs.existsSync(STOCK) ? new VpkArchive(STOCK) : null
  const read = (p: string) => archive!.read(p)!

  it('Arc Warden Wraithbinder: only hero bones remain and every vertex has valid weights', () => {
    const host = read('models/heroes/arc_warden/arc_warden.vmdl_c')
    const item = read('models/items/arc_warden/aw_ti9_immortal_shoulders/aw_ti9_immortal_shoulders.vmdl_c')
    const out = staticWearableForHost(item, host)
    expect(out).not.toBe(item)
    expect(resourceBlocks(out).map((b) => b.name)).toEqual(['MDAT', 'MBUF', 'CTRL', 'RERL', 'RED2', 'DATA'])
    const hostBones = modelBoneNames(host)
    const names = [...modelBoneNames(out)]
    expect(names).toEqual(['root', 'spine1', 'spine2', 'clavicle_r', 'bicep_r', 'sh_pad1_0_r', 'clavicle_l', 'bicep_l', 'sh_pad0_0_l'])
    expect(names.every((n) => hostBones.has(n))).toBe(true)
    expect(names).not.toContain('bip002_pelvis')
    expect(names).not.toContain('bip003_pelvis')
    // The mesh palette is the same static skeleton so the remapping table is the identity.
    const data = readKv3(resourceBlock(out, 'DATA').data)
    expect(list(get(data.root, 'm_remappingTable')).map((x) => num(data, x))).toEqual(names.map((_, i) => i))
    expect(list(get(data.root, 'm_remappingTableStarts')).map((x) => num(data, x))).toEqual([0])
    const mdatBlock = resourceBlocks(out).find((b) => b.name === 'MDAT')!
    const mdat = readKv3(out.subarray(mdatBlock.at, mdatBlock.at + mdatBlock.size))
    expect(list(get(get(mdat.root, 'm_skeleton'), 'm_bones')).map((b) => text(get(b, 'm_boneName')))).toEqual(names)

    const vb = vertexBuffer(out)
    const indexField = vb.fields.find((f) => f.name === 'BLENDINDICES')!
    const weightField = vb.fields.find((f) => f.name === 'BLENDWEIGHT')!
    const posField = vb.fields.find((f) => f.name === 'POSITION')!
    const mbufBlock = resourceBlocks(out).find((b) => b.name === 'MBUF')!
    const raw = out.subarray(mbufBlock.at, mbufBlock.at + mbufBlock.size)
    for (let v = 0; v < vb.count; v++) {
      const at = vb.start + v * vb.size
      let sum = 0
      for (let k = 0; k < 4; k++) {
        expect(raw[at + indexField.offset + k]).toBeLessThan(names.length)
        sum += raw[at + weightField.offset + k]
      }
      expect(sum).toBe(255)
    }
    // Gargoyle pelvises were 40 units in front of their shoulder roots in the bind pose.
    // After baking the idle pose, no vertex remains that far forward (x had been up to 79.6).
    let maxX = -Infinity
    for (let v = 0; v < vb.count; v++) maxX = Math.max(maxX, raw.readFloatLE(vb.start + v * vb.size + posField.offset))
    expect(maxX).toBeLessThan(40)
    expect(mergedModel(host, out)).not.toBeNull()
  }, 60000)

  it('Sniper Ardalan pack and rifle: sniping extra bones are collapsed into hero bones', () => {
    const host = read('models/heroes/sniper/sniper.vmdl_c')
    for (const [path, extra] of [
      ['models/items/sniper/scifi_sniper_test_back/scifi_sniper_test_back.vmdl_c', 'rocket_base_JNT'],
      ['models/items/sniper/scifi_sniper_test_gun/scifi_sniper_test_gun.vmdl_c', 'gun_barrel_center_JNT']
    ] as const) {
      const out = staticWearableForHost(read(path), host)
      expect(resourceBlocks(out).map((b) => b.name)).not.toContain('ANIM')
      expect(resourceBlocks(out).map((b) => b.name)).not.toContain('AGRP')
      const names = [...modelBoneNames(out)]
      expect(names.every((n) => modelBoneNames(host).has(n))).toBe(true)
      expect(names.map((n) => n.toLowerCase())).not.toContain(extra.toLowerCase())
      expect(mergedModel(host, out)).not.toBeNull()
    }
  }, 60000)

  it('Io arcana model root is lifted to the stock Io body height, with its root animation tracks', () => {
    const stock = read('models/heroes/wisp/wisp.vmdl_c')
    const arcana = read('models/items/io/io_ti7/io_ti7.vmdl_c')
    const out = alignIoBodyToStock(arcana, stock)
    expect(out).not.toBe(arcana)
    const readRoot = (model: Buffer, block: 'DATA' | 'AGRP'): number => {
      const kv = readKv3(resourceBlock(model, block).data)
      if (block === 'DATA') {
        const sk = get(kv.root, 'm_modelSkeleton')
        const names = list(get(sk, 'm_boneName')).map(text)
        const parents = list(get(sk, 'm_nParent')).map((p) => num(kv, p))
        const at = parents.findIndex((p) => p < 0)
        expect(at).toBeGreaterThanOrEqual(0)
        return num(kv, list(get(sk, 'm_bonePosParent'))[at].items[2])
      }
      const bones = list(get(get(kv.root, 'm_decodeKey'), 'm_boneArray'))
      const root = bones.find((b) => num(kv, get(b, 'm_parent')) < 0)
      return num(kv, list(get(root, 'm_pos'))[2])
    }
    const stockZ = readRoot(stock, 'AGRP')
    expect(stockZ).toBeCloseTo(130.5, 1)
    expect(readRoot(arcana, 'AGRP')).toBeCloseTo(97.9, 1)
    expect(readRoot(out, 'AGRP')).toBeCloseTo(stockZ, 3)
    expect(readRoot(out, 'DATA')).toBeCloseTo(stockZ, 3)

    // Decode the first FullVector3 segment carrying the root Position element and check frame 0.
    const agrp = readKv3(resourceBlock(arcana, 'AGRP').data)
    const rootName = text(get(list(get(get(agrp.root, 'm_decodeKey'), 'm_boneArray'))[0], 'm_name')).toLowerCase()
    const rootIds = new Set<number>()
    for (const ch of list(get(get(agrp.root, 'm_decodeKey'), 'm_dataChannelArray'))) {
      if (text(get(ch, 'm_szChannelClass')) !== 'BoneChannel' || text(get(ch, 'm_szVariableName')) !== 'Position') continue
      const elemNames = list(get(ch, 'm_szElementNameArray'))
      const ids = list(get(ch, 'm_nElementIndexArray'))
      elemNames.forEach((n, i) => {
        if (text(n).toLowerCase() === rootName) rootIds.add(num(agrp, ids[i]) & 0xffff)
      })
    }
    const rootZ = (model: Buffer): number | null => {
      const anim = readKv3(resourceBlock(model, 'ANIM').data)
      const decoders = list(get(anim.root, 'm_decoderArray')).map((d) => text(get(d, 'm_szName')))
      for (const seg of list(get(anim.root, 'm_segmentArray'))) {
        const c = get(seg, 'm_container')
        if (c?.kind !== 'blob' || c.data.length < 8) continue
        const d = c.data
        const decoder = decoders[d.readUInt16LE(0)]
        const count = d.readUInt16LE(4)
        if (decoder !== 'CCompressedFullVector3' && decoder !== 'CCompressedStaticFullVector3') continue
        const ids: number[] = []
        for (let i = 0; i < count; i++) ids.push(d.readUInt16LE(8 + i * 2))
        const thing = ids.findIndex((id) => rootIds.has(id))
        if (thing < 0) continue
        return d.readFloatLE(8 + count * 2 + thing * 12 + 8)
      }
      return null
    }
    const before = rootZ(arcana)
    const after = rootZ(out)
    expect(before).not.toBeNull()
    expect(after).not.toBeNull()
    expect(after! - before!).toBeCloseTo(stockZ - 97.9, 1)
  }, 60000)
})
