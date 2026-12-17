import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { bakeIdlePose } from '../src/main/game/model-idle-pose'
import { modelBoneNames } from '../src/main/game/model-attachments'
import { resourceBlock, resourceBlocks } from '../src/main/game/resource'
import { readKv3, numberOf } from '../src/main/game/kv3'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

function rows(p: number[], q: number[]) {
  const [x, y, z, w] = q
  const r = [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)
  ]
  return [r[0], r[1], r[2], p[0], r[3], r[4], r[5], p[1], r[6], r[7], r[8], p[2]]
}
function joined(a: number[], b: number[]) {
  const o = new Array(12)
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 4) * 4
    const col = i % 4
    let s = 0
    for (let k = 0; k < 3; k++) s += a[row + k] * b[k * 4 + col]
    o[i] = col === 3 ? s + a[row + 3] : s
  }
  return o
}
/** World positions of the model's rest pose, by lowercase bone name. `block` is DATA or AGRP. */
function restWorld(model: Buffer, block: 'DATA' | 'AGRP' = 'DATA'): Map<string, number[]> {
  const kv = readKv3(resourceBlock(model, block).data)
  const num = (n: any) => numberOf(kv, n) ?? 0
  const out = new Map<string, number[]>()
  if (kv.root.kind !== 'object') return out
  if (block === 'DATA') {
    const sk = kv.root.members.get('m_modelSkeleton')
    if (sk?.kind !== 'object') return out
    const g = (k: string) => (sk.members.get(k)?.kind === 'array' ? (sk.members.get(k) as { items: any[] }).items : [])
    const names = g('m_boneName')
    const parents = g('m_nParent')
    const pos = g('m_bonePosParent')
    const rot = g('m_boneRotParent')
    const world: number[][] = []
    for (let i = 0; i < names.length; i++) {
      const p = parents[i] ? num(parents[i]) : -1
      const local = rows((pos[i]?.items || []).map(num), (rot[i]?.items || []).map(num))
      world[i] = p >= 0 && world[p] ? joined(world[p], local) : local
    }
    names.forEach((n: any, i: number) => out.set(String(n.value).toLowerCase(), [world[i][3], world[i][7], world[i][11]]))
    return out
  }
  const decode = kv.root.members.get('m_decodeKey')
  const bones = decode?.kind === 'object' ? decode.members.get('m_boneArray') : undefined
  if (bones?.kind !== 'array') return out
  const world: number[][] = []
  for (let i = 0; i < bones.items.length; i++) {
    const b = bones.items[i]
    if (b.kind !== 'object') continue
    const parentNode = b.members.get('m_parent')
    const p = parentNode ? num(parentNode) : -1
    const posNode = b.members.get('m_pos')
    const rotNode = b.members.get('m_quat')
    const pos = posNode?.kind === 'array' ? posNode.items.map(num) : [0, 0, 0]
    const rot = rotNode?.kind === 'array' ? rotNode.items.map(num) : [0, 0, 0, 1]
    const local = rows(pos, rot)
    world[i] = p >= 0 && world[p] ? joined(world[p], local) : local
    const nameNode = b.members.get('m_name')
    if (nameNode?.kind === 'string') out.set(nameNode.value.toLowerCase(), [world[i][3], world[i][7], world[i][11]])
  }
  return out
}
describe.skipIf(!fs.existsSync(STOCK))('поза idle в rest-скелете моделей предметов', () => {
  const archive = fs.existsSync(STOCK) ? new VpkArchive(STOCK) : null
  const read = (p: string) => archive!.read(p)!

  it('Arc Warden Wraithbinder: гарпии в rest-позе стоят на плечах, а не впереди', () => {
    const item = read('models/items/arc_warden/aw_ti9_immortal_shoulders/aw_ti9_immortal_shoulders.vmdl_c')
    const body = read('models/heroes/arc_warden/arc_warden.vmdl_c')
    const hostBones = modelBoneNames(body)
    const before = restWorld(item)
    // В bind-позе таз гарпии сдвинут на 41 единицу вперёд от корня (x ≈ 30).
    expect(before.get('bip002_pelvis')![0]).toBeGreaterThan(25)
    const baked = bakeIdlePose(item, hostBones)
    expect(baked).not.toBe(item)
    const after = restWorld(baked)
    // В первом кадре idle-клипа таз стоит у корня гарпии (x ≈ -11.5), на плече героя.
    expect(after.get('bip002_pelvis')![0]).toBeCloseTo(-11.5, 1)
    expect(after.get('bip002_pelvis')![2]).toBeCloseTo(153.9, 0)
    // Общие с героем кости не меняются.
    let shared = 0
    for (const bone of hostBones) {
      const a = before.get(bone)
      const b = after.get(bone)
      if (!a || !b) continue
      shared++
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), bone).toBeLessThan(0.05)
    }
    expect(shared).toBeGreaterThan(0)
    // Игровые анимации не ключуют кости гарпий, и игра берёт их rest-позу из AGRP.
    const agrpBefore = restWorld(item, 'AGRP')
    const agrpAfter = restWorld(baked, 'AGRP')
    expect(agrpBefore.get('bip002_pelvis')![0]).toBeGreaterThan(25)
    expect(agrpAfter.get('bip002_pelvis')![0]).toBeCloseTo(-11.5, 1)
    expect(agrpAfter.get('bip002_pelvis')![2]).toBeCloseTo(153.9, 0)
    for (const bone of hostBones) {
      const a = agrpBefore.get(bone)
      const b = agrpAfter.get(bone)
      if (!a || !b) continue
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), bone).toBeLessThan(0.05)
    }
    // Все блоки на месте, модель читается.
    expect(resourceBlocks(baked).map((b) => b.name)).toEqual(resourceBlocks(item).map((b) => b.name))
    expect(bakeIdlePose(baked, hostBones)).toBe(baked)
  }, 30000)

  it('Dark Willow Dark Carnival: щупальца плаща встают в позу idle, общие кости не тронуты', () => {
    const item = read('models/items/dark_willow/dark_willow_dark_carnival/dark_willow_dark_carnival_back.vmdl_c')
    const body = read('models/heroes/dark_willow/dark_willow.vmdl_c')
    const hostBones = modelBoneNames(body)
    const before = restWorld(item)
    const baked = bakeIdlePose(item, hostBones)
    expect(baked).not.toBe(item)
    const after = restWorld(baked)
    const bone = 'tentacleupper_7_l'
    const moved = Math.hypot(
      before.get(bone)![0] - after.get(bone)![0],
      before.get(bone)![1] - after.get(bone)![1],
      before.get(bone)![2] - after.get(bone)![2]
    )
    expect(moved).toBeGreaterThan(10)
    let shared = 0
    for (const sharedBone of hostBones) {
      const a = before.get(sharedBone)
      const b = after.get(sharedBone)
      if (!a || !b) continue
      shared++
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), sharedBone).toBeLessThan(0.05)
    }
    expect(shared).toBeGreaterThan(0)
    expect(resourceBlocks(baked).map((b) => b.name)).toEqual(resourceBlocks(item).map((b) => b.name))
  }, 30000)

  it('модель без idle-клипа остаётся байт-в-байт прежней', () => {
    const head = read('models/items/undying/undying_dark_carnival/undying_dark_carnival_head.vmdl_c')
    const body = read('models/heroes/undying/undying.vmdl_c')
    expect(bakeIdlePose(head, modelBoneNames(body))).toBe(head)
    const pyrexae = read('models/items/jakiro/jakiro_singer_of_ice_and_fire_head/jakiro_singer_of_ice_and_fire_head.vmdl_c')
    const jakiro = read('models/heroes/jakiro/jakiro.vmdl_c')
    expect(bakeIdlePose(pyrexae, modelBoneNames(jakiro))).toBe(pyrexae)
  }, 30000)
})
