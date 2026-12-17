import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { withWearableAnimations, hasAnimatedWearableTracks } from '../src/main/game/model-wearable-animation'
import { bakeIdlePose } from '../src/main/game/model-idle-pose'
import { modelBoneNames } from '../src/main/game/model-attachments'
import { readKv3, numberOf, type Kv3Block, type Kv3Node } from '../src/main/game/kv3'
import { resourceBlock } from '../src/main/game/resource'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')
const num = (kv: Kv3Block, n: Kv3Node | undefined): number => (n?.kind === 'number' ? numberOf(kv, n) : 0)
const floats = (kv: Kv3Block, n: Kv3Node | undefined): number[] => list(n).map((x) => num(kv, x))

function packedTurn(b: Buffer, at: number): number[] {
  const raw = (i: number) => b.readUInt16LE(at + i * 2)
  const part = (i: number) => Math.fround((((raw(i) & 0x7fff) - 16384) * Math.SQRT1_2) / 16383)
  const top = (i: number) => (raw(i) & 0x8000) !== 0
  const x = part(0), y = part(1), z = part(2)
  const rest = Math.fround(Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)))
  const w = top(2) ? -rest : rest
  if (top(0) && top(1)) return [y, z, w, x]
  if (top(0)) return [z, w, x, y]
  if (top(1)) return [w, x, y, z]
  return [x, y, z, w]
}

function boneElement(kv: Kv3Block, kind: 'Position' | 'Angle', bone: string): number {
  const key = get(kv.root, 'm_decodeKey')
  const channel = list(get(key, 'm_dataChannelArray')).find(
    (c) => c.kind === 'object' && text(get(c, 'm_szChannelClass')) === 'BoneChannel' && text(get(c, 'm_szVariableName')) === kind
  )
  const names = list(get(channel, 'm_szElementNameArray')).map(text)
  const indices = list(get(channel, 'm_nElementIndexArray'))
  const at = names.findIndex((n) => n.toLowerCase() === bone.toLowerCase())
  expect(at, `${kind} channel has ${bone}`).toBeGreaterThanOrEqual(0)
  return num(kv, indices[at])
}

function clipQuat(model: Buffer, clipName: string, bone: string, frame: number): number[] {
  const agr = readKv3(resourceBlock(model, 'AGRP').data)
  const elementId = boneElement(agr, 'Angle', bone)
  const anim = readKv3(resourceBlock(model, 'ANIM').data)
  const decoders = list(get(anim.root, 'm_decoderArray')).map((d) => text(get(d, 'm_szName')))
  const segments = list(get(anim.root, 'm_segmentArray'))
  const clip = list(get(anim.root, 'm_animArray')).find((c) => text(get(c, 'm_name')).toLowerCase() === clipName.toLowerCase())
  expect(clip, `clip ${clipName}`).toBeTruthy()
  const blocks = list(get(get(clip, 'm_pData'), 'm_frameblockArray'))
  const block = blocks.find((b) => frame >= num(anim, get(b, 'm_nStartFrame')) && frame <= num(anim, get(b, 'm_nEndFrame')))
  expect(block, `frame ${frame} in ${clipName}`).toBeTruthy()
  const localFrame = frame - num(anim, get(block, 'm_nStartFrame'))
  for (const indexNode of list(get(block, 'm_segmentIndexArray'))) {
    const segment = segments[num(anim, indexNode)]
    const container = get(segment, 'm_container')
    if (container?.kind !== 'blob' || container.data.length < 8) continue
    const decoder = decoders[container.data.readUInt16LE(0)]
    if (decoder !== 'CCompressedAnimQuaternion' && decoder !== 'CCompressedStaticQuaternion' && decoder !== 'CCompressedFullQuaternion') continue
    const count = container.data.readUInt16LE(4)
    const ids: number[] = []
    for (let i = 0; i < count; i++) ids.push(container.data.readUInt16LE(8 + i * 2))
    const thing = ids.indexOf(elementId)
    if (thing < 0) continue
    const data = container.data.subarray(8 + count * 2)
    if (decoder === 'CCompressedAnimQuaternion') return packedTurn(data, (localFrame * count + thing) * 6)
    if (decoder === 'CCompressedStaticQuaternion') return packedTurn(data, thing * 6)
    const at = (localFrame * count + thing) * 16
    return [data.readFloatLE(at), data.readFloatLE(at + 4), data.readFloatLE(at + 8), data.readFloatLE(at + 12)]
  }
  throw new Error(`no quaternion track for ${bone} in ${clipName}`)
}

