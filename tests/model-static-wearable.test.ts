import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { copyIdlePoseFromDonor, modernStaticWearableForHost, prepareModernWearableCodec, staticWearableForHost } from '../src/main/game/model-static-wearable'
import { mergedModel } from '../src/main/game/model-merge'
import { modelBoneNameMap, remapSnapshotBones } from '../src/main/game/model-snapshot-bones'
import { bakeIdlePose } from '../src/main/game/model-idle-pose'
import { modelBoneNames } from '../src/main/game/model-attachments'
import { readKv3, numberOf } from '../src/main/game/kv3'
import { references, resourceBlock, resourceBlocks } from '../src/main/game/resource'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

const get = (n: any, key: string): any => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: any): any[] => (n?.kind === 'array' ? n.items : [])
const text = (n: any): string => (n?.kind === 'string' ? n.value : '')
const num = (kv: any, n: any): number => (n?.kind === 'number' ? numberOf(kv, n) : 0)

// Small 3x4 affine helpers for checking that rewritten attachment offsets keep their world point.
type Mat = number[]
function quatMatrix(q: number[]): Mat {
  let [x, y, z, w] = q
  const len = Math.hypot(x, y, z, w) || 1
  x /= len; y /= len; z /= len; w /= len
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0
  ]
}
function localMatrix(pos: number[], rot: number[]): Mat {
  const m = quatMatrix(rot)
  m[3] = pos[0]; m[7] = pos[1]; m[11] = pos[2]
  return m
}
function mulMat(a: Mat, b: Mat): Mat {
  const out = new Array<number>(12).fill(0)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      let s = 0
      for (let k = 0; k < 3; k++) s += a[r * 4 + k] * b[k * 4 + c]
      if (c === 3) s += a[r * 4 + 3]
      out[r * 4 + c] = s
    }
  }
  return out
}
function agrpWorld(model: Buffer): Map<string, Mat> {
  const kv = readKv3(resourceBlock(model, 'AGRP').data)
  const bones = list(get(get(kv.root, 'm_decodeKey'), 'm_boneArray'))
  const cache = new Map<number, Mat>()
  const at = (i: number): Mat => {
    if (cache.has(i)) return cache.get(i)!
    const b = bones[i]
    const local = localMatrix(list(get(b, 'm_pos')).map((x) => num(kv, x)), list(get(b, 'm_quat')).map((x) => num(kv, x)))
    const p = num(kv, get(b, 'm_parent'))
    const world = p >= 0 && p < bones.length ? mulMat(at(p), local) : local
    cache.set(i, world)
    return world
  }
  const out = new Map<string, Mat>()
  bones.forEach((b, i) => out.set(text(get(b, 'm_name')).toLowerCase(), at(i)))
  return out
}
function dataWorld(model: Buffer): Map<string, Mat> {
  const kv = readKv3(resourceBlock(model, 'DATA').data)
  const sk = get(kv.root, 'm_modelSkeleton')
  const names = list(get(sk, 'm_boneName')).map(text)
  const parents = list(get(sk, 'm_nParent')).map((x) => num(kv, x))
  const positions = list(get(sk, 'm_bonePosParent'))
  const rotations = list(get(sk, 'm_boneRotParent'))
  const cache = new Map<number, Mat>()
  const at = (i: number): Mat => {
    if (cache.has(i)) return cache.get(i)!
    const pos = list(positions[i]).map((x) => num(kv, x))
    const rot = list(rotations[i]).map((x) => num(kv, x))
    const local = localMatrix(pos, rot)
    const p = parents[i]
    const world = p >= 0 && p < names.length ? mulMat(at(p), local) : local
    cache.set(i, world)
    return world
  }
  const out = new Map<string, Mat>()
  names.forEach((n, i) => out.set(n.toLowerCase(), at(i)))
  return out
}

