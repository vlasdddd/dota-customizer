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
const floats = (kv: Kv3Block, n: Kv3Node | undefined, count: number, fallback: number[]): number[] => {
  const values = list(n).map((x) => (x.kind === 'number' ? numberOf(kv, x) : NaN))
  return values.length === count && values.every(Number.isFinite) ? values : fallback
}

/** A number of the same storage kind as `like`. */
function numberLike(like: Num | undefined, value: number): Num {
  if (!like || (!like.cell && !like.raw && like.type !== 26 && like.type !== 27)) {
    const raw = Buffer.alloc(4)
    raw.writeInt32LE(Math.trunc(value), 0)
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
      const donorScale = dScales?.items[donorAt]
      const like = (donorScale?.kind === 'number' ? donorScale : scales.items[0]?.kind === 'number' ? scales.items[0] : undefined) as Num | undefined
      scales.items.push(numberLike(like, bone.scale))
    }
  }
}

function appendAgrp(
  agrKv: Kv3Block,
  donorAgrKv: Kv3Block,
  hostBoneNames: Map<string, number>,
  donorBones: Obj[],
  donorNames: Map<string, number>,
  added: Array<{ name: string; parentName: string | null; donorIndex: number }>,
  hostChannels: HostChannels
): AddedBone[] {
  const key = get(agrKv.root, 'm_decodeKey')
  const dkey = get(donorAgrKv.root, 'm_decodeKey')
  const bones = get(key, 'm_boneArray') as Arr
  const dbones = get(dkey, 'm_boneArray') as Arr
  const channelElements = num(agrKv, get(key, 'm_nChannelElements'))
  let nextElement = channelElements
  const result: AddedBone[] = []
  const kindOrder: BoneKind[] = ['position', 'rotation', 'scale']
  const channelSlice: Record<BoneKind, Array<{ bone: string; id: number; mask: number }>> = { position: [], rotation: [], scale: [] }
  const maskCounters: Record<BoneKind, number> = {
    position: list(get(hostChannels.channels.position, 'm_nElementIndexArray')).length,
    rotation: list(get(hostChannels.channels.rotation, 'm_nElementIndexArray')).length,
    scale: list(get(hostChannels.channels.scale, 'm_nElementIndexArray')).length
  }

  for (const bone of added) {
    const donorIndex = donorNames.get(bone.name.toLowerCase()) ?? bone.donorIndex
    const donorNode = dbones.items[donorIndex]
    const hostIdx = bones.items.length
    if (donorNode?.kind === 'object') {
      const copied = detached(donorAgrKv, donorNode) as Obj
      const parentNode = copied.members.get('m_parent')
      let parentIndex = -1
      if (bone.parentName) {
        const at = hostBoneNames.get(bone.parentName.toLowerCase())
        if (at !== undefined) parentIndex = at
      }
      copied.members.set('m_parent', numberLike(parentNode?.kind === 'number' ? parentNode : undefined, parentIndex))
      bones.items.push(copied)
    } else {
      bones.items.push({
        kind: 'object',
        members: new Map<string, Kv3Node>([
          ['m_name', { kind: 'string', value: bone.name }],
          ['m_parent', numberLike(undefined, -1)],
          ['m_pos', { kind: 'array', items: [0, 0, 0].map((v) => numberLike(undefined, v)) }],
          ['m_quat', { kind: 'array', items: [0, 0, 0, 1].map((v) => numberLike(undefined, v)) }],
          ['m_scale', numberLike(undefined, 1)]
        ])
      })
    }
    const elements = {} as AddedBone['elements']
    for (const kind of kindOrder) {
      const bit = maskCounters[kind] & 31
      maskCounters[kind]++
      const id = nextElement++
      const mask = (1 << bit) >>> 0
      channelSlice[kind].push({ bone: bone.name, id, mask })
      elements[kind] = { id, mask }
    }
    result.push({ name: bone.name, agrIndex: hostIdx, dataIndex: 0, elements })
  }

  for (const kind of kindOrder) {
    const channel = hostChannels.channels[kind]
    const names = get(channel, 'm_szElementNameArray') as Arr
    const indices = get(channel, 'm_nElementIndexArray') as Arr
    const masks = get(channel, 'm_nElementMaskArray') as Arr
    const likeName = names.items[0]
    const likeIndex = indices.items[indices.items.length - 1]
    const likeMask = masks.items[masks.items.length - 1]
    for (const entry of channelSlice[kind]) {
      names.items.push({ kind: 'string', value: entry.bone })
      indices.items.push(numberLike(likeIndex?.kind === 'number' ? likeIndex : undefined, entry.id))
      masks.items.push(numberLike(likeMask?.kind === 'number' ? likeMask : undefined, entry.mask))
    }
  }
  const total = nextElement
  const countNode = get(key, 'm_nChannelElements')
  if (countNode?.kind === 'number') {
    if (!setNumber(agrKv, countNode, total)) key instanceof Object && (key as Obj).members.set('m_nChannelElements', numberLike(countNode, total))
  }
  return result
}

