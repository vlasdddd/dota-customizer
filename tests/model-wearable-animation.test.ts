import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { withWearableSkeletons, hasAnimatedWearableTracks } from '../src/main/game/model-wearable-animation'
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

function dataBoneNames(model: Buffer): string[] {
  const data = readKv3(resourceBlock(model, 'DATA').data)
  return list(get(get(data.root, 'm_modelSkeleton'), 'm_boneName')).map(text)
}

function dataBoneRest(model: Buffer, bone: string): { pos: number[]; rot: number[] } {
  const data = readKv3(resourceBlock(model, 'DATA').data)
  const sk = get(data.root, 'm_modelSkeleton')
  const names = list(get(sk, 'm_boneName')).map(text)
  const i = names.findIndex((n) => n.toLowerCase() === bone.toLowerCase())
  expect(i, `DATA bone ${bone}`).toBeGreaterThanOrEqual(0)
  return {
    pos: floats(data, list(get(sk, 'm_bonePosParent'))[i]),
    rot: floats(data, list(get(sk, 'm_boneRotParent'))[i])
  }
}

describe.skipIf(!fs.existsSync(STOCK))('кости анимированных предметов в скелете тела (Sniper и др.)', () => {
  const archive = fs.existsSync(STOCK) ? new VpkArchive(STOCK) : null
  const read = (p: string) => archive!.read(p)!
  const HERO = 'models/heroes/sniper/sniper.vmdl_c'
  const BACK = 'models/items/sniper/scifi_sniper_test_back/scifi_sniper_test_back.vmdl_c'
  const GUN = 'models/items/sniper/scifi_sniper_test_gun/scifi_sniper_test_gun.vmdl_c'

  it('Sniper: кости ранца и винтовки добавляются в DATA, а стоковые AGRP/ANIM не ломаются', () => {
    const hero = read(HERO)
    const back = read(BACK)
    const gun = read(GUN)
    const merged = withWearableSkeletons(hero, [back, gun])
    expect(merged).not.toBe(hero)

    const names = dataBoneNames(merged)
    expect(names).toContain('rocket_base_JNT')
    expect(names).toContain('gun_barrel_center_JNT')
    expect(names.length).toBe(104)
    // The engine's animation data is stock and untouched: no invented AGRP channels/segments.
    expect(resourceBlock(merged, 'AGRP').data.equals(resourceBlock(hero, 'AGRP').data)).toBe(true)
    expect(resourceBlock(merged, 'ANIM').data.equals(resourceBlock(hero, 'ANIM').data)).toBe(true)
    // Added bones inherit the item's idle-frame rest pose, never zero scale.
    const hostBones = modelBoneNames(hero)
    const bakedBack = bakeIdlePose(back, hostBones)
    expect(dataBoneRest(merged, 'rocket_base_JNT').pos).toEqual(dataBoneRest(bakedBack, 'rocket_base_JNT').pos)
    const data = readKv3(resourceBlock(merged, 'DATA').data)
    const scales = list(get(get(data.root, 'm_modelSkeleton'), 'm_boneScaleParent')).map((x) => num(data, x))
    expect(scales.slice(52).every((s) => s === 1)).toBe(true)
  }, 60000)

  it('Earthshaker Deep Magma Totem: кости тотема попадают в DATA без правки анимаций тела', () => {
    const hero = read('models/heroes/earthshaker/earthshaker.vmdl_c')
    const item = read('models/items/earthshaker/deep_magma/deep_magma_totem.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableSkeletons(hero, [item])
    expect(merged).not.toBe(hero)
    expect(dataBoneNames(merged).map((n) => n.toLowerCase())).toEqual(expect.arrayContaining(['jaw_0_l', 'tongue_0_l']))
    expect(resourceBlock(merged, 'AGRP').data.equals(resourceBlock(hero, 'AGRP').data)).toBe(true)
    expect(resourceBlock(merged, 'ANIM').data.equals(resourceBlock(hero, 'ANIM').data)).toBe(true)
  }, 60000)

  it('Dawnbreaker Astral Herald Weapon: кость orb0 добавляется в DATA, ANIM остаётся стоковым', () => {
    const hero = read('models/heroes/dawnbreaker/dawnbreaker.vmdl_c')
    const item = read('models/items/dawnbreaker/dawnbreaker_astral_angel_weapon/dawnbreaker_astral_angel_weapon.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableSkeletons(hero, [item])
    expect(merged).not.toBe(hero)
    expect(dataBoneNames(merged).map((n) => n.toLowerCase())).toContain('orb0')
    expect(resourceBlock(merged, 'ANIM').data.equals(resourceBlock(hero, 'ANIM').data)).toBe(true)
  }, 60000)

  it('статические предметы не считаются анимированными донорами', () => {
    const hero = read(HERO)
    const staticItems = [
      'models/items/sniper/scifi_sniper_test_head/scifi_sniper_test_head.vmdl_c',
      'models/items/sniper/scifi_sniper_test_shoulder/scifi_sniper_test_shoulder.vmdl_c',
      'models/items/sniper/scifi_sniper_test_arms/scifi_sniper_test_arms.vmdl_c'
    ].map(read)
    for (const item of staticItems) expect(hasAnimatedWearableTracks(hero, item)).toBe(false)
  }, 60000)
})
