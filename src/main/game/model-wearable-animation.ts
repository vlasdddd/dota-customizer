/**
 * Animation tracks of an animated wearable carried by the hero body.
 *
 * Immortal items whose `visuals` set `skip_model_combine: 1` (Sniper's Ardalan Interpack, its
 * rifle and many other animated pieces) carry their own clip set for the extra bones they add:
 * the pack rocket and side capes, a rifle's barrels, a cloak's tassels. In the original game the
 * item model is played beside the hero model, so its own clip moves those bones while the hero's
 * matching clip moves the shared ones. Put under a stock wearable path, the model is combined with
 * the hero body and its own clips are not played: shared bones follow the hero, extra bones stay
 * in their rest pose (see model-idle-pose.ts), and the piece looks frozen and drifts off during
 * a run.
 *
 * So the extra bones and the channels that move them are copied into the hero model itself:
 *  - unique bones join the host's DATA and AGRP skeletons;
 *  - the host's decode key gains Position/Angle/Scale elements for those bones;
 *  - for every clip the host and wearable share (same name, or the same idle activity and length
 *    for `scifi_sniper_idle` -> `sniper_idle_anim`), the wearable's tracks for those extra bones
 *    are appended as fresh segments to the host's frame blocks.
 * The combined item then finds its bones by name on the host and the host plays every frame of
 * the pack's motion. Segments are appended, never shared with another block or clip, and the
 * host's own tracks and animation bytes are left untouched.
 *
 * Layout of ANIM/AGRP from Dota 2 Mod Manager's renderer and model codecs (GPL-3.0-or-later).
 */