/** Which host bones were added and their element IDs; also wires host DATA skeleton rows. */
function addDonorSkeleton(
  host: Buffer,
  dataKv: Kv3Block,
  agrKv: Kv3Block,
  donor: Buffer,
  donorDataKv: Kv3Block,
  donorAgrKv: Kv3Block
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
    const scale = dAt !== undefined ? num(donorDataKv, list(get(dSkeleton, 'm_boneScaleParent'))[dAt]) : 1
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
  const added = appendAgrp(agrKv, donorAgrKv, hostBoneNames, donorBones, donorNames, pending, containerChannels)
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

function packedTurn(b: Buffer, at: number): number[] {
  const raw = (i: number) => b.readUInt16LE(at + i * 2)
  const part = (i: number) => {
    const v = ((raw(i) & 0x7fff) - 16384) * Math.SQRT1_2 / 16383
    return Math.fround(v)
  }
  const top = (i: number) => (raw(i) & 0x8000) !== 0
  const x = part(0), y = part(1), z = part(2)
  const rest = Math.fround(Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)))
  const w = top(2) ? -rest : rest
  if (top(0) && top(1)) return [y, z, w, x]
  if (top(0)) return [z, w, x, y]
  if (top(1)) return [w, x, y, z]
  return [x, y, z, w]
}

