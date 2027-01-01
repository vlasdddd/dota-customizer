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
import { numberOf, readKv3, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock } from './resource'

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')
const numberAt = (kv: Kv3Block, n: Kv3Node | undefined): number => (n?.kind === 'number' ? numberOf(kv, n) : -1)

export interface SnapshotSkinPoint {
  /** Rest position in the bind space of the model the snapshot was taken from. */
  position: [number, number, number]
  /** Skeleton bones it is skinned to, lowercased names with their weights. */
  bones: Array<{ name: string; weight: number }>
}

/** Valve block-compressed buffer (`SNAP` blocks) as plain bytes, or null when unreadable. */
function decompressBlock(input: Buffer): Buffer | null {
  if (input.length < 4) return null
  const declared = input.readUInt32LE(0)
  if (declared > 0x7fffffff) {
    const size = declared & 0x7fffffff
    return input.length >= 4 + size ? input.subarray(4, 4 + size) : null
  }
  const size = declared
  const out = Buffer.alloc(size)
  let read = 4
  let written = 0
  let mask = 0
  let left = 0
  while (written < size) {
    if (left === 0) {
      if (read + 2 > input.length) return null
      mask = input.readUInt16LE(read)
      read += 2
      left = 16
    }
    if (mask & 1) {
      if (read + 2 > input.length) return null
      const offsetSize = input.readUInt16LE(read)
      read += 2
      const offset = (offsetSize >> 4) + 1
      const length = (offsetSize & 0xf) + 3
      if (offset > written || written + length > size) return null
      for (let k = 0; k < length; k++) out[written + k] = out[written - offset + k]
      written += length
    } else {
      if (read >= input.length) return null
      out[written++] = input[read++]
    }
    mask >>= 1
    left--
  }
  return out
}

/**
 * Point positions and bone weights of a compiled `.vsnap_c` particle snapshot. The positions live
 * in the bind space of the model the snapshot was taken from; the game skins them with the bones of
 * the model that hosts the particle.
 */
export function snapshotSkinPoints(snapshot: Buffer): SnapshotSkinPoint[] {
  try {
    const kv = readKv3(resourceBlock(snapshot, 'DATA').data)
    const root = kv.root
    const names = list(get(root, 'string_list')).map((n) => text(n).toLowerCase())
    const count = Math.max(0, Math.trunc(numberAt(kv, get(root, 'num_particles'))))
    const fields = list(get(root, 'attributes')).flatMap((a) => {
      if (a.kind !== 'object') return []
      const offset = Math.trunc(numberAt(kv, get(a, 'data_offset')))
      const size = Math.trunc(numberAt(kv, get(a, 'data_size')))
      return offset >= 0 && size >= 0 ? [{ name: text(get(a, 'name')), type: text(get(a, 'type')), offset, size }] : []
    })
    const pos = fields.find((f) => f.name === 'position')
    const skin = fields.find((f) => f.type === 'skinning')
    if (!pos || !skin || count === 0) return []
    const raw = resourceBlock(snapshot, 'SNAP').data
    const data = decompressBlock(raw)
    if (!data) return []
    const points: SnapshotSkinPoint[] = []
    for (let i = 0; i < count; i++) {
      const p = pos.offset + i * 12
      const s = skin.offset + i * 24
      if (p + 12 > data.length || s + 24 > data.length) break
      const bones: SnapshotSkinPoint['bones'] = []
      for (let k = 0; k < 4; k++) {
        const weight = data.readFloatLE(s + 8 + k * 4)
        const index = data.readInt16LE(s + k * 2)
        const name = names[index]
        if (name && Number.isFinite(weight) && weight > 0.0001) bones.push({ name, weight })
      }
      points.push({ position: [data.readFloatLE(p), data.readFloatLE(p + 4), data.readFloatLE(p + 8)], bones })
    }
    return points
  } catch {
    return []
  }
}

/**
 * Mean distance from snapshot points to the bind-pose origins of the bones they are skinned to, in
 * the bind space of `bonePositions`. A snapshot authored on a model fits that model's bind pose much
 * closer than another model whose bind space differs (for example a modern item with a rotated root
 * next to the hero body). Null when no point has all its bones in the model.
 */
export function snapshotBindFit(
  points: readonly SnapshotSkinPoint[],
  bonePositions: ReadonlyMap<string, readonly number[]>
): number | null {
  let sum = 0
  let counted = 0
  for (const point of points) {
    if (point.bones.length === 0) continue
    let total = 0
    let x = 0
    let y = 0
    let z = 0
    let complete = true
    for (const bone of point.bones) {
      const at = bonePositions.get(bone.name)
      if (!at) {
        complete = false
        break
      }
      x += at[0] * bone.weight
      y += at[1] * bone.weight
      z += at[2] * bone.weight
      total += bone.weight
    }
    if (!complete || total < 0.5) continue
    sum += Math.hypot(point.position[0] - x / total, point.position[1] - y / total, point.position[2] - z / total)
    counted++
  }
  return counted > 0 ? sum / counted : null
}

/** How a snapshot's points go from one model's bind pose into another's: quarter turns left, then a shift. */
export interface BindMove {
  turns: number
  by: [number, number, number]
}