import { readKv3, numberOf, setNumber, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'
import { bakeIdlePose } from './model-idle-pose'
import { modelBoneNames } from './model-attachments'
import { joinSkeleton } from './model-merge'

type Num = Extract<Kv3Node, { kind: 'number' }>
type Arr = Extract<Kv3Node, { kind: 'array' }>
type Obj = Extract<Kv3Node, { kind: 'object' }>
type BoneKind = 'position' | 'rotation' | 'scale'
type DecoderName =
  | 'CCompressedStaticFloat'
  | 'CCompressedFullFloat'
  | 'CCompressedStaticVector3'
  | 'CCompressedStaticFullVector3'
  | 'CCompressedAnimVector3'
  | 'CCompressedDeltaVector3'
  | 'CCompressedFullVector3'
  | 'CCompressedStaticQuaternion'
  | 'CCompressedAnimQuaternion'
  | 'CCompressedFullQuaternion'

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')
const num = (kv: Kv3Block, n: Kv3Node | undefined): number => (n?.kind === 'number' ? numberOf(kv, n) : 0)
/** A number node's value, including one just made by numberLike (whose value is in raw bytes). */
function numValue(kv: Kv3Block, n: Kv3Node | undefined): number {
  if (n?.kind !== 'number') return 0
  if (n.raw && n.raw.length) {
    if (n.raw.length === 1) return n.raw.readUInt8(0)
    if (n.raw.length === 2) return n.raw.readUInt16LE(0)
    if (n.raw.length === 4) return n.raw.readUInt32LE(0)
    if (n.raw.length === 8) return Number(n.raw.readBigUInt64LE(0))
  }
  return numberOf(kv, n)
}
const floats = (kv: Kv3Block, n: Kv3Node | undefined, count: number, fallback: number[]): number[] => {
  const values = list(n).map((x) => (x.kind === 'number' ? numberOf(kv, x) : NaN))
  return values.length === count && values.every(Number.isFinite) ? values : fallback
}

/** A number of the same storage kind as `like`. */
function numberLike(like: Num | undefined, value: number): Num {
  if (!like || (!like.cell && !like.raw && like.type !== 26 && like.type !== 27)) {
    const raw = Buffer.alloc(4)
    const int = Math.trunc(value)
    if (int > 0x7fffffff || int < -0x80000000) {
      raw.writeUInt32LE(int >>> 0, 0)
      return { kind: 'number', type: 12, cell: null, typeAt: null, raw }
    }
    raw.writeInt32LE(int, 0)
    return { kind: 'number', type: 11, cell: null, typeAt: null, raw }
  }
  const width = like.cell?.width ?? like.raw?.length ?? 4
  const raw = Buffer.alloc(width)
  const isFloat = like.cell?.float || like.type === 5 || like.type === 19
  if (isFloat) {
    if (width === 8) raw.writeDoubleLE(value, 0)
    else raw.writeFloatLE(value, 0)
  } else if (width === 1) raw.writeUInt8(value & 0xff, 0)
  else if (width === 2) raw.writeUInt16LE(value & 0xffff, 0)
  else if (width === 4) raw.writeUInt32LE(value >>> 0, 0)
  else raw.writeBigInt64LE(BigInt(Math.trunc(value)), 0)
  return { ...like, cell: null, typeAt: null, raw }
}

/** A node taken out of a block it lies in, carrying its bytes rather than a place in that block. */
function detached(kv: Kv3Block, n: Kv3Node): Kv3Node {
  if (n.kind === 'number') {
    const c = n.cell
    return {
      ...n,
      cell: null,
      typeAt: null,
      raw: n.raw ? Buffer.from(n.raw) : c ? Buffer.from(kv.buffers[c.buffer].subarray(c.offset, c.offset + c.width)) : undefined
    }
  }
  if (n.kind === 'array') return { ...n, items: n.items.map((x) => detached(kv, x)) }
  if (n.kind === 'object') return { ...n, members: new Map([...n.members].map(([k, v]) => [k, detached(kv, v)])) }
  if (n.kind === 'blob') return { ...n, data: Buffer.from(n.data) }
  return n
}

function sharedBoneNames(donorBones: Obj[], hostNames: Set<string>): string[] {
  return donorBones.map((b) => text(get(b, 'm_name'))).filter((n) => n !== '' && hostNames.has(n.toLowerCase()))
}

interface BoneChannelMap {
  entries: Map<number, { kind: BoneKind; bone: string }>
  channels: Record<BoneKind, Obj | null>
}

function boneChannels(kv: Kv3Block): BoneChannelMap {
  const key = get(kv.root, 'm_decodeKey')
  const entries = new Map<number, { kind: BoneKind; bone: string }>()
  const channels: Record<BoneKind, Obj | null> = { position: null, rotation: null, scale: null }
  for (const channel of list(get(key, 'm_dataChannelArray'))) {
    if (channel.kind !== 'object') continue
    if (text(get(channel, 'm_szChannelClass')) !== 'BoneChannel') continue
    const variable = text(get(channel, 'm_szVariableName'))
    const kind: BoneKind | null = variable === 'Position' ? 'position' : variable === 'Angle' ? 'rotation' : variable === 'Scale' ? 'scale' : null
    if (!kind) continue
    channels[kind] = channel
    const names = list(get(channel, 'm_szElementNameArray'))
    const indices = list(get(channel, 'm_nElementIndexArray'))
    names.forEach((nameNode, i) => {
      const bone = text(nameNode)
      const indexNode = indices[i]
      if (!bone || indexNode?.kind !== 'number') return
      entries.set(numberOf(kv, indexNode) & 0xffff, { kind, bone })
    })
  }
  return { entries, channels }
}

interface AddedBone {
  name: string
  /** Host AGRP bone index. */
  agrIndex: number
  /** Host DATA skeleton bone index. */
  dataIndex: number
  elements: Record<BoneKind, { id: number; mask: number }>
}

interface HostChannels {
  kv: Kv3Block
  channels: Record<BoneKind, Obj>
  masks: Record<BoneKind, number>
}

function setNumberMember(kv: Kv3Block, obj: Obj, key: string, value: number): void {
  const node = obj.members.get(key)
  if (node?.kind === 'number') {
    if (setNumber(kv, node, value)) return
    obj.members.set(key, numberLike(node, value))
    return
  }
  obj.members.set(key, numberLike(undefined, value))
}

function arrayTemplate(kv: Kv3Block, path: string, count: number): Arr | null {
  const sk = get(kv.root, 'm_modelSkeleton')
  const arr = get(sk, path)
  if (arr?.kind !== 'array') return null
  if (arr.items.length === 0) return null
  const sample = arr.items[0]
  const values: Num[] = []
  if (sample?.kind === 'array') {
    const like = sample.items[0]
    for (let i = 0; i < count; i++) values.push(numberLike(like?.kind === 'number' ? like : undefined, 0))
    return { ...sample, items: values }
  }
  for (let i = 0; i < count; i++) values.push(numberLike(sample?.kind === 'number' ? sample : undefined, 0))
  return { kind: 'array', items: values }
}

function appendDataSkeleton(
  dataKv: Kv3Block,
  donorDataKv: Kv3Block,
  hostNames: Map<string, number>,
  donorNames: Map<string, number>,
  added: Array<{ name: string; parentName: string | null; pos: number[]; rot: number[]; scale: number; donorIndex: number }>
): void {
  const sk = get(dataKv.root, 'm_modelSkeleton')
  const dsk = get(donorDataKv.root, 'm_modelSkeleton')
  if (sk?.kind !== 'object' || dsk?.kind !== 'object') return
  const hostArray = (key: string): Arr | null => {
    const a = get(sk, key)
    return a?.kind === 'array' ? a : null
  }
  const donorArray = (key: string): Arr | null => {
    const a = get(dsk, key)
    return a?.kind === 'array' ? a : null
  }
  const names = hostArray('m_boneName')!
  const parents = hostArray('m_nParent')!
  const spheres = hostArray('m_boneSphere')
  const flags = hostArray('m_nFlag')
  const positions = hostArray('m_bonePosParent')!
  const rotations = hostArray('m_boneRotParent')!
  const scales = hostArray('m_boneScaleParent')
  const dNames = donorArray('m_boneName')
  const dParents = donorArray('m_nParent')
  const dSpheres = donorArray('m_boneSphere')
  const dFlags = donorArray('m_nFlag')
  const dPositions = donorArray('m_bonePosParent')
  const dRotations = donorArray('m_boneRotParent')
  const dScales = donorArray('m_boneScaleParent')

  for (const bone of added) {
    const donorAt = donorNames.get(bone.name.toLowerCase()) ?? bone.donorIndex
    names.items.push({ kind: 'string', value: bone.name })
    let parentIndex = -1
    if (bone.parentName) {
      const at = hostNames.get(bone.parentName.toLowerCase())
      if (at !== undefined) parentIndex = at
    }
    parents.items.push(numberLike(parents.items[0] as Num | undefined, parentIndex))
    if (spheres) {
      const like = (dSpheres?.items[donorAt] as Num | undefined) ?? (spheres.items[0] as Num | undefined)
      spheres.items.push(numberLike(like, 0))
    }
    if (flags) {
      const like = (dFlags?.items[donorAt] as Num | undefined) ?? (flags.items[0] as Num | undefined)
      flags.items.push(numberLike(like, 0))
    }
    const pos = (dPositions?.items[donorAt] as Kv3Node | undefined) ?? null
    const rot = (dRotations?.items[donorAt] as Kv3Node | undefined) ?? null
    const moved = (source: Kv3Node | null, template: Kv3Node | undefined, values: number[]): Kv3Node => {
      if (source && source.kind === 'array') {
        const copied = detached(donorDataKv, source)
        if (copied.kind === 'array' && copied.items.length === values.length) {
          copied.items = copied.items.map((item, i) => {
            if (item.kind === 'number') return numberLike(item, values[i])
            return numberLike(template && template.kind === 'array' ? (template.items[i] as Num | undefined) : undefined, values[i])
          })
          return copied
        }
      }
      const templateArr = template && template.kind === 'array' ? template : undefined
      return {
        kind: 'array',
        type: templateArr?.type,
        element: templateArr?.element,
        items: values.map((v, i) => numberLike(templateArr?.items[i]?.kind === 'number' ? (templateArr.items[i] as Num) : undefined, v))
      }
    }
    positions.items.push(moved(pos, positions.items[0], bone.pos))
    rotations.items.push(moved(rot, rotations.items[0], bone.rot))
    if (scales) {
      const donorScale = dScales && donorAt < dScales.items.length ? dScales.items[donorAt] : undefined
      const like = (donorScale?.kind === 'number' ? donorScale : scales.items[0]?.kind === 'number' ? scales.items[0] : undefined) as Num | undefined
      scales.items.push(numberLike(like, bone.scale))
    }
  }
}

/**
 * Recomputes every AGRP channel element mask the way Valve's compiler lays them out
 * (`1 << floor(i * 32 / count)` for element i of a channel) and rewrites each ANIM segment's
 * `m_nLocalElementMasks` to the OR of its element masks. Returns element id -> mask.
 */
function canonicalizeElementMasks(agrKv: Kv3Block, animKv: Kv3Block): Map<number, number> {
  const idToMask = new Map<number, number>()
  const decodeKey = get(agrKv.root, 'm_decodeKey')
  // canonicalizeChannels numbered the elements contiguously in this same channel order
  let nextId = 0
  for (const channel of list(get(decodeKey, 'm_dataChannelArray'))) {
    if (channel.kind !== 'object') continue
    const names = list(get(channel, 'm_szElementNameArray'))
    const indices = get(channel, 'm_nElementIndexArray')
    const masks = get(channel, 'm_nElementMaskArray')
    if (indices?.kind !== 'array' || masks?.kind !== 'array') continue
    const n = names.length
    if (n === 0) continue
    const last = masks.items[masks.items.length - 1]
    const like = last?.kind === 'number' ? last as Num : undefined
    while (masks.items.length < n) masks.items.push(numberLike(like, 0))
    if (masks.items.length > n) masks.items.length = n
    for (let i = 0; i < n; i++) {
      const want = (1 << Math.floor((i * 32) / n)) >>> 0
      const existing = masks.items[i]
      masks.items[i] = numberLike(existing?.kind === 'number' ? existing as Num : like, want)
      idToMask.set(nextId++, want)
    }
  }
  for (const segment of list(get(animKv.root, 'm_segmentArray'))) {
    if (segment.kind !== 'object') continue
    const container = get(segment, 'm_container')
    if (container?.kind !== 'blob' || container.data.length < 8) continue
    const data = container.data
    const count = data.readUInt16LE(4)
    if (8 + count * 2 > data.length) continue
    let mask = 0
    for (let i = 0; i < count; i++) {
      const id = data.readUInt16LE(8 + i * 2)
      mask = (mask | (idToMask.get(id) ?? 0)) >>> 0
    }
    const old = segment.members.get('m_nLocalElementMasks')
    segment.members.set('m_nLocalElementMasks', numberLike(old?.kind === 'number' ? old as Num : undefined, mask))
  }
  return idToMask
}

function appendAgrp(
  agrKv: Kv3Block,
  donorAgrKv: Kv3Block,
  hostBoneNames: Map<string, number>,
  donorBones: Obj[],
  donorNames: Map<string, number>,
  added: Array<{ name: string; parentName: string | null; donorIndex: number }>,
  hostChannels: HostChannels,
  animKv: Kv3Block
): AddedBone[] {
  const key = get(agrKv.root, 'm_decodeKey')
  const dkey = get(donorAgrKv.root, 'm_decodeKey')
  const bones = get(key, 'm_boneArray') as Arr
  const dbones = get(dkey, 'm_boneArray') as Arr
  const channelElements = num(agrKv, get(key, 'm_nChannelElements'))
  let nextElement = channelElements
  const kindOrder: BoneKind[] = ['position', 'rotation', 'scale']
  const firstNewIndex = bones.items.length
  const hostTemplate = bones.items[0]?.kind === 'object' ? bones.items[0] as Obj : null
  const hostScaleLike = hostTemplate ? get(hostTemplate, 'm_scale') : undefined

  // Each bone's AGRP rest transform joins the host skeleton; missing optional fields get the
  // defaults the compiled host carries (scale 1), so the engine never sees a zero-scale bone.
  for (const bone of added) {
    const donorIndex = donorNames.get(bone.name.toLowerCase()) ?? bone.donorIndex
    const donorNode = dbones.items[donorIndex]
    if (donorNode?.kind === 'object') {
      const copied = detached(donorAgrKv, donorNode) as Obj
      const parentNode = copied.members.get('m_parent')
      let parentIndex = -1
      if (bone.parentName) {
        const at = hostBoneNames.get(bone.parentName.toLowerCase())
        if (at !== undefined) parentIndex = at
      }
      copied.members.set('m_parent', numberLike(parentNode?.kind === 'number' ? parentNode : undefined, parentIndex))
      if (!copied.members.has('m_scale')) {
        copied.members.set('m_scale', numberLike(hostScaleLike?.kind === 'number' ? hostScaleLike as Num : undefined, 1))
      }
      bones.items.push(copied)
    } else {
      bones.items.push({
        kind: 'object',
        members: new Map<string, Kv3Node>([
          ['m_name', { kind: 'string', value: bone.name }],
          ['m_parent', numberLike(undefined, -1)],
          ['m_pos', { kind: 'array', items: [0, 0, 0].map((v) => numberLike(undefined, v)) }],
          ['m_quat', { kind: 'array', items: [0, 0, 0, 1].map((v) => numberLike(undefined, v)) }],
          ['m_scale', numberLike(hostScaleLike?.kind === 'number' ? hostScaleLike as Num : undefined, 1)],
          ['m_qAlignment', { kind: 'array', items: [0, 0, 0, 0].map((v) => numberLike(undefined, v)) }],
          ['m_flags', numberLike(undefined, 64)]
        ])
      })
    }
  }

  const result: AddedBone[] = added.map((bone, i) => ({
    name: bone.name,
    agrIndex: firstNewIndex + i,
    dataIndex: 0,
    elements: {
      position: { id: 0, mask: 0 },
      rotation: { id: 0, mask: 0 },
      scale: { id: 0, mask: 0 }
    }
  }))

  // Channel elements are numbered in compiler order: all Position elements, then Angle, then Scale.
  const channelSlice: Record<BoneKind, Array<{ boneIndex: number; bone: string; id: number }>> = { position: [], rotation: [], scale: [] }
  for (const kind of kindOrder) {
    for (let i = 0; i < added.length; i++) {
      const id = nextElement++
      channelSlice[kind].push({ boneIndex: i, bone: added[i].name, id })
      result[i].elements[kind].id = id
    }
  }

  for (const kind of kindOrder) {
    const channel = hostChannels.channels[kind]
    const names = get(channel, 'm_szElementNameArray') as Arr
    const indices = get(channel, 'm_nElementIndexArray') as Arr
    const masks = get(channel, 'm_nElementMaskArray') as Arr
    const likeIndex = indices.items[indices.items.length - 1]
    const likeMask = masks.items[masks.items.length - 1]
    for (const entry of channelSlice[kind]) {
      names.items.push({ kind: 'string', value: entry.bone })
      indices.items.push(numberLike(likeIndex?.kind === 'number' ? likeIndex as Num : undefined, entry.id))
      masks.items.push(numberLike(likeMask?.kind === 'number' ? likeMask as Num : undefined, 0))
    }
  }
  const total = nextElement
  const countNode = get(key, 'm_nChannelElements')
  if (countNode?.kind === 'number') {
    if (!setNumber(agrKv, countNode, total)) (key as Obj).members.set('m_nChannelElements', numberLike(countNode, total))
  }

  return result
}

/**
 * Numbers every channel element contiguously in compiler order (all Position elements, then
 * Angle, then Scale, then morphs), moves every segment's element id list to the new numbers,
 * and recomputes the channel masks and every segment's local mask.
 */
function canonicalizeChannels(agrKv: Kv3Block, animKv: Kv3Block): void {
  const decodeKey = get(agrKv.root, 'm_decodeKey')
  const idToNew = new Map<number, number>()
  let next = 0
  for (const channel of list(get(decodeKey, 'm_dataChannelArray'))) {
    if (channel.kind !== 'object') continue
    const indices = get(channel, 'm_nElementIndexArray')
    if (indices?.kind !== 'array') continue
    for (let i = 0; i < indices.items.length; i++) {
      const node = indices.items[i]
      if (node?.kind !== 'number') continue
      const old = numValue(agrKv, node) & 0xffff
      const id = next++
      idToNew.set(old, id)
      indices.items[i] = numberLike(node, id)
    }
  }
  const countNode = get(decodeKey, 'm_nChannelElements')
  if (countNode?.kind === 'number') {
    if (!setNumber(agrKv, countNode, next)) (decodeKey as Obj).members.set('m_nChannelElements', numberLike(countNode, next))
  }
  for (const segment of list(get(animKv.root, 'm_segmentArray'))) {
    if (segment.kind !== 'object') continue
    const container = get(segment, 'm_container')
    if (container?.kind !== 'blob' || container.data.length < 8) continue
    const data = Buffer.from(container.data)
    const count = data.readUInt16LE(4)
    if (8 + count * 2 > data.length) continue
    for (let i = 0; i < count; i++) {
      const at = 8 + i * 2
      const old = data.readUInt16LE(at)
      const mapped = idToNew.get(old)
      if (mapped !== undefined) data.writeUInt16LE(mapped, at)
    }
    segment.members.set('m_container', {
      kind: 'blob',
      data,
      ...(container.flag !== undefined ? { flag: container.flag } : {})
    })
  }
  canonicalizeElementMasks(agrKv, animKv)
}

/** Which host bones were added and their element IDs; also wires host DATA skeleton rows. */
function addDonorSkeleton(
  host: Buffer,
  dataKv: Kv3Block,
  agrKv: Kv3Block,
  donor: Buffer,
  donorDataKv: Kv3Block,
  donorAgrKv: Kv3Block,
  animKv: Kv3Block
): AddedBone[] {
  const hostKey = get(agrKv.root, 'm_decodeKey')
  const hostBones = list(get(hostKey, 'm_boneArray')).filter((b): b is Obj => b.kind === 'object')
  const hostBoneNames = new Map<string, number>()
  hostBones.forEach((b, i) => {
    const name = text(get(b, 'm_name')).toLowerCase()
    if (name) hostBoneNames.set(name, i)
  })
  const hostSet = new Set(hostBoneNames.keys())

  const donorKey = get(donorAgrKv.root, 'm_decodeKey')
  const donorBones = list(get(donorKey, 'm_boneArray')).filter((b): b is Obj => b.kind === 'object')
  const donorNames = new Map<string, number>()
  donorBones.forEach((b, i) => {
    const name = text(get(b, 'm_name')).toLowerCase()
    if (name) donorNames.set(name, i)
  })
  const uniqueNames = donorBones
    .map((b) => text(get(b, 'm_name')))
    .filter((n) => n && !hostSet.has(n.toLowerCase()))
  if (uniqueNames.length === 0) return []

  const donorData = get(donorDataKv.root, 'm_modelSkeleton')
  const donorDataNames = new Map<string, number>()
  list(get(donorData, 'm_boneName')).forEach((n, i) => {
    const name = text(n).toLowerCase()
    if (name) donorDataNames.set(name, i)
  })

  // Name lookup for the host skeleton after every added bone is registered, so a parent that comes
  // after its child in the item file still resolves.
  const hostData = get(dataKv.root, 'm_modelSkeleton')
  const hostDataNames = new Map<string, number>()
  list(get(hostData, 'm_boneName')).forEach((n, i) => {
    const name = text(n).toLowerCase()
    if (name) hostDataNames.set(name, i)
  })
  const firstHostAgr = hostBones.length
  const firstHostData = hostDataNames.size
  const pending = uniqueNames.map((name, i) => {
    const at = donorNames.get(name.toLowerCase())!
    const parentIdx = Math.trunc(num(donorAgrKv, get(donorBones[at], 'm_parent')))
    const parentName = parentIdx >= 0 ? text(get(donorBones[parentIdx], 'm_name')) : null
    const dAt = donorDataNames.get(name.toLowerCase())
    const dSkeleton = get(donorData, 'm_modelSkeleton')
    const pos = floats(donorDataKv, list(get(dSkeleton, 'm_bonePosParent'))[dAt ?? -1], 3, floats(donorAgrKv, get(donorBones[at], 'm_pos'), 3, [0, 0, 0]))
    const rot = floats(donorDataKv, list(get(dSkeleton, 'm_boneRotParent'))[dAt ?? -1], 4, floats(donorAgrKv, get(donorBones[at], 'm_quat'), 4, [0, 0, 0, 1]))
    const donorScales = list(get(dSkeleton, 'm_boneScaleParent'))
    const scale = dAt !== undefined && dAt < donorScales.length ? num(donorDataKv, donorScales[dAt]) : 1
    return {
      name,
      parentName,
      pos,
      rot,
      scale: Number.isFinite(scale) ? scale : 1,
      donorIndex: at,
      dataIndex: firstHostData + i,
      agrIndex: firstHostAgr + i
    }
  })
  for (const bone of pending) {
    hostDataNames.set(bone.name.toLowerCase(), bone.dataIndex)
    hostBoneNames.set(bone.name.toLowerCase(), bone.agrIndex)
  }

  // Host AGRP channels, before appending new elements.
  const hostChannels = boneChannels(agrKv)
  const masks: Record<BoneKind, number> = { position: 0, rotation: 0, scale: 0 }
  for (const kind of ['position', 'rotation', 'scale'] as BoneKind[]) {
    const c = hostChannels.channels[kind]
    const maskArray = c ? get(c, 'm_nElementMaskArray') : undefined
    masks[kind] = list(maskArray).length
  }
  const containerChannels: HostChannels = {
    kv: agrKv,
    channels: {
      position: hostChannels.channels.position!,
      rotation: hostChannels.channels.rotation!,
      scale: hostChannels.channels.scale!
    },
    masks
  }
  if (!containerChannels.channels.position || !containerChannels.channels.rotation || !containerChannels.channels.scale) return []

  appendDataSkeleton(
    dataKv,
    donorDataKv,
    hostDataNames,
    donorDataNames,
    pending
  )
  const added = appendAgrp(agrKv, donorAgrKv, hostBoneNames, donorBones, donorNames, pending, containerChannels, animKv)
  added.forEach((bone, i) => {
    bone.dataIndex = pending[i].dataIndex
    bone.agrIndex = pending[i].agrIndex
  })
  return added
}

// ---------------------------------------------------------------------------------------------
// Animation clips

const DECODER_NAMES: Record<string, DecoderName> = {
  CCompressedStaticFloat: 'CCompressedStaticFloat',
  CCompressedFullFloat: 'CCompressedFullFloat',
  CCompressedStaticVector3: 'CCompressedStaticVector3',
  CCompressedStaticFullVector3: 'CCompressedStaticFullVector3',
  CCompressedAnimVector3: 'CCompressedAnimVector3',
  CCompressedDeltaVector3: 'CCompressedDeltaVector3',
  CCompressedFullVector3: 'CCompressedFullVector3',
  CCompressedStaticQuaternion: 'CCompressedStaticQuaternion',
  CCompressedAnimQuaternion: 'CCompressedAnimQuaternion',
  CCompressedFullQuaternion: 'CCompressedFullQuaternion'
}

function expectedDataLength(decoder: DecoderName, count: number, frames: number): number {
  switch (decoder) {
    case 'CCompressedStaticFloat': return count * 4
    case 'CCompressedFullFloat': return frames * count * 4
    case 'CCompressedStaticVector3': return count * 6
    case 'CCompressedStaticFullVector3': return count * 12
    case 'CCompressedAnimVector3': return frames * count * 6
    case 'CCompressedDeltaVector3': return count * 12 + frames * count * 6
    case 'CCompressedFullVector3': return frames * count * 12
    case 'CCompressedStaticQuaternion': return count * 6
    case 'CCompressedAnimQuaternion': return frames * count * 6
    case 'CCompressedFullQuaternion': return frames * count * 16
  }
}

/** Picks the encoded frames of `chosen` elements out of a segment, keeping the segment's layout. */
function subsetSegmentData(decoder: DecoderName, data: Buffer, count: number, frames: number, chosen: number[]): Buffer | null {
  if (data.length !== expectedDataLength(decoder, count, frames)) return null
  const out: Buffer[] = []
  const each = (size: number, offset: (thing: number, frame: number) => number) => {
    for (let frame = 0; frame < frames; frame++) {
      for (const thing of chosen) {
        const at = offset(thing, frame)
        out.push(data.subarray(at, at + size))
      }
    }
  }
  const perThing = (size: number, offset: (thing: number) => number) => {
    for (const thing of chosen) {
      const at = offset(thing)
      out.push(data.subarray(at, at + size))
    }
  }
  switch (decoder) {
    case 'CCompressedStaticFloat': perThing(4, (t) => t * 4); break
    case 'CCompressedFullFloat': each(4, (t, f) => (f * count + t) * 4); break
    case 'CCompressedStaticVector3': perThing(6, (t) => t * 6); break
    case 'CCompressedStaticFullVector3': perThing(12, (t) => t * 12); break
    case 'CCompressedAnimVector3': each(6, (t, f) => (f * count + t) * 6); break
    case 'CCompressedDeltaVector3':
      perThing(12, (t) => t * 12)
      each(6, (t, f) => count * 12 + (f * count + t) * 6)
      break
    case 'CCompressedFullVector3': each(12, (t, f) => (f * count + t) * 12); break
    case 'CCompressedStaticQuaternion': perThing(6, (t) => t * 6); break
    case 'CCompressedAnimQuaternion': each(6, (t, f) => (f * count + t) * 6); break
    case 'CCompressedFullQuaternion': each(16, (t, f) => (f * count + t) * 16); break
  }
  return Buffer.concat(out)
}


const truth = (n: Kv3Node | undefined): boolean => {
  if (!n) return false
  if (n.kind === 'other') return n.type === 13 || (n.type === 2 && n.value === 1)
  if (n.kind === 'number') return n.type === 16 || n.type === 18 || n.type === 27
  return false
}

interface RawSegment {
  decoder: DecoderName
  format: number
  count: number
  ids: number[]
  data: Buffer
  localChannel: number
  localMasks: number
  uniqueFrameIndex: number
  node: Obj
}

function readSegments(animKv: Kv3Block): { decoderNames: string[]; segments: Obj[] } {
  const decoderNodes = list(get(animKv.root, 'm_decoderArray'))
  const decoderNames = decoderNodes.map((d) => text(get(d, 'm_szName')))
  return {
    decoderNames,
    segments: list(get(animKv.root, 'm_segmentArray')).filter((s): s is Obj => s.kind === 'object')
  }
}

function segmentAt(kv: Kv3Block, decoderNames: string[], node: Obj): RawSegment | null {
  const container = get(node, 'm_container')
  if (container?.kind !== 'blob' || container.data.length < 8) return null
  const data = container.data
  const decoderName = decoderNames[data.readUInt16LE(0)]
  const decoder = decoderName ? DECODER_NAMES[decoderName] : undefined
  if (!decoder) return null
  const format = data.readUInt16LE(2)
  const count = data.readUInt16LE(4)
  if (8 + count * 2 > data.length) return null
  const ids: number[] = []
  for (let i = 0; i < count; i++) ids.push(data.readUInt16LE(8 + i * 2))
  return {
    decoder,
    format,
    count,
    ids,
    data: data.subarray(8 + count * 2),
    localChannel: num(kv, get(node, 'm_nLocalChannel')),
    localMasks: num(kv, get(node, 'm_nLocalElementMasks')) >>> 0,
    uniqueFrameIndex: num(kv, get(node, 'm_nUniqueFrameIndex')),
    node
  }
}

interface ClipBlock {
  first: number
  last: number
  segments: number[]
  node: Obj
}

interface ClipInfo {
  node: Obj
  name: string
  key: string
  frames: number
  fps: number
  /** Clip's own activities plus those of every ASEQ sequence that fetches it. */
  activities: string[]
  seqNames: string[]
  looping: boolean
  blocks: ClipBlock[]
}

function activityNames(node: Kv3Node | undefined): string[] {
  return list(get(node, 'm_activityArray'))
    .map((a) => {
      if (a.kind === 'string') return a.value
      if (a.kind === 'object') return text(get(a, 'm_name'))
      return ''
    })
    .filter(Boolean)
}

function normalizeClipName(name: string): string {
  return name.toLowerCase().replace(/^@+/, '')
}

interface AnimationSet {
  kv: Kv3Block
  decoderNames: string[]
  segments: Obj[]
  clips: ClipInfo[]
  clipsByKey: Map<string, ClipInfo[]>
  seqClips: Map<string, string[]>
}

function inferredActivities(name: string): string[] {
  const key = name.toLowerCase()
  if (/bind_pose|bindpose/.test(key)) return []
  const out: string[] = []
  if (/loadout/.test(key)) out.push('ACT_DOTA_LOADOUT')
  if (/spawn/.test(key)) out.push('ACT_DOTA_SPAWN')
  if (/(^|[_@])idle/.test(key)) out.push('ACT_DOTA_IDLE')
  if (/run|walk/.test(key)) out.push('ACT_DOTA_RUN')
  if (/attack/.test(key)) out.push('ACT_DOTA_ATTACK')
  if (/death|_die|^die/.test(key)) out.push('ACT_DOTA_DIE')
  return out
}

function readAnimationSet(model: Buffer, inferActivity = false): AnimationSet | null {
  if (!resourceBlocks(model).some((b) => b.name === 'ANIM')) return null
  const kv = readKv3(resourceBlock(model, 'ANIM').data)
  const { decoderNames, segments } = readSegments(kv)
  const seqActs = new Map<string, Set<string>>()
  const seqNames = new Map<string, Set<string>>()
  const seqLoop = new Map<string, boolean>()
  const seqClips = new Map<string, string[]>()

  if (resourceBlocks(model).some((b) => b.name === 'ASEQ')) {
    try {
      const seqKv = readKv3(resourceBlock(model, 'ASEQ').data)
      const names = list(get(seqKv.root, 'm_localSequenceNameArray')).map(text)
      for (const desc of list(get(seqKv.root, 'm_localS1SeqDescArray'))) {
        if (desc.kind !== 'object') continue
        const seqName = text(get(desc, 'm_sName'))
        const acts = activityNames(desc)
        const loop = truth(get(get(desc, 'm_flags'), 'm_bLooping'))
        const refs = list(get(get(desc, 'm_fetch'), 'm_localReferenceArray')).map((n) => num(seqKv, n))
        const keys: string[] = []
        for (const ref of refs) {
          const clipName = names[ref]
          if (!clipName) continue
          const key = normalizeClipName(clipName)
          if (key && !keys.includes(key)) keys.push(key)
        }
        if (!keys.length) continue
        if (seqName) {
          const seqKey = seqName.toLowerCase()
          const existing = seqClips.get(seqKey) || []
          for (const key of keys) if (!existing.includes(key)) existing.push(key)
          seqClips.set(seqKey, existing)
        }
        for (const key of keys) {
          if (acts.length) {
            const set = seqActs.get(key) || new Set<string>()
            for (const act of acts) set.add(act)
            seqActs.set(key, set)
          }
          if (seqName) {
            const set = seqNames.get(key) || new Set<string>()
            set.add(seqName)
            seqNames.set(key, set)
          }
          if (loop) seqLoop.set(key, true)
        }
      }
    } catch { /* sequences unreadable: clip names and own activities still work */ }
  }

  const clips: ClipInfo[] = []
  for (const node of list(get(kv.root, 'm_animArray'))) {
    if (node.kind !== 'object') continue
    const name = text(get(node, 'm_name'))
    const pdata = get(node, 'm_pData')
    if (!name || pdata?.kind !== 'object') continue
    const key = normalizeClipName(name)
    const blocks: ClipBlock[] = []
    for (const block of list(get(pdata, 'm_frameblockArray'))) {
      if (block.kind !== 'object') continue
      blocks.push({
        first: num(kv, get(block, 'm_nStartFrame')),
        last: num(kv, get(block, 'm_nEndFrame')),
        segments: list(get(block, 'm_segmentIndexArray')).map((x) => num(kv, x)),
        node: block
      })
    }
    const own = activityNames(node)
    let acts = [...new Set([...own, ...(seqActs.get(key) || [])])]
    // A few item clips carry no ACT_* list at all (custom loadout/idle clips, costume pieces);
    // infer the plain activity from their name only for donors, never for the hero clips.
    if (inferActivity && !acts.some((a) => a.startsWith('ACT_'))) {
      acts = [...new Set([...acts, ...inferredActivities(`${name} ${[...(seqNames.get(key) || [])].join(' ')}`)])]
    }
    const fps = num(kv, get(node, 'fps')) || 30
    clips.push({
      node,
      name,
      key,
      frames: num(kv, get(pdata, 'm_nFrames')),
      fps,
      activities: acts,
      seqNames: [...(seqNames.get(key) || [])],
      looping: truth(get(get(node, 'm_flags'), 'm_bLooping')) || Boolean(seqLoop.get(key)),
      blocks
    })
  }
  const clipsByKey = new Map<string, ClipInfo[]>()
  for (const clip of clips) {
    const arr = clipsByKey.get(clip.key) || []
    arr.push(clip)
    clipsByKey.set(clip.key, arr)
  }
  return { kv, decoderNames, segments, clips, clipsByKey, seqClips }
}

/** Whether `dst` is the same activity set as `src`, ignoring order. */
function sameActivities(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((x) => set.has(x))
}

function badClipName(name: string): number {
  return /(copy|portrait|rare|alt\d*|statue|versus|injured|aggressive|debut|quest|scifi|mgc|arcana|taunt|empty|hidden|test)/i.test(name) ? 1 : 0
}

/**
 * Host clips a donor clip corresponds to: same clip name, the same sequence name, a copy variant,
 * or (the common case for own item loops) the same ACT_* activity even when the loop is shorter or
 * longer than the hero's clip. Returns up to a handful of equally plain candidates.
 */
function hostClipsForDonor(donorClip: ClipInfo, host: AnimationSet): ClipInfo[] {
  const chosen = new Map<string, ClipInfo>()
  const add = (clip: ClipInfo) => chosen.set(`${clip.name}\0${clip.frames}`, clip)
  for (const clip of host.clipsByKey.get(donorClip.key) || []) add(clip)
  for (const seqName of donorClip.seqNames) {
    for (const key of host.seqClips.get(seqName.toLowerCase()) || []) {
      for (const clip of host.clipsByKey.get(key) || []) add(clip)
    }
  }
  // Copy variants (`..._copy_for_rarity`) of an exact/sequence match play the same motion.
  for (const base of [...chosen.values()]) {
    for (const clip of host.clips) {
      if (!clip.key.startsWith(`${base.key}_`)) continue
      if (!sameActivities(clip.activities, base.activities)) continue
      add(clip)
    }
  }
  if (chosen.size > 0) return [...chosen.values()]

  const donorActs = new Set(donorClip.activities.filter((a) => a.startsWith('ACT_')))
  if (donorActs.size === 0) return []
  const donorMods = new Set(donorClip.activities.filter((a) => !a.startsWith('ACT_')))
  const scored = host.clips
    .filter((c) => c.activities.some((a) => donorActs.has(a)))
    .map((c) => {
      const acts = c.activities.filter((a) => a.startsWith('ACT_'))
      const mods = c.activities.filter((a) => !a.startsWith('ACT_'))
      const extraAct = acts.filter((a) => !donorActs.has(a)).length
      const extraMod = mods.filter((a) => !donorMods.has(a)).length
      const missingMod = [...donorMods].filter((m) => !mods.includes(m)).length
      const score = [extraAct, extraMod, missingMod, badClipName(c.name), Math.abs(c.frames - donorClip.frames)]
      return { c, score }
    })
  if (!scored.length) return []
  scored.sort((a, b) => {
    for (let i = 0; i < a.score.length; i++) if (a.score[i] !== b.score[i]) return a.score[i] - b.score[i]
    return a.c.name.length - b.c.name.length
  })
  const best = scored[0].score
  const tied = scored.filter((s) => s.score.every((v, i) => v === best[i])).slice(0, 8)
  return tied.map((s) => s.c)
}

function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1
  const power = (bits >> 10) & 31
  const rest = (bits & 1023) / 1024
  if (power === 0) return Math.fround(sign * rest * 2 ** -14)
  if (power === 31) return rest === 0 ? sign * Infinity : NaN
  return Math.fround(sign * (1 + rest) * 2 ** (power - 15))
}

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