function decodeQuat(decoder: DecoderName, data: Buffer, thing: number, count: number, frame: number): number[] | null {
  if (decoder === 'CCompressedAnimQuaternion') {
    const at = (frame * count + thing) * 6
    return at + 6 <= data.length ? packedTurn(data, at) : null
  }
  if (decoder === 'CCompressedStaticQuaternion') {
    const at = thing * 6
    return at + 6 <= data.length ? packedTurn(data, at) : null
  }
  if (decoder === 'CCompressedFullQuaternion') {
    const at = (frame * count + thing) * 16
    if (at + 16 > data.length) return null
    return [data.readFloatLE(at), data.readFloatLE(at + 4), data.readFloatLE(at + 8), data.readFloatLE(at + 12)]
  }
  return null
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

function readSegments(animKv: Kv3Block): { decoderNames: string[]; segments: Obj[]; clips: Obj[] } {
  const decoderNodes = list(get(animKv.root, 'm_decoderArray'))
  const decoderNames = decoderNodes.map((d) => text(get(d, 'm_szName')))
  return {
    decoderNames,
    segments: list(get(animKv.root, 'm_segmentArray')).filter((s): s is Obj => s.kind === 'object'),
    clips: list(get(animKv.root, 'm_animArray')).filter((c): c is Obj => c.kind === 'object')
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

interface ClipInfo {
  node: Obj
  name: string
  key: string
  frames: number
  activities: string[]
  blocks: Array<{ first: number; last: number; segments: number[]; node: Obj }>
}

function clipActivities(clip: Obj): string[] {
  return list(get(clip, 'm_activityArray'))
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

function readClips(kv: Kv3Block): ClipInfo[] {
  const out: ClipInfo[] = []
  for (const node of list(get(kv.root, 'm_animArray'))) {
    if (node.kind !== 'object') continue
    const name = text(get(node, 'm_name'))
    const pdata = get(node, 'm_pData')
    if (!name || pdata?.kind !== 'object') continue
    const blocks: ClipInfo['blocks'] = []
    for (const block of list(get(pdata, 'm_frameblockArray'))) {
      if (block.kind !== 'object') continue
      blocks.push({
        first: num(kv, get(block, 'm_nStartFrame')),
        last: num(kv, get(block, 'm_nEndFrame')),
        segments: list(get(block, 'm_segmentIndexArray')).map((x) => num(kv, x)),
        node: block
      })
    }
    out.push({ node, name, key: normalizeClipName(name), frames: num(kv, get(pdata, 'm_nFrames')), activities: clipActivities(node), blocks })
  }
  return out
}

function findBlock(clip: ClipInfo, frame: number) {
  return clip.blocks.find((b) => frame >= b.first && frame <= b.last)
}

function quatError(a: number[], b: number[]): number {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  return 1 - Math.min(1, dot)
}

function rotationAt(
  kv: Kv3Block,
  clip: ClipInfo,
  segments: Obj[],
  decoderNames: string[],
  elementId: number,
  frame: number
): number[] | null {
  const block = findBlock(clip, frame)
  if (!block) return null
  const localFrame = frame - block.first
  let last: number[] | null = null
  for (const index of block.segments) {
    const seg = segments[index]
    if (!seg) continue
    const raw = segmentAt(kv, decoderNames, seg)
    if (!raw || !raw.decoder.includes('Quaternion')) continue
    const thing = raw.ids.indexOf(elementId)
    if (thing < 0) continue
    const frames = block.last - block.first + 1
    if (raw.data.length !== expectedDataLength(raw.decoder, raw.count, frames)) continue
    const q = decodeQuat(raw.decoder, raw.data, thing, raw.count, localFrame)
    if (q) last = q
  }
  return last
}

interface ComparableShared {
  bone: string
  donorElement: number
  hostElement: number
}

function comparableShared(
  donorBones: Obj[],
  donorNames: Map<string, number>,
  hostBones: Obj[],
  hostNames: Map<string, number>,
  donorAgrKv: Kv3Block,
  hostAgrKv: Kv3Block,
  donorBoneChannels: BoneChannelMap,
  hostBoneChannels: BoneChannelMap
): ComparableShared[] {
  const out: ComparableShared[] = []
  for (const [donorElement, target] of donorBoneChannels.entries) {
    if (target.kind !== 'rotation') continue
    const dIdx = donorNames.get(target.bone.toLowerCase())
    const hIdx = hostNames.get(target.bone.toLowerCase())
    if (dIdx === undefined || hIdx === undefined) continue
    // Local tracks agree only when a shared bone hangs from the same parent bone in both models
    // (the item skeleton's partial roots are in model space instead).
    const dParentNum = Math.trunc(num(donorAgrKv, get(donorBones[dIdx], 'm_parent')))
    const hParentNum = Math.trunc(num(hostAgrKv, get(hostBones[hIdx], 'm_parent')))
    const dParentName = dParentNum >= 0 ? text(get(donorBones[dParentNum], 'm_name')).toLowerCase() : ''
    const hParentName = hParentNum >= 0 ? text(get(hostBones[hParentNum], 'm_name')).toLowerCase() : ''
    if (dParentName !== hParentName) continue
    let hostElement = -1
    for (const [id, t] of hostBoneChannels.entries) {
      if (t.kind === 'rotation' && t.bone.toLowerCase() === target.bone.toLowerCase()) { hostElement = id; break }
    }
    if (hostElement < 0) continue
    out.push({ bone: target.bone.toLowerCase(), donorElement, hostElement })
  }
  return out
}

function trackError(
  donorKv: Kv3Block,
  donorClip: ClipInfo,
  donorSegments: Obj[],
  donorDecoders: string[],
  hostKv: Kv3Block,
  hostClip: ClipInfo,
  hostSegments: Obj[],
  hostDecoders: string[],
  shared: ComparableShared[]
): number | null {
  if (shared.length === 0 || donorClip.frames !== hostClip.frames) return null
  const frames = [0, Math.floor((donorClip.frames - 1) / 3), Math.floor(((donorClip.frames - 1) * 2) / 3), donorClip.frames - 1]
  let sum = 0
  let count = 0
  for (const s of shared) {
    for (const frame of frames) {
      const a = rotationAt(donorKv, donorClip, donorSegments, donorDecoders, s.donorElement, frame)
      const b = rotationAt(hostKv, hostClip, hostSegments, hostDecoders, s.hostElement, frame)
      if (!a || !b) continue
      sum += quatError(a, b)
      count++
    }
  }
  return count >= 2 ? sum / count : null
}

/**
 * Copies a donor's unique-bone channels into host clips that correspond to one of its clips.
 * Returns whether any segment was added.
 */
function overlayClip(
  hostAnimKv: Kv3Block,
  hostSeg: { decoderNames: string[]; segments: Obj[] },
  donorAnimKv: Kv3Block,
  donorSeg: { decoderNames: string[]; segments: Obj[] },
  donorClip: ClipInfo,
  hostClip: ClipInfo,
  donorTargets: Map<number, { kind: BoneKind; bone: string }>,
  addedByBone: Map<string, AddedBone>,
  hostDecoderNames: string[],
  nextUnique: { value: number }
): boolean {
  let changed = false
  for (const hostBlock of hostClip.blocks) {
    const donorBlock = donorClip.blocks.find((b) => b.first === hostBlock.first && b.last === hostBlock.last)
    if (!donorBlock) continue
    const frames = hostBlock.last - hostBlock.first + 1
    if (frames <= 0) continue
    for (const segIndex of donorBlock.segments) {
      const node = donorSeg.segments[segIndex]
      if (!node) continue
      const raw = segmentAt(donorAnimKv, donorSeg.decoderNames, node)
      if (!raw) continue
      if (raw.data.length !== expectedDataLength(raw.decoder, raw.count, frames)) continue
      if (!raw.decoder.includes('Quaternion') && !raw.decoder.includes('Vector') && !raw.decoder.includes('Float')) continue

      const chosen: number[] = []
      const hostIds: number[] = []
      const hostChannelKinds: BoneKind[] = []
      for (let thing = 0; thing < raw.count; thing++) {
        const target = donorTargets.get(raw.ids[thing])
        if (!target) continue
        const added = addedByBone.get(target.bone.toLowerCase())
        if (!added) continue
        // Only carry bones absent from the host: shared bones already have the host's own tracks.
        const hostEntry = added.elements[target.kind]
        if (!hostEntry) continue
        chosen.push(thing)
        hostIds.push(hostEntry.id)
        hostChannelKinds.push(target.kind)
      }
      if (chosen.length === 0) continue
      const kind = hostChannelKinds[0]
      if (!hostChannelKinds.every((k) => k === kind)) continue
      const subset = subsetSegmentData(raw.decoder, raw.data, raw.count, frames, chosen)
      if (!subset) continue

      let hostDecoderIndex = hostDecoderNames.findIndex((n) => n === raw.decoder)
      if (hostDecoderIndex < 0) {
        const donorDecoderNode = list(get(donorAnimKv.root, 'm_decoderArray')).find((d) => text(get(d, 'm_szName')) === raw.decoder)
        const hostDecoderArray = get(hostAnimKv.root, 'm_decoderArray') as Arr | undefined
        if (!hostDecoderArray || !donorDecoderNode) continue
        hostDecoderArray.items.push(detached(donorAnimKv, donorDecoderNode))
        hostDecoderNames.push(raw.decoder)
        hostDecoderIndex = hostDecoderNames.length - 1
      }

      const count = chosen.length
      const container = Buffer.alloc(8 + count * 2 + subset.length)
      container.writeUInt16LE(hostDecoderIndex, 0)
      container.writeUInt16LE(raw.format, 2)
      container.writeUInt16LE(count, 4)
      container.writeUInt16LE(container.length, 6)
      for (let i = 0; i < count; i++) container.writeUInt16LE(hostIds[i], 8 + i * 2)
      subset.copy(container, 8 + count * 2)

      let mask = 0
      for (let i = 0; i < chosen.length; i++) {
        const target = donorTargets.get(raw.ids[chosen[i]])!
        mask = (mask | (addedByBone.get(target.bone.toLowerCase())!.elements[target.kind].mask >>> 0)) >>> 0
      }
      const template = raw.node
      const newSegment = detached(donorAnimKv, template) as Obj
      const uniqueIndex = ++nextUnique.value
      const setMember = (key: string, value: number) => {
        const old = newSegment.members.get(key)
        newSegment.members.set(key, numberLike(old?.kind === 'number' ? old : undefined, value))
      }
      setMember('m_nUniqueFrameIndex', uniqueIndex)
      setMember('m_nLocalElementMasks', mask)
      setMember('m_nLocalChannel', kind === 'position' ? 0 : kind === 'rotation' ? 1 : 2)
      const oldContainer = newSegment.members.get('m_container')
      newSegment.members.set('m_container', {
        kind: 'blob',
        data: container,
        ...(oldContainer?.flag !== undefined ? { flag: oldContainer.flag } : {})
      })
      // The host keeps segment indices in a typed INT32 array; append a number of the same shape.
      const hostSegments = get(hostAnimKv.root, 'm_segmentArray') as Arr
      hostSegments.items.push(newSegment)
      const newIndex = hostSegments.items.length - 1
      const indexArray = get(hostBlock.node, 'm_segmentIndexArray') as Arr
      const like = indexArray.items[indexArray.items.length - 1]
      indexArray.items.push(numberLike(like?.kind === 'number' ? like : undefined, newIndex))
      changed = true
    }
  }
  return changed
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
  donorAnimKv: Kv3Block,
  hostSegData: { decoderNames: string[]; segments: Obj[] },
  donorSegData: { decoderNames: string[]; segments: Obj[] },
  hostClips: ClipInfo[],
  donorClips: ClipInfo[],
  donorTargets: Map<number, { kind: BoneKind; bone: string }>,
  uniqueBones: Set<string>
): boolean {
  for (const donorClip of donorClips) {
    let hosts = hostClips.filter((c) => c.key === donorClip.key)
    if (hosts.length === 0) {
      const acts = new Set(donorClip.activities.filter((a) => a.startsWith('ACT_')))
      if (acts.size === 0) continue
      hosts = hostClips.filter((c) => c.frames === donorClip.frames && c.activities.some((a) => acts.has(a)))
    }
    for (const hostClip of hosts) {
      if (hostClip.frames !== donorClip.frames) continue
      for (const hostBlock of hostClip.blocks) {
        const donorBlock = donorClip.blocks.find((b) => b.first === hostBlock.first && b.last === hostBlock.last)
        if (!donorBlock) continue
        const frames = hostBlock.last - hostBlock.first + 1
        if (frames < 2) continue
        for (const segIndex of donorBlock.segments) {
          const node = donorSegData.segments[segIndex]
          if (!node) continue
          const raw = segmentAt(donorAnimKv, donorSegData.decoderNames, node)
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
  }
  return false
}

/**
 * `host` with the extra bones and matching animation tracks of each wearable model in `donors`.
 * Donors without unique bones or matching clips leave the host as it is.
 */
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
        const hostAnimKv = readKv3(resourceBlock(out, 'ANIM').data)
        const donorAnimKv = readKv3(resourceBlock(donor, 'ANIM').data)
        const hostSegData = readSegments(hostAnimKv)
        const donorSegData = readSegments(donorAnimKv)
        const hostClips = readClips(hostAnimKv)
        const donorClips = readClips(donorAnimKv)
        if (hostClips.length === 0 || donorClips.length === 0) continue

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
        if (!donorTracksAnimate(donorAnimKv, hostSegData, donorSegData, hostClips, donorClips, donorBoneChannels.entries, uniqueBones)) continue

        // Compare shared local tracks before the unique bones join the host maps.
        const hostBoneChannels = boneChannels(agrKv)
        const shared = comparableShared(donorBones, donorNames, hostBones, hostNames, donorAgrKv, agrKv, donorBoneChannels, hostBoneChannels)

        const added = addDonorSkeleton(out, dataKv, agrKv, donor, donorDataKv, donorAgrKv)
        if (added.length === 0) continue
        const addedByBone = new Map<string, AddedBone>()
        for (const bone of added) addedByBone.set(bone.name.toLowerCase(), bone)
        const donorTargets = donorBoneChannels
        const hostDecoderNames = [...hostSegData.decoderNames]
        const maxUniqueNode = get(hostAnimKv.root, 'm_nMaxUniqueFrameIndex')
        const nextUnique = { value: Math.max(num(hostAnimKv, maxUniqueNode), ...hostSegData.segments.map((s) => num(hostAnimKv, get(s, 'm_nUniqueFrameIndex')))) }

        const usedHost = new Set<ClipInfo>()
        for (const donorClip of donorClips) {
          const targets: ClipInfo[] = []
          const exact = hostClips.filter((c) => c.key === donorClip.key)
          if (exact.length > 0) targets.push(...exact)
          else {
            const donorActs = new Set(donorClip.activities.filter((a) => a.startsWith('ACT_')))
            let candidates = hostClips.filter((c) => c.frames === donorClip.frames && c.activities.some((a) => donorActs.has(a)))
            if (candidates.length > 1) {
              let best: { clip: ClipInfo; error: number } | null = null
              for (const c of candidates) {
                const err = trackError(donorAnimKv, donorClip, donorSegData.segments, donorSegData.decoderNames, hostAnimKv, c, hostSegData.segments, hostSegData.decoderNames, shared)
                if (err !== null && (!best || err < best.error - 1e-6)) best = { clip: c, error: err }
              }
              if (best && best.error < 0.02) candidates = [best.clip]
              else {
                const sameActs = candidates.filter((c) => c.activities.length === donorClip.activities.length && c.activities.every((a) => donorClip.activities.includes(a)))
                const pool = sameActs.length > 0 ? sameActs : candidates
                // Prefer the plain idle over aggressive/copy variants when tracks cannot separate them.
                pool.sort((a, b) => {
                  const bad = (c: ClipInfo) => (/copy|aggressive|portrait|rare/i.test(c.name) ? 1 : 0)
                  return bad(a) - bad(b) || a.name.length - b.name.length
                })
                candidates = [pool[0]]
              }
            }
            if (candidates.length === 1) targets.push(candidates[0])
          }
          // A copied clip (`..._copy_for_rarity`) runs the same shared tracks as its source: find it
          // so the extra bones move there too.
          const known = new Set(targets)
          for (const c of hostClips) {
            if (known.has(c) || usedHost.has(c) || c.frames !== donorClip.frames) continue
            for (const target of targets) {
              // Only true copy variants (`run_anim_copy_for_rarity`) share one motion; other clips
              // with the same torso keys (portrait, loadout, wolfhound idle) are their own poses.
              if (!c.key.startsWith(`${target.key}_`)) continue
              const err = trackError(donorAnimKv, donorClip, donorSegData.segments, donorSegData.decoderNames, hostAnimKv, c, hostSegData.segments, hostSegData.decoderNames, shared)
              if (err === null || err > 1e-6) continue
              const sharedHost: ComparableShared[] = shared.map((s) => ({ ...s, donorElement: s.hostElement }))
              const same = trackError(hostAnimKv, target, hostSegData.segments, hostSegData.decoderNames, hostAnimKv, c, hostSegData.segments, hostSegData.decoderNames, sharedHost)
              if (same !== null && same <= 1e-6) { targets.push(c); known.add(c); break }
            }
          }

          for (const hostClip of targets) {
            usedHost.add(hostClip)
            const changed = overlayClip(hostAnimKv, { decoderNames: hostDecoderNames, segments: hostSegData.segments }, donorAnimKv, donorSegData, donorClip, hostClip, donorTargets.entries, addedByBone, hostDecoderNames, nextUnique)
            if (changed) {
              const decoderArray = get(hostAnimKv.root, 'm_decoderArray') as Arr | undefined
              if (decoderArray) hostSegData.decoderNames = decoderArray.items.map((d) => text(get(d, 'm_szName')))
            }
          }
        }

        const maxNode = get(hostAnimKv.root, 'm_nMaxUniqueFrameIndex')
        if (maxNode?.kind === 'number') {
          if (!setNumber(hostAnimKv, maxNode, nextUnique.value)) {
            (hostAnimKv.root as Obj).members.set('m_nMaxUniqueFrameIndex', numberLike(maxNode, nextUnique.value))
          }
        }
        out = resourceBlock(out, 'ANIM').replace(writeKv3(hostAnimKv))
        out = resourceBlock(out, 'AGRP').replace(writeKv3(agrKv))
        out = resourceBlock(out, 'DATA').replace(writeKv3(dataKv))
      } catch {
        // A donor this cannot read leaves the host as it was before that donor.
      }
    }
    return out
  } catch {
    return host
  }
}