function attachmentsOf(model: Buffer): Map<string, { name: string; offset: number[]; rotation: number[] }> {
  const block = resourceBlocks(model).find((b) => b.name === 'MDAT')!
  const kv = readKv3(model.subarray(block.at, block.at + block.size))
  const out = new Map<string, { name: string; offset: number[]; rotation: number[] }>()
  for (const att of list(get(kv.root, 'm_attachments'))) {
    const key = text(get(att, 'key'))
    const value = get(att, 'value')
    const name = text(list(get(value, 'm_influenceNames'))[0])
    const offset = list(list(get(value, 'm_vInfluenceOffsets'))[0]).map((x) => num(kv, x))
    const rotation = list(list(get(value, 'm_vInfluenceRotations'))[0]).map((x) => num(kv, x))
    if (key && name) out.set(key, { name, offset, rotation })
  }
  return out
}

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
      // Attachment points (jetpack nozzles, fusion arcs, gear) keep their exact baked position
      // and orientation on the static mesh instead of collapsing to one ancestor origin.
      if (path.includes('scifi_sniper_test_back')) {
        const baked = bakeIdlePose(read(path), modelBoneNames(host))
        const beforeWorld = agrpWorld(baked)
        const afterWorld = dataWorld(out)
        const before = attachmentsOf(baked)
        const after = attachmentsOf(out)
        expect(before.size).toBeGreaterThan(4)
        for (const [key, a] of before) {
          const b = after.get(key)
          expect(b, `attachment ${key}`).toBeDefined()
          const wb = beforeWorld.get(a.name.toLowerCase())
          const wa = afterWorld.get(b!.name.toLowerCase())
          expect(wb, `before bone ${a.name}`).toBeDefined()
          expect(wa, `after bone ${b!.name}`).toBeDefined()
          const pb = mulMat(wb!, localMatrix(a.offset, a.rotation))
          const pa = mulMat(wa!, localMatrix(b!.offset, b!.rotation))
          for (const idx of [3, 7, 11]) expect(pa[idx]).toBeCloseTo(pb[idx], 1)
          // Rotation part agrees up to quaternion sign: absolute dot product is near 1.
          const dot = (pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2]) / (Math.hypot(pa[0], pa[1], pa[2]) * Math.hypot(pb[0], pb[1], pb[2]) || 1)
          expect(Math.abs(dot)).toBeGreaterThan(0.98)
        }
        expect(after.get('attach_jetpack_fx')!.offset.some((v) => Math.abs(v) > 1)).toBe(true)

        // The jetpack gear-strip snapshot names the stripped rocket_mid_JNT bone; it is rebased
        // onto a static host bone so its skinned particles stay attached while walking.
        const snapshotPath = 'particles/models/items/sniper/scifi_sniper_test_back/scifi_sniper_test_back/scifi_sniper_test_back_gear_strip_fx.vsnap_c'
        const snapshot = read(snapshotPath)
        const remapped = remapSnapshotBones(snapshot, read(path), modelBoneNameMap(out))
        expect(remapped).not.toBeNull()
        const snapKv = readKv3(resourceBlock(remapped!, 'DATA').data)
        const bones = list(get(snapKv.root, 'string_list')).map(text).filter(Boolean)
        expect(bones).not.toContain('rocket_mid_JNT')
        expect(bones).toEqual(['Spine_1'])
      }
    }
  }, 60000)

  it('QoP frock: legacy multi-LOD mesh is baked static onto hero bones with the refit idle pose', () => {
    const host = read('models/items/queenofpain/queenofpain_arcana/queenofpain_arcana.vmdl_c')
    const refit = read('models/items/queenofpain/qop_2022_immortal/qop_2022_immortal_arcana_refit.vmdl_c')
    const orig = read('models/items/queenofpain/qop_2022_immortal/qop_2022_immortal.vmdl_c')
    const patched = copyIdlePoseFromDonor(orig, refit, host)
    expect(patched).not.toBe(orig)
    const out = staticWearableForHost(patched, host, { preserveRestPose: true, allowMultipleMeshes: true })
    const blocks = resourceBlocks(out)
    const names = blocks.map((b) => b.name)
    expect(names).not.toContain('AGRP')
    expect(names).not.toContain('ANIM')
    expect(names).not.toContain('PHYS')
    expect(blocks.filter((b) => b.name === 'MDAT')).toHaveLength(2)
    expect(blocks.filter((b) => b.name === 'MBUF')).toHaveLength(2)
    // Only hero-body bones remain, like the stock static wearables (skirt bones fold to root).
    const bones = [...modelBoneNames(out)]
    expect(bones.length).toBeLessThan(40)
    expect(bones.every((b) => modelBoneNames(host).has(b))).toBe(true)
    const ctrl = readKv3(resourceBlock(out, 'CTRL').data)
    const rows = list(get(ctrl.root, 'embedded_meshes'))
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => get(r, 'mesh_index')?.kind === 'number' && get(r, 'vbib_block')?.kind === 'number')).toBe(true)
  }, 60000)

  it('QoP refit frock: modern MVTX/MIDX wearable is rebuilt as legacy MDAT/MBUF static model', async () => {
    await prepareModernWearableCodec()
    const host = read('models/items/queenofpain/queenofpain_arcana/queenofpain_arcana.vmdl_c')
    const refit = read('models/items/queenofpain/qop_2022_immortal/qop_2022_immortal_arcana_refit.vmdl_c')
    const out = modernStaticWearableForHost(refit, host)
    expect(out).not.toBe(refit)
    const blocks = resourceBlocks(out)
    const names = blocks.map((b) => b.name)
    expect(names).not.toContain('AGRP')
    expect(names).not.toContain('ANIM')
    expect(names).not.toContain('PHYS')
    expect(names).not.toContain('MVTX')
    expect(names).not.toContain('MIDX')

    // Static-baked refit keeps its rest pose so its skeleton's extra bones (and the snapshot
    // particles skinned to them) match the baked mesh's rest-pose coordinates.
    const restOut = modernStaticWearableForHost(refit, host, { keepAgrp: true, preserveRestPose: true })
    expect(resourceBlock(restOut, 'AGRP').data.equals(resourceBlock(refit, 'AGRP').data)).toBe(true)
    expect(names.some((n) => n === 'AGRP')).toBe(false)
    expect(blocks.filter((b) => b.name === 'MDAT')).toHaveLength(2)
    expect(blocks.filter((b) => b.name === 'MBUF')).toHaveLength(2)
    expect(modelBoneNames(out).size).toBe(modelBoneNames(refit).size)
    const ctrl = readKv3(resourceBlock(out, 'CTRL').data)
    const rows = list(get(ctrl.root, 'embedded_meshes'))
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => get(r, 'mesh_index')?.kind === 'number' && get(r, 'vbib_block')?.kind === 'number')).toBe(true)
    // The LOD0 MBUF carries the decoded (uncompressed) 10652-vertex / 47724-index buffer.
    const mbufBlock = blocks.filter((b) => b.name === 'MBUF')[0]
    const mbuf = out.subarray(mbufBlock.at, mbufBlock.at + mbufBlock.size)
    expect(mbuf.readUInt32LE(16)).toBe(10652)
    expect(mbuf.readUInt32LE(16 + 4)).toBe(28)
    expect(mbuf.readUInt32LE(16 + 12)).toBe(5)
    expect(mbuf.readUInt32LE(16 + 20)).toBe(10652 * 28)
    const ibAt = 8 + mbuf.readUInt32LE(8)
    expect(mbuf.readUInt32LE(ibAt)).toBe(47724)
    expect(mbuf.readUInt32LE(ibAt + 4)).toBe(2)
    expect(mbuf.readUInt32LE(ibAt + 20)).toBe(47724 * 2)
  }, 60000)

  it('Windranger crimson shoulder refit: every modern vertex/index buffer survives the legacy rebuild', async () => {
    await prepareModernWearableCodec()
    const host = read('models/items/windrunner/windrunner_arcana/wr_arcana_base.vmdl_c')
    const refit = read('models/items/windrunner/windranger_ti8_immortal_shoulders/windranger_ti8_immortal_shoulders_arcana_crimson_refit.vmdl_c')
    const legacy = modernStaticWearableForHost(refit, host, { keepAgrp: true, preserveRestPose: true })
    expect(resourceBlocks(legacy).some((b) => b.name === 'MVTX' || b.name === 'MIDX')).toBe(false)
    const baked = staticWearableForHost(legacy, host, { preserveRestPose: true, allowMultipleMeshes: true })
    expect(resourceBlocks(baked).map((b) => b.name)).not.toContain('AGRP')
    expect([...modelBoneNames(baked)].every((n) => modelBoneNames(host).has(n))).toBe(true)
    expect(resourceBlocks(baked).filter((b) => b.name === 'MDAT')).toHaveLength(6)
    expect(resourceBlocks(baked).filter((b) => b.name === 'MBUF')).toHaveLength(6)

    const assertMbuf = (model: Buffer) => {
      const mbufBlock = resourceBlocks(model).find((b) => b.name === 'MBUF')!
      const mbuf = model.subarray(mbufBlock.at, mbufBlock.at + mbufBlock.size)
      const vbAt = mbuf.readUInt32LE(0)
      const vbCount = mbuf.readUInt32LE(4)
      const ibAt = 8 + mbuf.readUInt32LE(8)
      const ibCount = mbuf.readUInt32LE(12)
      expect(vbCount).toBe(2)
      expect(ibCount).toBe(2)
      for (let i = 0; i < vbCount; i++) {
        const at = vbAt + i * 24
        const fieldsAt = at + 8 + mbuf.readUInt32LE(at + 8)
        const dataAt = at + 16 + mbuf.readUInt32LE(at + 16)
        expect(fieldsAt + mbuf.readUInt32LE(at + 12) * 56).toBeLessThanOrEqual(mbuf.length)
        expect(dataAt + mbuf.readUInt32LE(at + 20)).toBeLessThanOrEqual(mbuf.length)
      }
      for (let i = 0; i < ibCount; i++) {
        const at = ibAt + i * 24
        expect(mbuf.readUInt32LE(at + 4)).toBe(2)
        expect(at + 16 + mbuf.readUInt32LE(at + 16) + mbuf.readUInt32LE(at + 20)).toBeLessThanOrEqual(mbuf.length)
      }
    }
    assertMbuf(legacy)
    assertMbuf(baked)

    // The copied MDAT draw calls reference both vertex streams and both index buffers of each
    // mesh; an MBUF carrying only the first one leaves the renderer with an invalid buffer.
    let sawOne = false
    for (const block of resourceBlocks(baked).filter((b) => b.name === 'MDAT')) {
      const kv = readKv3(baked.subarray(block.at, block.at + block.size))
      const local: number[] = []
      const visit = (node: any): void => {
        if (node?.kind === 'object') {
          for (const [k, v] of node.members) {
            if (k === 'm_hBuffer' && v.kind === 'number') local.push(numberOf(kv, v))
            else visit(v)
          }
        } else if (node?.kind === 'array') node.items.forEach(visit)
      }
      visit(kv.root)
      expect(Math.max(...local)).toBeLessThan(2)
      if (local.includes(1)) sawOne = true
    }
    expect(sawOne).toBe(true)
  }, 60000)
})