/** Packs a unit quaternion into the six bytes of CCompressedAnimQuaternion. */
function packQuat(q: number[]): Buffer {
  let len = Math.hypot(q[0], q[1], q[2], q[3])
  if (!Number.isFinite(len) || len < 1e-8) return Buffer.from([0, 0, 0x80, 0x3f, 0, 0])
  const n = q.map((v) => v / len)
  let omit = 0
  for (let i = 1; i < 4; i++) if (Math.abs(n[i]) > Math.abs(n[omit])) omit = i
  const cases: Record<number, { parts: number[]; t0: number; t1: number }> = {
    0: { parts: [n[1], n[2], n[3]], t0: 0, t1: 1 }, // omitted x -> decoder [w, x, y, z]
    1: { parts: [n[2], n[3], n[0]], t0: 1, t1: 0 }, // omitted y -> decoder [z, w, x, y]
    2: { parts: [n[3], n[0], n[1]], t0: 1, t1: 1 }, // omitted z -> decoder [y, z, w, x]
    3: { parts: [n[0], n[1], n[2]], t0: 0, t1: 0 } // omitted w -> decoder [x, y, z, w]
  }
  const c = cases[omit]
  const quant = (v: number): number => {
    const raw = Math.round((v * 16383) / Math.SQRT1_2) + 16384
    return raw < 0 ? 0 : raw > 32767 ? 32767 : raw
  }
  const sign = n[omit] < 0 ? 1 : 0
  const out = Buffer.alloc(6)
  out.writeUInt16LE(quant(c.parts[0]) | (c.t0 << 15), 0)
  out.writeUInt16LE(quant(c.parts[1]) | (c.t1 << 15), 2)
  out.writeUInt16LE(quant(c.parts[2]) | (sign << 15), 4)
  return out
}