function expectSameQuat(a: number[], b: number[], label: string): void {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  expect(1 - Math.min(1, dot), label).toBeLessThan(1e-5)
}

function agrpBonePos(model: Buffer, bone: string): number[] {
  const agr = readKv3(resourceBlock(model, 'AGRP').data)
  const bones = list(get(get(agr.root, 'm_decodeKey'), 'm_boneArray'))
  const node = bones.find((b) => text(get(b, 'm_name')).toLowerCase() === bone.toLowerCase())
  expect(node, `AGRP bone ${bone}`).toBeTruthy()
  return floats(agr, get(node, 'm_pos'))
}

function dataBoneNames(model: Buffer): string[] {
  const data = readKv3(resourceBlock(model, 'DATA').data)
  return list(get(get(data.root, 'm_modelSkeleton'), 'm_boneName')).map(text)
}

describe.skipIf(!fs.existsSync(STOCK))('анимация надетых предметов с собственными костями (Sniper и др.)', () => {
  const archive = fs.existsSync(STOCK) ? new VpkArchive(STOCK) : null
  const read = (p: string) => archive!.read(p)!
  const HERO = 'models/heroes/sniper/sniper.vmdl_c'
  const BACK = 'models/items/sniper/scifi_sniper_test_back/scifi_sniper_test_back.vmdl_c'
  const GUN = 'models/items/sniper/scifi_sniper_test_gun/scifi_sniper_test_gun.vmdl_c'

  it('Sniper: кости и анимации ранца и винтовки переносятся в тело, бег и ульта двигают их как в оригинале', () => {
    const hero = read(HERO)
    const back = read(BACK)
    const gun = read(GUN)
    const merged = withWearableAnimations(hero, [back, gun])
    expect(merged).not.toBe(hero)

    const names = dataBoneNames(merged)
    const data = readKv3(resourceBlock(merged, 'DATA').data)
    expect(names).toContain('rocket_base_JNT')
    expect(names).toContain('gun_barrel_center_JNT')
    expect(names.length).toBe(104)
    const agr = readKv3(resourceBlock(merged, 'AGRP').data)
    expect(list(get(get(agr.root, 'm_decodeKey'), 'm_boneArray')).length).toBe(names.length)
    expect(num(agr, get(get(agr.root, 'm_decodeKey'), 'm_nChannelElements'))).toBe(343)
    // Added bones keep the compiler's valid skeleton encoding: DATA scale 1 (not zero), channel
    // elements numbered contiguously per channel, canonical masks and matching segment masks.
    const dataKv = readKv3(resourceBlock(merged, 'DATA').data)
    const dataNames = list(get(get(dataKv.root, 'm_modelSkeleton'), 'm_boneName')).map(text)
    const dataScales = list(get(get(dataKv.root, 'm_modelSkeleton'), 'm_boneScaleParent')).map((x) => num(dataKv, x))
    const firstAdded = dataNames.indexOf('gun_barrel_center_JNT')
    expect(firstAdded).toBeGreaterThanOrEqual(52)
    expect(dataScales.slice(firstAdded).every((s) => s === 1)).toBe(true)
    const idToMask = new Map<number, number>()
    let nextId = 0
    for (const channel of list(get(get(agr.root, 'm_decodeKey'), 'm_dataChannelArray'))) {
      const names = list(get(channel, 'm_szElementNameArray')).map(text)
      const indices = list(get(channel, 'm_nElementIndexArray')).map((x) => num(agr, x))
      const masks = list(get(channel, 'm_nElementMaskArray')).map((x) => num(agr, x) >>> 0)
      expect(indices).toEqual(names.map((_, i) => nextId + i))
      for (let i = 0; i < names.length; i++) {
        const want = (1 << Math.floor((i * 32) / names.length)) >>> 0
        expect(masks[i]).toBe(want)
        idToMask.set(indices[i], want)
      }
      nextId += names.length
    }
    expect(nextId).toBe(343)
    const animKv = readKv3(resourceBlock(merged, 'ANIM').data)
    for (const segment of list(get(animKv.root, 'm_segmentArray'))) {
      const container = get(segment, 'm_container')
      if (container?.kind !== 'blob' || container.data.length < 8) continue
      const count = container.data.readUInt16LE(4)
      let mask = 0
      for (let i = 0; i < count; i++) mask = (mask | (idToMask.get(container.data.readUInt16LE(8 + i * 2)) ?? 0)) >>> 0
      expect(num(animKv, get(segment, 'm_nLocalElementMasks')) >>> 0).toBe(mask)
    }
    // Rest pose of an added bone is the item's idle-frame pose (same as the baked wearable copy).
    const bakedBack = bakeIdlePose(back, modelBoneNames(hero))
    expect(agrpBonePos(merged, 'rocket_base_JNT')).toEqual(agrpBonePos(bakedBack, 'rocket_base_JNT'))

    // Run: the pack bones follow the item's own SCIFI run clip (81 frames) in the hero's clip.
    const backRun = 'SCIFI_sniper_run_anim'
    const heroRun = '@SCIFI_sniper_run_anim'
    for (const frame of [0, 20, 40, 60, 80]) {
      for (const bone of ['rocket_base_JNT', 'rocket_top_JNT', 'cape_R_06_JNT', 'caoe_L_06_JNT']) {
        expectSameQuat(clipQuat(merged, heroRun, bone, frame), clipQuat(back, backRun, bone, frame), `${bone} run frame ${frame}`)
      }
    }
    // Idle (`scifi_sniper_idle` in the item, `sniper_idle_anim` in the hero) moves the pack too.
    for (const frame of [0, 100, 250]) {
      expectSameQuat(clipQuat(merged, 'sniper_idle_anim', 'rocket_base_JNT', frame), clipQuat(back, 'scifi_sniper_idle', 'rocket_base_JNT', frame), `rocket idle ${frame}`)
    }
    // The rifle's barrels and gear play their own assassination clip.
    const gunClip = 'scifi_sniper_assassinate_cast4_aggressive'
    for (const frame of [0, 20, 55, 100]) {
      for (const bone of ['gun_barrel_center_JNT', 'gun_barrel_bot_L_04_JNT', 'gun_gear_front_JNT']) {
        expectSameQuat(clipQuat(merged, gunClip, bone, frame), clipQuat(gun, gunClip, bone, frame), `${bone} cast frame ${frame}`)
      }
    }
    // A copy-for-rarity clip plays the same run motion.
    for (const bone of ['rocket_base_JNT', 'cape_R_06_JNT']) {
      expectSameQuat(clipQuat(merged, '@SCIFI_sniper_run_anim_copy_for_rarity', bone, 40), clipQuat(back, backRun, bone, 40), `${bone} rarity copy`)
    }
  }, 60000)

  it('Earthshaker Deep Magma Totem: клип предмета длиннее idle героя, кадры совпадают по времени', () => {
    const hero = read('models/heroes/earthshaker/earthshaker.vmdl_c')
    const item = read('models/items/earthshaker/deep_magma/deep_magma_totem.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableAnimations(hero, [item])
    expect(merged).not.toBe(hero)
    expect(dataBoneNames(merged).map((n) => n.toLowerCase())).toEqual(expect.arrayContaining(['jaw_0_l', 'tongue_0_l']))
    // Hero idle has 45 frames, the totem's own idle 294; frames 0..44 play in sync.
    for (const frame of [0, 10, 20, 30, 44]) {
      expectSameQuat(clipQuat(merged, 'idle_anim', 'jaw_0_l', frame), clipQuat(item, 'totem_idle', 'jaw_0_l', frame), `jaw frame ${frame}`)
    }
  }, 60000)

  it('Dawnbreaker Astral Herald Weapon: модель с >65535 массивами KV3 собирается и получает анимацию орба', () => {
    const hero = read('models/heroes/dawnbreaker/dawnbreaker.vmdl_c')
    const item = read('models/items/dawnbreaker/dawnbreaker_astral_angel_weapon/dawnbreaker_astral_angel_weapon.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableAnimations(hero, [item])
    expect(merged).not.toBe(hero)
    expect(dataBoneNames(merged).map((n) => n.toLowerCase())).toContain('orb0')
    expect(readKv3(resourceBlock(merged, 'ANIM').data).root.kind).toBe('object')
  }, 60000)

  it('статические предметы без собственных анимированных костей не меняют модель тела', () => {
    const hero = read(HERO)
    const staticItems = [
      'models/items/sniper/scifi_sniper_test_head/scifi_sniper_test_head.vmdl_c',
      'models/items/sniper/scifi_sniper_test_shoulder/scifi_sniper_test_shoulder.vmdl_c',
      'models/items/sniper/scifi_sniper_test_arms/scifi_sniper_test_arms.vmdl_c'
    ].map(read)
    expect(withWearableAnimations(hero, staticItems)).toBe(hero)
  }, 60000)
})
