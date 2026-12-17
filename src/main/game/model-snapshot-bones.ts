/**
 * Snapshot particles skinned to unique wearable bones.
 *
 * A particle system may use `m_hSnapshot` (`.vsnap_c`) whose `string_list` names the model bones
 * its snapshot points are skinned to (Sniper's jetpack gear effect names `rocket_mid_JNT`). Once
 * an animated wearable is baked into a static host-bone model, those unique bones no longer exist;
 * the snapshot then loses its skinning anchor and its particles scatter while the hero moves.
 * Rewriting the snapshot's bone names to the host ancestors present in the static model keeps
 * the baked particle positions and follows the body.
 */
import { numberOf, readKv3, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock } from './resource'

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')

/** Lower-case lookup -> the exact bone name as the model's DATA skeleton spells it. */
export function modelBoneNameMap(model: Buffer): Map<string, string> {
  const out = new Map<string, string>()
  try {
    const sk = get(readKv3(resourceBlock(model, 'DATA').data).root, 'm_modelSkeleton')
    for (const n of list(get(sk, 'm_boneName'))) {
      const name = text(n)
      if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), name)
    }
  } catch { /* empty */ }
  return out
}

function boneParents(model: Buffer): Map<string, string> {
  const out = new Map<string, string>()
  try {
    const agrp = readKv3(resourceBlock(model, 'AGRP').data)
    const bones = list(get(get(agrp.root, 'm_decodeKey'), 'm_boneArray'))
    const names = bones.map((b) => text(get(b, 'm_name')))
    bones.forEach((b, i) => {
      const name = text(get(b, 'm_name')).toLowerCase()
      const p = get(b, 'm_parent')
      if (!name || p?.kind !== 'number') return
      const index = Math.trunc(numberOf(agrp, p))
      if (index >= 0 && index < names.length && names[index]) out.set(name, names[index].toLowerCase())
    })
  } catch { /* no AGRP */ }
  if (out.size === 0) {
    try {
      const data = readKv3(resourceBlock(model, 'DATA').data)
      const sk = get(data.root, 'm_modelSkeleton')
      const names = list(get(sk, 'm_boneName')).map(text)
      const parents = list(get(sk, 'm_nParent'))
      names.forEach((name, i) => {
        const p = parents[i]
        if (!name || p?.kind !== 'number') return
        const index = Math.trunc(numberOf(data, p))
        if (index >= 0 && index < names.length && names[index]) out.set(name.toLowerCase(), names[index].toLowerCase())
      })
    } catch { /* no DATA */ }
  }
  return out
}

/**
 * A copy of `snapshot` with every non-empty `string_list` bone remapped from the original item
 * hierarchy to a bone present in `available` (lower-case -> actual name), or null when no name
 * changes. Unmappable names fall back to the model's root/first available bone.
 */
export function remapSnapshotBones(snapshot: Buffer, sourceModel: Buffer | null, available: ReadonlyMap<string, string>): Buffer | null {
  if (available.size === 0) return null
  try {
    const kv = readKv3(resourceBlock(snapshot, 'DATA').data)
    const namesNode = get(kv.root, 'string_list')
    if (namesNode?.kind !== 'array') return null
    const parents = sourceModel ? boneParents(sourceModel) : new Map<string, string>()
    const fallback = available.get('root') ?? available.get('spine_1') ?? [...available.values()][0]
    let changed = false
    const mapBone = (bone: string): string => {
      const lower = bone.toLowerCase()
      const direct = available.get(lower)
      if (direct) return direct
      let cur = parents.get(lower) ?? ''
      const seen = new Set<string>()
      while (cur && !seen.has(cur)) {
        seen.add(cur)
        const hit = available.get(cur)
        if (hit) return hit
        cur = parents.get(cur) ?? ''
      }
      changed = true
      return fallback
    }
    for (const item of namesNode.items) {
      if (item.kind !== 'string' || !item.value) continue
      const mapped = mapBone(item.value)
      if (mapped !== item.value) {
        item.value = mapped
        changed = true
      }
    }
    return changed ? resourceBlock(snapshot, 'DATA').replace(writeKv3(kv)) : null
  } catch {
    return null
  }
}