function halfFromFloat(value: number): number {
  const f = Math.fround(value)
  if (Number.isNaN(f)) return 0x7e00
  if (!Number.isFinite(f)) return f < 0 ? 0xfc00 : 0x7c00
  const bits = new Uint32Array(new Float32Array([f]).buffer)[0]
  const sign = (bits >>> 16) & 0x8000
  const exp = (bits >>> 23) & 0xff
  const mant = bits & 0x7fffff
  let e = exp - 127 + 15
  if (e >= 31) return sign | 0x7c00
  if (e > 0) {
    let m = mant + 0x1000
    if (m >= 0x800000) { m = 0; e++ }
    if (e >= 31) return sign | 0x7c00
    return sign | ((e & 0x1f) << 10) | ((m >>> 13) & 0x3ff)
  }
  if (e > -10) {
    const full = (mant | 0x800000) >>> 0
    const shift = 14 - e
    const m = (full + (1 << (shift - 1))) >>> shift
    return sign | m
  }
  return sign
}

/** Decodes one element at one frame from any compressed bone-value decoder. */
function decodeElement(decoder: DecoderName, data: Buffer, thing: number, count: number, frame: number): number[] | null {
  const f = Math.fround
  const float = (at: number) => (at + 4 <= data.length ? data.readFloatLE(at) : NaN)
  const vector = (at: number) => (at + 12 <= data.length ? [f(data.readFloatLE(at)), f(data.readFloatLE(at + 4)), f(data.readFloatLE(at + 8))] : null)
  const halves = (at: number) => (at + 6 <= data.length ? [half(data.readUInt16LE(at)), half(data.readUInt16LE(at + 2)), half(data.readUInt16LE(at + 4))] : null)
  const place = frame * count + thing
  switch (decoder) {
    case 'CCompressedStaticFloat': { const v = float(thing * 4); return Number.isFinite(v) ? [v] : null }
    case 'CCompressedFullFloat': { const v = float(place * 4); return Number.isFinite(v) ? [v] : null }
    case 'CCompressedStaticVector3': return halves(thing * 6)
    case 'CCompressedStaticFullVector3': return vector(thing * 12)
    case 'CCompressedAnimVector3': return halves(place * 6)
    case 'CCompressedDeltaVector3': {
      const base = vector(thing * 12)
      const step = halves(count * 12 + place * 6)
      return base && step ? [f(base[0] + step[0]), f(base[1] + step[1]), f(base[2] + step[2])] : null
    }
    case 'CCompressedFullVector3': return vector(place * 12)
    case 'CCompressedStaticQuaternion': return thing * 6 + 6 <= data.length ? packedTurn(data, thing * 6) : null
    case 'CCompressedAnimQuaternion': return place * 6 + 6 <= data.length ? packedTurn(data, place * 6) : null
    case 'CCompressedFullQuaternion': {
      const at = place * 16
      return at + 16 <= data.length ? [f(data.readFloatLE(at)), f(data.readFloatLE(at + 4)), f(data.readFloatLE(at + 8)), f(data.readFloatLE(at + 12))] : null
    }
  }
}

