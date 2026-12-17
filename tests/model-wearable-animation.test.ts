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

  it('Sniper: кости ранца и винтовки добавляются в DATA и AGRP, а стоковый ANIM не ломается', () => {
    const hero = read(HERO)
    const back = read(BACK)
    const gun = read(GUN)
    const merged = withWearableSkeletons(hero, [back, gun])
    expect(merged).not.toBe(hero)

    const names = dataBoneNames(merged)
    expect(names).toContain('rocket_base_JNT')
    expect(names).toContain('gun_barrel_center_JNT')
    expect(names.length).toBe(104)
    // The engine's stock animation stream stays untouched: no invented ANIM segments.
    expect(resourceBlock(merged, 'ANIM').data.equals(resourceBlock(hero, 'ANIM').data)).toBe(true)
    const agr = readKv3(resourceBlock(merged, 'AGRP').data)
    const decodeKey = get(agr.root, 'm_decodeKey')
    const agrpBones = list(get(decodeKey, 'm_boneArray'))
    expect(agrpBones.length).toBe(104)
    expect(num(agr, get(decodeKey, 'm_nChannelElements'))).toBe(343)
    const agrpParent = (boneName: string): string => {
      const names = agrpBones.map((b) => text(get(b, 'm_name')))
      const at = names.findIndex((n) => n.toLowerCase() === boneName.toLowerCase())
      expect(at, `AGRP bone ${boneName}`).toBeGreaterThanOrEqual(0)
      const parent = num(agr, get(agrpBones[at], 'm_parent'))
      return parent >= 0 ? names[parent] : ''
    }
    // Parent bones are resolved by name through the donor's real hierarchy (not by a stale index).
    expect(agrpParent('rocket_base_JNT').toLowerCase()).toBe('spine_1')
    expect(agrpParent('cape_R_01_JNT').toLowerCase()).toBe('spine_2')
    expect(agrpParent('caoe_L_01_JNT').toLowerCase()).toBe('spine_2')
    expect(agrpParent('gun_barrel_center_JNT').toLowerCase()).toBe('weaponroot_0')
    // Added bones inherit the item's idle-frame rest pose, never zero scale.
    const hostBones = modelBoneNames(hero)
    const bakedBack = bakeIdlePose(back, hostBones)
    expect(dataBoneRest(merged, 'rocket_base_JNT').pos).toEqual(dataBoneRest(bakedBack, 'rocket_base_JNT').pos)
    const data = readKv3(resourceBlock(merged, 'DATA').data)
    const scales = list(get(get(data.root, 'm_modelSkeleton'), 'm_boneScaleParent')).map((x) => num(data, x))
    expect(scales.slice(52).every((s) => s === 1)).toBe(true)
  }, 60000)

  it('Arc Warden Wraithbinder: кости гаргулий попадают в DATA и AGRP тела с idle-позой, ANIM не тронут', () => {
    const hero = read('models/heroes/arc_warden/arc_warden.vmdl_c')
    const item = read('models/items/arc_warden/aw_ti9_immortal_shoulders/aw_ti9_immortal_shoulders.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableSkeletons(hero, [item])
    expect(merged).not.toBe(hero)
    expect(resourceBlock(merged, 'ANIM').data.equals(resourceBlock(hero, 'ANIM').data)).toBe(true)
    const names = dataBoneNames(merged)
    expect(names).toContain('bip002_pelvis')
    expect(names).toContain('bip003_pelvis')
    const bakedItem = bakeIdlePose(item, modelBoneNames(hero))
    expect(dataBoneRest(merged, 'bip002_pelvis').pos).toEqual(dataBoneRest(bakedItem, 'bip002_pelvis').pos)
    const agr = readKv3(resourceBlock(merged, 'AGRP').data)
    const agrpBones = list(get(get(agr.root, 'm_decodeKey'), 'm_boneArray'))
    const agrpNames = agrpBones.map((b) => text(get(b, 'm_name')))
    expect(agrpNames).toEqual(expect.arrayContaining(names))
    const agrpParent = (boneName: string): string => {
      const at = agrpNames.findIndex((n) => n.toLowerCase() === boneName.toLowerCase())
      expect(at, `AGRP bone ${boneName}`).toBeGreaterThanOrEqual(0)
      const parent = num(agr, get(agrpBones[at], 'm_parent'))
      return parent >= 0 ? agrpNames[parent] : ''
    }
    expect(agrpParent('bip002_pelvis').toLowerCase()).toBe('bip002')
    expect(agrpParent('bip003_pelvis').toLowerCase()).toBe('bip003')
  }, 60000)

  it('Earthshaker Deep Magma Totem: кости тотема попадают в DATA и AGRP без правки ANIM тела', () => {
    const hero = read('models/heroes/earthshaker/earthshaker.vmdl_c')
    const item = read('models/items/earthshaker/deep_magma/deep_magma_totem.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableSkeletons(hero, [item])
    expect(merged).not.toBe(hero)
    expect(dataBoneNames(merged).map((n) => n.toLowerCase())).toEqual(expect.arrayContaining(['jaw_0_l', 'tongue_0_l']))
    expect(resourceBlock(merged, 'ANIM').data.equals(resourceBlock(hero, 'ANIM').data)).toBe(true)
    const agr = readKv3(resourceBlock(merged, 'AGRP').data)
    const agrpNames = list(get(get(agr.root, 'm_decodeKey'), 'm_boneArray')).map((b) => text(get(b, 'm_name')))
    expect(agrpNames.map((n) => n.toLowerCase())).toEqual(expect.arrayContaining(['jaw_0_l', 'tongue_0_l']))
  }, 60000)

  it('Dawnbreaker Astral Herald Weapon: кость orb0 добавляется в DATA и AGRP, ANIM остаётся стоковым', () => {
    const hero = read('models/heroes/dawnbreaker/dawnbreaker.vmdl_c')
    const item = read('models/items/dawnbreaker/dawnbreaker_astral_angel_weapon/dawnbreaker_astral_angel_weapon.vmdl_c')
    expect(hasAnimatedWearableTracks(hero, item)).toBe(true)
    const merged = withWearableSkeletons(hero, [item])
    expect(merged).not.toBe(hero)
    expect(dataBoneNames(merged).map((n) => n.toLowerCase())).toContain('orb0')
    const agr = readKv3(resourceBlock(merged, 'AGRP').data)
    const agrpNames = list(get(get(agr.root, 'm_decodeKey'), 'm_boneArray')).map((b) => text(get(b, 'm_name')))
    expect(agrpNames.map((n) => n.toLowerCase())).toContain('orb0')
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