function turnPoint(x: number, y: number, z: number, turns: number): [number, number, number] {
  for (let i = 0; i < turns; i++) [x, y, z] = [-y, x, z]
  return [x, y, z]
}

/**
 * The turn-and-shift between two skeletons' bind poses that the bones they share agree on best
 * (a modern item with a rotated root against the hero body is a quarter turn; a mount raised above
 * its rider is a shift). One joint of a chain may sit a little differently in the two files (a
 * slightly different rest rotation on an end bone), so the shift is the consensus of the bones that
 * agree within a unit and a half rather than demanding every shared bone fit exactly. Null when no
 * shared bones exist, fewer than half agree, or the best move is the identity.
 */
export function bindMoveBetween(
  from: ReadonlyMap<string, readonly number[]>,
  to: ReadonlyMap<string, readonly number[]>
): BindMove | null {
  const shared: Array<{ from: readonly number[]; to: readonly number[] }> = []
  for (const [name, a] of from) {
    const b = to.get(name)
    if (b) shared.push({ from: a, to: b })
  }
  if (shared.length === 0) return null
  const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b)
    const mid = sorted.length >> 1
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  }
  let best: { move: BindMove; inliers: number; error: number } | null = null
  for (let turns = 0; turns < 4; turns++) {
    const shifts = shared.map((pair) => {
      const t = turnPoint(pair.from[0], pair.from[1], pair.from[2], turns)
      return [pair.to[0] - t[0], pair.to[1] - t[1], pair.to[2] - t[2]] as [number, number, number]
    })
    const center: [number, number, number] = [
      median(shifts.map((s) => s[0])),
      median(shifts.map((s) => s[1])),
      median(shifts.map((s) => s[2]))
    ]
    const inliers = shifts.filter((s) => Math.abs(s[0] - center[0]) <= 1.5 && Math.abs(s[1] - center[1]) <= 1.5 && Math.abs(s[2] - center[2]) <= 1.5)
    if (inliers.length === 0) continue
    const by: [number, number, number] = [
      inliers.reduce((sum, s) => sum + s[0], 0) / inliers.length,
      inliers.reduce((sum, s) => sum + s[1], 0) / inliers.length,
      inliers.reduce((sum, s) => sum + s[2], 0) / inliers.length
    ]
    const error = inliers.reduce((sum, s) => sum + Math.hypot(s[0] - by[0], s[1] - by[1], s[2] - by[2]), 0) / inliers.length
    if (!best || inliers.length > best.inliers || (inliers.length === best.inliers && error < best.error)) {
      best = { move: { turns, by }, inliers: inliers.length, error }
    }
  }
  if (!best || best.inliers * 2 < shared.length) return null
  const { turns, by } = best.move
  return turns === 0 && by.every((v) => Math.abs(v) <= 0.5) ? null : best.move
}

/**
 * A copy of `.vsnap_c` with every point moved by `move`: positions are turned and shifted, normals
 * are turned. The SNAP block is rewritten uncompressed (high bit of its size header set), which the
 * game reads the same as a compressed one. Null when the snapshot cannot be read or the move does
 * not fit its attributes.
 */
export function movedSnapshot(snapshot: Buffer, move: BindMove): Buffer | null {
  try {
    const kv = readKv3(resourceBlock(snapshot, 'DATA').data)
    const count = Math.trunc(numberAt(kv, get(kv.root, 'num_particles')))
    if (!(count > 0)) return null
    const unpacked = decompressBlock(resourceBlock(snapshot, 'SNAP').data)
    if (!unpacked) return null
    const bytes = Buffer.from(unpacked)
    let offset = 0
    let movedPosition = false
    for (const attribute of list(get(kv.root, 'attributes'))) {
      if (attribute.kind !== 'object') return null
      const type = text(get(attribute, 'type'))
      const name = text(get(attribute, 'name'))
      const width = type === 'skinning'
        ? 24
        : type === 'float3' || type === 'vector'
          ? 12
          : type === 'float' || type === 'int' || type === 'string' || type === 'bone'
            ? 4
            : -1
      if (width < 0) return null
      if (width === 12 && (name === 'position' || name === 'normal')) {
        for (let i = 0; i < count; i++) {
          const at = offset + i * 12
          if (at + 12 > bytes.length) return null
          const t = turnPoint(bytes.readFloatLE(at), bytes.readFloatLE(at + 4), bytes.readFloatLE(at + 8), move.turns)
          const shift = name === 'position' ? move.by : [0, 0, 0]
          bytes.writeFloatLE(t[0] + shift[0], at)
          bytes.writeFloatLE(t[1] + shift[1], at + 4)
          bytes.writeFloatLE(t[2] + shift[2], at + 8)
        }
        if (name === 'position') movedPosition = true
      }
      offset += count * width
    }
    if (!movedPosition || offset > bytes.length) return null
    const header = Buffer.alloc(4)
    header.writeUInt32LE((0x80000000 | bytes.length) >>> 0, 0)
    return resourceBlock(snapshot, 'SNAP').replace(Buffer.concat([header, bytes]))
  } catch {
    return null
  }
}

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