function frameBytesDiffer(decoder: DecoderName, data: Buffer, thing: number, count: number, frames: number): boolean {
  if (frames < 2) return false
  const dynamic =
    decoder === 'CCompressedFullFloat' ||
    decoder === 'CCompressedAnimVector3' ||
    decoder === 'CCompressedDeltaVector3' ||
    decoder === 'CCompressedFullVector3' ||
    decoder === 'CCompressedAnimQuaternion' ||
    decoder === 'CCompressedFullQuaternion'
  if (!dynamic) return false
  const size =
    decoder === 'CCompressedFullFloat' ? 4 :
    decoder === 'CCompressedAnimVector3' || decoder === 'CCompressedAnimQuaternion' || decoder === 'CCompressedDeltaVector3' ? 6 :
    decoder === 'CCompressedFullVector3' ? 12 : 16
  const offset = (frame: number): number => {
    if (decoder === 'CCompressedDeltaVector3') return count * 12 + (frame * count + thing) * 6
    return (frame * count + thing) * size
  }
  const samples = [0, Math.floor((frames - 1) / 4), Math.floor((frames - 1) / 2), Math.floor((frames * 3) / 4), frames - 1]
  const first = data.subarray(offset(samples[0]), offset(samples[0]) + size)
  for (const frame of samples.slice(1)) {
    const at = offset(frame)
    if (at + size > data.length || !data.subarray(at, at + size).equals(first)) return true
  }
  return false
}

/** Whether a wearable actually moves a bone the host lacks, in a clip the host can play. */
function donorTracksAnimate(
  donorSet: AnimationSet,
  hostSet: AnimationSet,
  donorTargets: Map<number, { kind: BoneKind; bone: string }>,
  uniqueBones: Set<string>
): boolean {
  for (const donorClip of donorSet.clips) {
    if (hostClipsForDonor(donorClip, hostSet).length === 0) continue
    for (const block of donorClip.blocks) {
      const frames = block.last - block.first + 1
      if (frames < 2) continue
      for (const segIndex of block.segments) {
        const node = donorSet.segments[segIndex]
        if (!node) continue
        const raw = segmentAt(donorSet.kv, donorSet.decoderNames, node)
        if (!raw) continue
        if (raw.data.length !== expectedDataLength(raw.decoder, raw.count, frames)) continue
        for (let thing = 0; thing < raw.count; thing++) {
          const target = donorTargets.get(raw.ids[thing])
          if (!target || !uniqueBones.has(target.bone.toLowerCase())) continue
          if (frameBytesDiffer(raw.decoder, raw.data, thing, raw.count, frames)) return true
        }
      }
    }
  }
  return false
}

interface ElementLocator {
  decoder: DecoderName
  data: Buffer
  count: number
  thing: number
}

interface ClipTracker {
  kind: BoneKind
  bone: string
  hostElementId: number
  hostMask: number
  blocks: Array<{ first: number; last: number; locator: ElementLocator }>
}

function collectClipTrackers(
  donorSet: AnimationSet,
  donorClip: ClipInfo,
  donorTargets: Map<number, { kind: BoneKind; bone: string }>,
  addedByBone: Map<string, AddedBone>
): Record<BoneKind, ClipTracker[]> {
  const maps: Record<BoneKind, Map<string, ClipTracker>> = { position: new Map(), rotation: new Map(), scale: new Map() }
  for (const block of donorClip.blocks) {
    const frames = block.last - block.first + 1
    if (frames <= 0) continue
    for (const segIndex of block.segments) {
      const node = donorSet.segments[segIndex]
      if (!node) continue
      const raw = segmentAt(donorSet.kv, donorSet.decoderNames, node)
      if (!raw) continue
      if (raw.data.length !== expectedDataLength(raw.decoder, raw.count, frames)) continue
      for (let thing = 0; thing < raw.count; thing++) {
        const target = donorTargets.get(raw.ids[thing])
        if (!target) continue
        const bone = target.bone.toLowerCase()
        const added = addedByBone.get(bone)
        if (!added) continue
        const hostEntry = added.elements[target.kind]
        if (!hostEntry) continue
        const map = maps[target.kind]
        let tracker = map.get(bone)
        if (!tracker) {
          tracker = { kind: target.kind, bone, hostElementId: hostEntry.id, hostMask: hostEntry.mask, blocks: [] }
          map.set(bone, tracker)
        }
        const existing = tracker.blocks.find((b) => b.first === block.first && b.last === block.last)
        const entry = { first: block.first, last: block.last, locator: { decoder: raw.decoder, data: raw.data, count: raw.count, thing } }
        if (existing) existing.locator = entry.locator
        else tracker.blocks.push(entry)
      }
    }
  }
  return {
    position: [...maps.position.values()],
    rotation: [...maps.rotation.values()],
    scale: [...maps.scale.values()]
  }
}

function sampleLocator(tracker: ClipTracker, frame: number): number[] | null {
  const block = tracker.blocks.find((b) => frame >= b.first && frame <= b.last) || tracker.blocks[tracker.blocks.length - 1]
  if (!block) return null
  const localFrame = Math.max(0, Math.min(Math.max(0, block.last - block.first), frame - block.first))
  return decodeElement(block.locator.decoder, block.locator.data, block.locator.thing, block.locator.count, localFrame)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function mixValue(a: number[], b: number[], t: number, quaternion: boolean): number[] {
  if (t <= 0) return a
  if (t >= 1) return b
  if (quaternion) {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
    const sign = dot < 0 ? -1 : 1
    const mixed = a.map((v, i) => v * (1 - t) + b[i] * sign * t)
    const len = Math.hypot(mixed[0], mixed[1], mixed[2], mixed[3]) || 1
    return mixed.map((v) => v / len)
  }
  return a.map((v, i) => lerp(v, b[i], t))
}

const LOOPING_ACTIVITIES = new Set([
  'ACT_DOTA_IDLE', 'ACT_DOTA_IDLE_RARE', 'ACT_DOTA_RUN', 'ACT_DOTA_LOADOUT',
  'ACT_DOTA_LOADOUT_RARE', 'ACT_DOTA_FLAIL', 'ACT_DOTA_DISABLED', 'ACT_DOTA_CAPTURE'
])

interface HostBlockContext {
  hostBlock: ClipBlock
  frames: number
}

/**
 * Resamples one donor clip's unique-bone tracks into fresh full-precision segments on every host
 * frame block of `hostClip`. Handles equal-length clips frame-for-frame and loops shorter item
 * clips at their own speed when the hero's clip is longer.
 */
function overlayClipResampled(
  hostSet: AnimationSet,
  hostClip: ClipInfo,
  donorSet: AnimationSet,
  donorClip: ClipInfo,
  donorTargets: Map<number, { kind: BoneKind; bone: string }>,
  addedByBone: Map<string, AddedBone>,
  hostDecoderNames: string[],
  nextUnique: { value: number }
): boolean {
  const trackers = collectClipTrackers(donorSet, donorClip, donorTargets, addedByBone)
  const kindOrder: BoneKind[] = ['position', 'rotation', 'scale']
  const targetDecoder: Record<BoneKind, DecoderName> = {
    position: 'CCompressedAnimVector3',
    rotation: 'CCompressedAnimQuaternion',
    scale: 'CCompressedFullFloat'
  }
  const targetFormat: Record<BoneKind, number> = { position: 3, rotation: 4, scale: 1 }
  const unitSize: Record<BoneKind, number> = { position: 6, rotation: 6, scale: 4 }
  const hostDecoderIndex: Record<BoneKind, number> = { position: -1, rotation: -1, scale: -1 }
  for (const kind of kindOrder) {
    hostDecoderIndex[kind] = hostDecoderNames.findIndex((n) => n === targetDecoder[kind])
  }
  const hostFps = hostClip.fps || 30
  const donorFps = donorClip.fps || 30
  const donorLast = Math.max(0, donorClip.frames - 1)
  const sameLength = donorClip.frames === hostClip.frames
  const looping = donorClip.activities.some((a) => LOOPING_ACTIVITIES.has(a)) || donorClip.looping
  let changed = false

  for (const kind of kindOrder) {
    const all = trackers[kind]
    if (all.length === 0 || hostDecoderIndex[kind] < 0) continue
    const size = unitSize[kind]
    const decoderIndex = hostDecoderIndex[kind]
    const localChannel = kind === 'position' ? 0 : kind === 'rotation' ? 1 : 2
    for (const hostBlock of hostClip.blocks) {
      const frames = hostBlock.last - hostBlock.first + 1
      if (frames <= 0) continue
      // A segment's byte length is stored in a uint16; split wide, long clips into several
      // independent segments of the same channel instead of overflowing the header.
      const maxElements = Math.max(1, Math.floor((65535 - 8) / (frames * size + 2)))
      for (let start = 0; start < all.length; start += maxElements) {
        const list = all.slice(start, start + maxElements)
        const data = Buffer.alloc(frames * list.length * size)
        for (let localFrame = 0; localFrame < frames; localFrame++) {
          const globalFrame = Math.min(Math.max(hostBlock.first + localFrame, 0), Math.max(0, hostClip.frames - 1))
          let at: number
          if (sameLength) at = Math.min(globalFrame, donorLast)
          else {
            at = (globalFrame / hostFps) * donorFps
            // Item clips authored at their own rate (a short idle loop) loop while the longer
            // hero clip plays; attacks and death clips play once and hold their end.
            if (looping && donorClip.frames < hostClip.frames && donorLast > 0) {
              at = ((at % donorLast) + donorLast) % donorLast
            }
            at = Math.max(0, Math.min(at, donorLast))
          }
          const base = Math.floor(at)
          const part = at - base
          const next = Math.min(base + 1, donorLast)
          for (let thing = 0; thing < list.length; thing++) {
            const tracker = list[thing]
            const a = sampleLocator(tracker, base)
            const b = part > 0.0001 ? sampleLocator(tracker, next) : a
            if (!a || !b) continue
            const v = mixValue(a, b, part, kind === 'rotation')
            const offset = (localFrame * list.length + thing) * size
            if (kind === 'scale') {
              data.writeFloatLE(v[0] ?? 1, offset)
            } else if (kind === 'position') {
              data.writeUInt16LE(halfFromFloat(v[0]), offset)
              data.writeUInt16LE(halfFromFloat(v[1]), offset + 2)
              data.writeUInt16LE(halfFromFloat(v[2]), offset + 4)
            } else {
              packQuat(v).copy(data, offset)
            }
          }
        }
        const container = Buffer.alloc(8 + list.length * 2 + data.length)
        container.writeUInt16LE(decoderIndex, 0)
        container.writeUInt16LE(targetFormat[kind], 2)
        container.writeUInt16LE(list.length, 4)
        container.writeUInt16LE(container.length, 6)
        let mask = 0
        for (let i = 0; i < list.length; i++) {
          container.writeUInt16LE(list[i].hostElementId, 8 + i * 2)
          mask = (mask | (list[i].hostMask >>> 0)) >>> 0
        }
        data.copy(container, 8 + list.length * 2)

        const template = donorSet.segments[donorClip.blocks[0]?.segments[0] ?? 0]
        const newSegment: Obj = template
          ? detached(donorSet.kv, template) as Obj
          : { kind: 'object', members: new Map<string, Kv3Node>() }
        const uniqueIndex = ++nextUnique.value
        const setMember = (key: string, value: number) => {
          const old = newSegment.members.get(key)
          newSegment.members.set(key, numberLike(old?.kind === 'number' ? old : undefined, value))
        }
        setMember('m_nUniqueFrameIndex', uniqueIndex)
        setMember('m_nLocalElementMasks', mask)
        setMember('m_nLocalChannel', localChannel)
        const oldContainer = newSegment.members.get('m_container')
        newSegment.members.set('m_container', {
          kind: 'blob',
          data: container,
          ...(oldContainer?.flag !== undefined ? { flag: oldContainer.flag } : {})
        })
        const hostSegments = get(hostSet.kv.root, 'm_segmentArray') as Arr
        hostSegments.items.push(newSegment)
        const newIndex = hostSegments.items.length - 1
        const indexArray = get(hostBlock.node, 'm_segmentIndexArray') as Arr
        const like = indexArray.items[indexArray.items.length - 1]
        indexArray.items.push(numberLike(like?.kind === 'number' ? like : undefined, newIndex))
        changed = true
      }
    }
  }
  return changed
}

/**
 * Whether `donor` moves a bone `host` lacks in a clip `host` can play; used by the planner to add
 * only wearables with real extra-bone motion to the hero body.
 */
export function hasAnimatedWearableTracks(host: Buffer, donor: Buffer): boolean {
  try {
    if (!resourceBlocks(host).some((b) => b.name === 'AGRP')) return false
    if (!resourceBlocks(donor).some((b) => b.name === 'AGRP')) return false
    const hostAgr = readKv3(resourceBlock(host, 'AGRP').data)
    const donorAgr = readKv3(resourceBlock(donor, 'AGRP').data)
    const hostKey = get(hostAgr.root, 'm_decodeKey')
    const donorKey = get(donorAgr.root, 'm_decodeKey')
    const hostNames = new Set(
      list(get(hostKey, 'm_boneArray')).map((b) => text(get(b, 'm_name')).toLowerCase()).filter(Boolean)
    )
    const donorNames = list(get(donorKey, 'm_boneArray')).map((b) => text(get(b, 'm_name')).toLowerCase()).filter(Boolean)
    const uniqueBones = new Set(donorNames.filter((n) => n && !hostNames.has(n)))
    if (uniqueBones.size === 0) return false
    const hostSet = readAnimationSet(host)
    const donorSet = readAnimationSet(donor, true)
    if (!hostSet || !donorSet || hostSet.clips.length === 0 || donorSet.clips.length === 0) return false
    return donorTracksAnimate(donorSet, hostSet, boneChannels(donorAgr).entries, uniqueBones)
  } catch {
    return false
  }
}


/**
 * Appends donor AGRP bones missing from the host decode key and adds their channel elements.
 * Existing element ids, masks and ANIM segments are left untouched: old animations still decode
 * exactly as before, while the new bones rest in their baked idle pose and follow their parents.
 */
function appendAgrpBones(hostAgrKv: Kv3Block, donorAgrKv: Kv3Block, hostBoneNames: ReadonlySet<string>): boolean {
  const hostKey = get(hostAgrKv.root, 'm_decodeKey')
  const donorKey = get(donorAgrKv.root, 'm_decodeKey')
  const hostBones = get(hostKey, 'm_boneArray')
  const donorBones = get(donorKey, 'm_boneArray')
  if (hostBones?.kind !== 'array' || donorBones?.kind !== 'array') return false
  const hostNameToIndex = new Map<string, number>()
  hostBones.items.forEach((bone, i) => {
    const name = text(get(bone, 'm_name')).toLowerCase()
    if (name) hostNameToIndex.set(name, i)
  })
  const unique: Array<{ donorIndex: number; name: string; nameLower: string }> = []
  donorBones.items.forEach((bone, i) => {
    const name = text(get(bone, 'm_name'))
    const nameLower = name.toLowerCase()
    if (!name || hostBoneNames.has(nameLower) || hostNameToIndex.has(nameLower)) return
    if (unique.some((u) => u.nameLower === nameLower)) return
    unique.push({ donorIndex: i, name, nameLower })
  })
  if (unique.length === 0) return false
  const firstHostIndex = hostBones.items.length
  unique.forEach((bone, i) => hostNameToIndex.set(bone.nameLower, firstHostIndex + i))

  const templateNode = hostBones.items[0]?.kind === 'object' ? hostBones.items[0] as Obj : null
  const hostScaleLike = templateNode ? get(templateNode, 'm_scale') : undefined
  for (const bone of unique) {
    const donorNode = donorBones.items[bone.donorIndex]
    if (donorNode?.kind !== 'object') continue
    const copied = detached(donorAgrKv, donorNode) as Obj
    const parentNode = copied.members.get('m_parent')
    const donorParent = parentNode?.kind === 'number' ? Math.trunc(numValue(donorAgrKv, parentNode)) : -1
    const parentName = donorParent >= 0 ? text(get(donorBones.items[donorParent], 'm_name')).toLowerCase() : ''
    const mappedParent = parentName ? hostNameToIndex.get(parentName) ?? -1 : -1
    copied.members.set('m_parent', numberLike(parentNode?.kind === 'number' ? parentNode : undefined, mappedParent))
    if (!copied.members.has('m_scale')) {
      copied.members.set('m_scale', numberLike(hostScaleLike?.kind === 'number' ? hostScaleLike as Num : undefined, 1))
    }
    hostBones.items.push(copied)
  }

  const channels = list(get(hostKey, 'm_dataChannelArray'))
  const channelByKind = new Map<BoneKind, Obj>()
  for (const channel of channels) {
    if (channel.kind !== 'object' || text(get(channel, 'm_szChannelClass')) !== 'BoneChannel') continue
    const variable = text(get(channel, 'm_szVariableName'))
    if (variable === 'Position') channelByKind.set('position', channel)
    else if (variable === 'Angle') channelByKind.set('rotation', channel)
    else if (variable === 'Scale') channelByKind.set('scale', channel)
  }
  const kindOrder: BoneKind[] = ['position', 'rotation', 'scale']
  if (kindOrder.some((kind) => !channelByKind.has(kind))) return true
  let nextElement = num(hostAgrKv, get(hostKey, 'm_nChannelElements'))
  for (const kind of kindOrder) {
    const channel = channelByKind.get(kind)!
    const names = get(channel, 'm_szElementNameArray')
    const indices = get(channel, 'm_nElementIndexArray')
    const masks = get(channel, 'm_nElementMaskArray')
    if (names?.kind !== 'array' || indices?.kind !== 'array' || masks?.kind !== 'array') continue
    const likeIndex = indices.items[indices.items.length - 1]
    const likeMask = masks.items[masks.items.length - 1]
    let elementIndex = names.items.length
    for (const bone of unique) {
      names.items.push({ kind: 'string', value: bone.name })
      indices.items.push(numberLike(likeIndex?.kind === 'number' ? likeIndex as Num : undefined, nextElement++))
      const mask = (1 << (elementIndex % 32)) >>> 0
      masks.items.push(numberLike(likeMask?.kind === 'number' ? likeMask as Num : undefined, mask))
      elementIndex++
    }
  }
  const countNode = get(hostKey, 'm_nChannelElements')
  if (countNode?.kind === 'number') {
    if (!setNumber(hostAgrKv, countNode, nextElement)) {
      (hostKey as Obj).members.set('m_nChannelElements', numberLike(countNode, nextElement))
    }
  }
  return true
}

/**
 * Adds the extra skeleton bones of animated wearables to the hero body's DATA and AGRP skeletons,
 * leaving its ANIM data untouched. The game animates the body with the stock animation clips
 * (which the engine reads reliably); extra bones rest in the item's baked idle pose and follow
 * their parents, so item meshes stay attached and in shape.
 */
export function withWearableSkeletons(host: Buffer, donors: Buffer[]): Buffer {
  if (donors.length === 0) return host
  let out = host
  try {
    if (!resourceBlocks(out).some((b) => b.name === 'DATA')) return host
    for (const originalDonor of donors) {
      try {
        if (!resourceBlocks(originalDonor).some((b) => b.name === 'DATA')) continue
        const hostBones = modelBoneNames(out)
        // Modern refits (QoP's 2022 frock) are static-baked in their bind/rest pose and their
        // snapshot particles are authored on that same rest mesh. Keep the donor's rest pose for
        // the host's extra bones so particle snapshots line up with the baked skirt; legacy
        // animated wearables still get their idle-frame rest pose.
        const isModernRefit = resourceBlocks(originalDonor).some((b) => b.name === 'MVTX' || b.name === 'MIDX')
        const donor = isModernRefit ? originalDonor : bakeIdlePose(originalDonor, hostBones)
        const donorBones = modelBoneNames(donor)
        if (![...donorBones].some((name) => !hostBones.has(name))) continue
        const hostKv = readKv3(resourceBlock(out, 'DATA').data)
        const donorKv = readKv3(resourceBlock(donor, 'DATA').data)
        if (joinSkeleton(hostKv, donorKv)) {
          out = resourceBlock(out, 'DATA').replace(writeKv3(hostKv))
        }
        if (resourceBlocks(out).some((b) => b.name === 'AGRP') && resourceBlocks(donor).some((b) => b.name === 'AGRP')) {
          const hostAgrKv = readKv3(resourceBlock(out, 'AGRP').data)
          const donorAgrKv = readKv3(resourceBlock(donor, 'AGRP').data)
          if (appendAgrpBones(hostAgrKv, donorAgrKv, hostBones)) {
            out = resourceBlock(out, 'AGRP').replace(writeKv3(hostAgrKv))
          }
        }
      } catch { /* a donor this cannot read leaves the body as it was before that donor */ }
    }
    return out
  } catch {
    return host
  }
}

export function withWearableAnimations(host: Buffer, donors: Buffer[]): Buffer {
  if (donors.length === 0) return host
  try {
    if (!resourceBlocks(host).some((b) => b.name === 'DATA') || !resourceBlocks(host).some((b) => b.name === 'AGRP') || !resourceBlocks(host).some((b) => b.name === 'ANIM')) return host
    const hostBoneSet = modelBoneNames(host)
    let out = host
    for (const originalDonor of donors) {
      try {
        if (!resourceBlocks(originalDonor).some((b) => b.name === 'ANIM') || !resourceBlocks(originalDonor).some((b) => b.name === 'AGRP') || !resourceBlocks(originalDonor).some((b) => b.name === 'DATA')) continue
        // Extra bones of an item rest on its idle pose so every clip the item does not copy still
        // finds them on the body instead of in the authored bind pose.
        const donor = bakeIdlePose(originalDonor, hostBoneSet)
        const dataKv = readKv3(resourceBlock(out, 'DATA').data)
        const agrKv = readKv3(resourceBlock(out, 'AGRP').data)
        const donorDataKv = readKv3(resourceBlock(donor, 'DATA').data)
        const donorAgrKv = readKv3(resourceBlock(donor, 'AGRP').data)
        const hostSet = readAnimationSet(out)
        const donorSet = readAnimationSet(donor, true)
        if (!hostSet || !donorSet || hostSet.clips.length === 0 || donorSet.clips.length === 0) continue

        const hostKey = get(agrKv.root, 'm_decodeKey')
        const donorKey = get(donorAgrKv.root, 'm_decodeKey')
        const hostBones = list(get(hostKey, 'm_boneArray')).filter((b): b is Obj => b.kind === 'object')
        const donorBones = list(get(donorKey, 'm_boneArray')).filter((b): b is Obj => b.kind === 'object')
        const hostNames = new Map<string, number>()
        hostBones.forEach((b, i) => { const n = text(get(b, 'm_name')).toLowerCase(); if (n) hostNames.set(n, i) })
        const donorNames = new Map<string, number>()
        donorBones.forEach((b, i) => { const n = text(get(b, 'm_name')).toLowerCase(); if (n) donorNames.set(n, i) })
        const uniqueBones = new Set(
          donorBones.map((b) => text(get(b, 'm_name')).toLowerCase()).filter((n) => n && !hostNames.has(n))
        )
        if (uniqueBones.size === 0) continue

        const donorBoneChannels = boneChannels(donorAgrKv)
        if (!donorTracksAnimate(donorSet, hostSet, donorBoneChannels.entries, uniqueBones)) continue

        const added = addDonorSkeleton(out, dataKv, agrKv, donor, donorDataKv, donorAgrKv, hostSet.kv)
        if (added.length === 0) continue
        const addedByBone = new Map<string, AddedBone>()
        for (const bone of added) addedByBone.set(bone.name.toLowerCase(), bone)

        // The resampler writes full-precision decoders; every hero model has them, append one from
        // the item if a stripped-down model ever lacks it.
        const hostDecoderNames = [...hostSet.decoderNames]
        for (const needed of ['CCompressedAnimVector3', 'CCompressedAnimQuaternion', 'CCompressedFullFloat']) {
          if (hostDecoderNames.includes(needed)) continue
          const donorDecoder = list(get(donorSet.kv.root, 'm_decoderArray')).find((d) => text(get(d, 'm_szName')) === needed)
          const target = get(hostSet.kv.root, 'm_decoderArray')
          if (!donorDecoder || target?.kind !== 'array') continue
          target.items.push(detached(donorSet.kv, donorDecoder))
          hostDecoderNames.push(needed)
        }

        const maxUniqueNode = get(hostSet.kv.root, 'm_nMaxUniqueFrameIndex')
        const nextUnique = {
          value: Math.max(
            num(hostSet.kv, maxUniqueNode),
            ...hostSet.segments.map((segment) => num(hostSet.kv, get(segment, 'm_nUniqueFrameIndex')))
          )
        }
        for (const donorClip of donorSet.clips) {
          const targets = hostClipsForDonor(donorClip, hostSet)
          for (const hostClip of targets) {
            overlayClipResampled(hostSet, hostClip, donorSet, donorClip, donorBoneChannels.entries, addedByBone, hostDecoderNames, nextUnique)
          }
        }

        const maxNode = get(hostSet.kv.root, 'm_nMaxUniqueFrameIndex')
        if (maxNode?.kind === 'number') {
          if (!setNumber(hostSet.kv, maxNode, nextUnique.value)) {
            (hostSet.kv.root as Obj).members.set('m_nMaxUniqueFrameIndex', numberLike(maxNode, nextUnique.value))
          }
        }
        canonicalizeChannels(agrKv, hostSet.kv)
        out = resourceBlock(out, 'ANIM').replace(writeKv3(hostSet.kv))
        out = resourceBlock(out, 'AGRP').replace(writeKv3(agrKv))
        out = resourceBlock(out, 'DATA').replace(writeKv3(dataKv))
        for (const bone of added) hostBoneSet.add(bone.name.toLowerCase())
      } catch {
        // A donor this cannot read leaves the host as it was before that donor.
      }
    }
    return out
  } catch {
    return host
  }
}
