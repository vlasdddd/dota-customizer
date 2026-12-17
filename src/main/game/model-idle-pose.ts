/**
 * An item model's idle pose written into its skeleton rest pose.
 *
 * Items whose model carries its own animation clips (a weapon's jiggle, a costume's tentacles, the
 * two gargoyles on Arc Warden's Wraithbinder shoulders) pose their extra bones with a sequence the
 * game plays only while the real item is equipped as a separate model (`skip_model_combine: 1`).
 * Put under a stock item path, the model is combined with the hero body: shared bones follow the
 * hero, and the model's own clips no longer play, so its extra bones stay in the bind pose. For
 * Wraithbinder the bind pose has the gargoyles' pelvises 41 units in front of their roots, which
 * reads as the harpies floating forward of the shoulders.
 *
 * So the unique bones of such a model get the local transforms of the idle sequence's first frame
 * as their rest pose in both DATA (the model skeleton) and AGRP (the animation skeleton, whose
 * rest pose the game uses for bones that no playing animation keys). Skinning keeps the original
 * inverse bind matrices: the game drives shared bones from the hero, while every extra bone now
 * rests exactly where the item's own idle clip would put it on its first frame. If the game does
 * play the item's clip, the clip still overrides these rest transforms as before.
 *
 * Animation decoding adapted from Dota 2 Mod Manager (GPL-3.0-or-later), src/render3d-animation.ts.
 */
import { numberOf, readKv3, setNumber, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

type Num = Extract<Kv3Node, { kind: 'number' }>
type Arr = Extract<Kv3Node, { kind: 'array' }>
type Obj = Extract<Kv3Node, { kind: 'object' }>

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')
const truth = (n: Kv3Node | undefined): boolean => n?.kind === 'other' && (n.type === 13 || (n.type === 2 && n.value === 1))
const FLOATS = new Set([5, 19])

function number(kv: Kv3Block, n: Kv3Node | undefined): number | undefined {
  if (n?.kind === 'number') return numberOf(kv, n)
  if (n?.kind === 'other' && n.value !== undefined && n.type !== 13 && n.type !== 14 && n.type !== 2) return n.value
  return undefined
}
function whole(kv: Kv3Block, n: Kv3Node | undefined): number | undefined {
  const v = number(kv, n)
  return v !== undefined && v >= 0 && Number.isInteger(v) ? v : undefined
}
function floats(kv: Kv3Block, n: Kv3Node | undefined, count: number): number[] | undefined {
  const all = list(n).map((x) => number(kv, x)).filter((x): x is number => x !== undefined).map(Math.fround)
  return all.length === count ? all : undefined
}

interface Stand {
  position: number[]
  rotation: number[]
  scale: number
}
interface AnimBone extends Stand {
  name: string
  parent: number | null
}
interface FrameBlock {
  first: number
  last: number
  segments: number[]
}
interface Clip {
  name: string
  fps: number
  frames: number
  delta: boolean
  blocks: FrameBlock[]
}
interface Seq {
  name: string
  activities: string[]
  clips: number[]
}
type ChannelKind = 'position' | 'rotation' | 'scale' | 'shape'
type Decoder =
  | 'staticFloat'
  | 'fullFloat'
  | 'staticVector'
  | 'staticFullVector'
  | 'animVector'
  | 'deltaVector'
  | 'fullVector'
  | 'staticTurn'
  | 'animTurn'
  | 'fullTurn'
  | 'other'
const DECODERS: Record<string, Decoder> = {
  CCompressedStaticFloat: 'staticFloat',
  CCompressedFullFloat: 'fullFloat',
  CCompressedStaticVector3: 'staticVector',
  CCompressedStaticFullVector3: 'staticFullVector',
  CCompressedAnimVector3: 'animVector',
  CCompressedDeltaVector3: 'deltaVector',
  CCompressedFullVector3: 'fullVector',
  CCompressedStaticQuaternion: 'staticTurn',
  CCompressedAnimQuaternion: 'animTurn',
  CCompressedFullQuaternion: 'fullTurn'
}

const fround = Math.fround
function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1
  const power = (bits >> 10) & 31
  const rest = (bits & 1023) / 1024
  if (power === 0) return fround(sign * rest * 2 ** -14)
  if (power === 31) return rest === 0 ? sign * Infinity : NaN
  return fround(sign * (1 + rest) * 2 ** (power - 15))
}
function packedTurn(b: Buffer, at: number): number[] {
  const raw = (i: number) => b.readUInt16LE(at + i * 2)
  const part = (i: number) => fround(fround(fround((raw(i) & 0x7fff) - 16384) * fround(Math.SQRT1_2)) / 16383)
  const top = (i: number) => (raw(i) & 0x8000) !== 0
  const x = part(0)
  const y = part(1)
  const z = part(2)
  const rest = fround(Math.sqrt(Math.max(0, fround(fround(fround(1 - fround(x * x)) - fround(y * y)) - fround(z * z)))))
  const w = top(2) ? -rest : rest
  if (top(0) && top(1)) return [y, z, w, x]
  if (top(0)) return [z, w, x, y]
  if (top(1)) return [w, x, y, z]
  return [x, y, z, w]
}

function decodeValue(d: Decoder, data: Buffer, thing: number, of: number, frame: number): number[] | null {
  const place = frame * of + thing
  const ok = (at: number, n: number) => at + n <= data.length
  const float = (at: number) => (ok(at, 4) ? data.readFloatLE(at) : null)
  const vector = (at: number) => (ok(at, 12) ? [data.readFloatLE(at), data.readFloatLE(at + 4), data.readFloatLE(at + 8)] : null)
  const halves = (at: number) => (ok(at, 6) ? [half(data.readUInt16LE(at)), half(data.readUInt16LE(at + 2)), half(data.readUInt16LE(at + 4))] : null)
  const three = (v: number[] | null) => (v ? [v[0], v[1], v[2], 0] : null)
  switch (d) {
    case 'staticFloat': { const v = float(thing * 4); return v === null ? null : [v, 0, 0, 0] }
    case 'fullFloat': { const v = float(place * 4); return v === null ? null : [v, 0, 0, 0] }
    case 'staticVector': return three(halves(thing * 6))
    case 'staticFullVector': return three(vector(thing * 12))
    case 'animVector': return three(halves(place * 6))
    case 'deltaVector': {
      const base = vector(thing * 12)
      const step = halves(of * 12 + place * 6)
      return base && step ? [fround(base[0] + step[0]), fround(base[1] + step[1]), fround(base[2] + step[2]), 0] : null
    }
    case 'fullVector': return three(vector(place * 12))
    case 'staticTurn': return ok(thing * 6, 6) ? packedTurn(data, thing * 6) : null
    case 'animTurn': return ok(place * 6, 6) ? packedTurn(data, place * 6) : null
    case 'fullTurn': {
      const v = vector(place * 16)
      const w = float(place * 16 + 12)
      return v && w !== null ? [v[0], v[1], v[2], w] : null
    }
    default: return null
  }
}

/** The idle sequence's first-frame pose for every bone of the model's animation skeleton. */
function idleFrame(model: Buffer): { bones: AnimBone[]; stands: Stand[] } | null {
  const blocks = resourceBlocks(model)
  const tree = (name: string): Kv3Block | null => {
    const b = blocks.find((x) => x.name === name)
    if (!b) return null
    if (b.at + b.size > model.length) return null
    return readKv3(model.subarray(b.at, b.at + b.size))
  }
  const group = tree('AGRP')
  const anim = tree('ANIM')
  const seq = tree('ASEQ')
  if (!group || !anim || !seq) return null
  const key = get(group.root, 'm_decodeKey')
  const bones: AnimBone[] = list(get(key, 'm_boneArray')).map((b) => ({
    name: text(get(b, 'm_name')),
    parent: whole(group, get(b, 'm_parent')) ?? null,
    position: floats(group, get(b, 'm_pos'), 3) ?? [0, 0, 0],
    rotation: floats(group, get(b, 'm_quat'), 4) ?? [0, 0, 0, 1],
    scale: 1
  }))
  if (bones.length === 0) return null
  const targets = new Map<number, { kind: ChannelKind; thing: number }>()
  for (const channel of list(get(key, 'm_dataChannelArray'))) {
    const cls = text(get(channel, 'm_szChannelClass'))
    const variable = text(get(channel, 'm_szVariableName'))
    const kind: ChannelKind | undefined =
      cls === 'BoneChannel'
        ? variable === 'Position' ? 'position' : variable === 'Angle' ? 'rotation' : variable === 'Scale' ? 'scale' : undefined
        : cls === 'MorphChannel' && variable === 'data' ? 'shape' : undefined
    if (!kind) continue
    const names = list(get(channel, 'm_szElementNameArray'))
    const indices = list(get(channel, 'm_nElementIndexArray'))
    names.forEach((nameNode, i) => {
      if (i >= indices.length) return
      const name = text(nameNode)
      const thing = cls === 'BoneChannel' ? bones.findIndex((b) => b.name.toLowerCase() === name.toLowerCase()) : -1
      const at = whole(group, indices[i])
      if (thing >= 0 && at !== undefined) targets.set(at & 0xffff, { kind, thing })
    })
  }
  const clips: Clip[] = list(get(anim.root, 'm_animArray')).map((c) => {
    const data = get(c, 'm_pData')
    const flags = get(c, 'm_flags')
    return {
      name: text(get(c, 'm_name')),
      fps: fround(number(anim, get(c, 'fps')) ?? 30),
      frames: whole(anim, get(data, 'm_nFrames')) ?? 0,
      delta: truth(get(flags, 'm_bDelta')),
      blocks: list(get(data, 'm_frameblockArray')).map((b) => ({
        first: whole(anim, get(b, 'm_nStartFrame')) ?? 0,
        last: whole(anim, get(b, 'm_nEndFrame')) ?? 0,
        segments: list(get(b, 'm_segmentIndexArray')).map((n) => whole(anim, n)).filter((n): n is number => n !== undefined)
      }))
    }
  })
  const decoders: Decoder[] = list(get(anim.root, 'm_decoderArray')).map((d) => DECODERS[text(get(d, 'm_szName'))] ?? 'other')
  const segments: Buffer[] = list(get(anim.root, 'm_segmentArray')).map((s) => {
    const c = get(s, 'm_container')
    return c?.kind === 'blob' ? c.data : Buffer.alloc(0)
  })
  const names = list(get(seq.root, 'm_localSequenceNameArray')).map(text)
  const sequences: Seq[] = list(get(seq.root, 'm_localS1SeqDescArray')).map((s) => ({
    name: text(get(s, 'm_sName')),
    activities: list(get(s, 'm_activityArray')).map((a) => text(get(a, 'm_name'))),
    clips: list(get(get(s, 'm_fetch'), 'm_localReferenceArray'))
      .map((n) => {
        const i = whole(seq, n)
        const nm = i === undefined ? undefined : names[i]
        return nm === undefined ? -1 : clips.findIndex((c) => c.name.toLowerCase() === nm.toLowerCase())
      })
      .filter((i) => i >= 0)
  }))
  const idleCandidates = sequences
    .filter((s) => !s.name.startsWith('@') && s.activities.includes('ACT_DOTA_IDLE') && s.clips.some((i) => clips[i] && !clips[i].delta))
    .sort((a, b) => {
      const extra = (s: Seq) => s.activities.filter((x) => x !== 'ACT_DOTA_IDLE').length
      return extra(a) - extra(b)
    })
  const idle = idleCandidates[0]
  if (!idle) return null
  const clip = idle.clips.map((i) => clips[i]).find((c): c is Clip => Boolean(c && !c.delta))
  if (!clip) return null

  const stands: Stand[] = bones.map((b) => ({ position: [...b.position], rotation: [...b.rotation], scale: 1 }))
  const block = clip.blocks.find((b) => 0 >= b.first && 0 <= b.last)
  if (block) {
    for (const index of block.segments) {
      const segment = segments[index]
      if (!segment || segment.length < 8) continue
      const decoder = decoders[segment.readUInt16LE(0)]
      if (!decoder || decoder === 'other') continue
      const count = segment.readUInt16LE(4)
      if (8 + count * 2 > segment.length) continue
      const data = segment.subarray(8 + count * 2)
      for (let thing = 0; thing < count; thing++) {
        const target = targets.get(segment.readUInt16LE(8 + thing * 2))
        if (!target) continue
        const v = decodeValue(decoder, data, thing, count, 0)
        if (!v) break
        if (target.kind === 'position') stands[target.thing].position = [v[0], v[1], v[2]]
        else if (target.kind === 'rotation') stands[target.thing].rotation = [v[0], v[1], v[2], v[3]]
        else if (target.kind === 'scale') stands[target.thing].scale = v[0]
      }
    }
  }
  return { bones, stands }
}

function samePos(a: number[], b: number[], eps = 0.01): boolean {
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps)
}
function sameRot(a: number[], b: number[], eps = 0.002): boolean {
  if (a.length !== 4 || b.length !== 4) return false
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  return 1 - dot <= eps
}
function normalizeQuat(q: number[]): number[] {
  const len = Math.hypot(q[0], q[1], q[2], q[3])
  return len > 0 ? q.map((x) => x / len) : [0, 0, 0, 1]
}

/** A float node of the given KV3 float type (5 = double, 19 = single), detached from the block. */
function floatNode(type: number, value: number): Num {
  const raw = Buffer.alloc(type === 5 ? 8 : 4)
  if (type === 5) raw.writeDoubleLE(value)
  else raw.writeFloatLE(value)
  return { kind: 'number', type, cell: null, typeAt: null, raw }
}

/** Sets element `index` of an array of floats, keeping the array's storage kind where possible. */
function setArrayFloat(kv: Kv3Block, arr: Arr, index: number, value: number, fallbackType: number): boolean {
  const node = arr.items[index]
  if (!node || node.kind !== 'number') return false
  if (setNumber(kv, node, value)) return true
  const elementType = arr.element?.type
  let type: number
  if (elementType && FLOATS.has(elementType)) type = elementType
  else if (FLOATS.has(node.type)) type = node.type
  else if (node.type === 17 || node.type === 18) type = 5
  else {
    const sibling = arr.items.find((x): x is Num => x.kind === 'number' && FLOATS.has(x.type))
    type = sibling ? sibling.type : fallbackType
  }
  arr.items[index] = floatNode(type, value)
  delete arr.element
  return true
}

/** The first idle sequence's first-frame root bone name and model-space position. */
export function idleRootPose(model: Buffer): { name: string; position: number[] } | null {
  try {
    const pose = idleFrame(model)
    if (!pose) return null
    const index = pose.bones.findIndex((b) => b.parent === null || b.parent < 0)
    if (index < 0) return null
    return { name: pose.bones[index].name, position: [...pose.stands[index].position] }
  } catch {
    return null
  }
}

/**
 * `model` with every bone absent from `hostBones` moved to the first frame of its idle sequence.
 * Returns the same buffer when the model has no idle clip, no differing unique bones, or cannot be read.
 */
export function bakeIdlePose(model: Buffer, hostBones: ReadonlySet<string>): Buffer {
  if (hostBones.size === 0) return model
  try {
    if (!resourceBlocks(model).some((b) => b.name === 'DATA')) return model
    const pose = idleFrame(model)
    if (!pose) return model
    const data = readKv3(resourceBlock(model, 'DATA').data)
    const skeleton = get(data.root, 'm_modelSkeleton')
    if (skeleton?.kind !== 'object') return model
    const names = list(get(skeleton, 'm_boneName'))
    const parents = list(get(skeleton, 'm_nParent'))
    const posList = get(skeleton, 'm_bonePosParent')
    const rotList = get(skeleton, 'm_boneRotParent')
    const scaleList = get(skeleton, 'm_boneScaleParent')
    if (posList?.kind !== 'array' || rotList?.kind !== 'array') return model
    if (posList.items.length !== names.length || rotList.items.length !== names.length) return model
    const byName = new Map<string, number>()
    names.forEach((n, i) => {
      if (n.kind === 'string' && n.value) byName.set(n.value.toLowerCase(), i)
    })
    const poseByName = new Map<string, { rest: AnimBone; stand: Stand }>()
    pose.bones.forEach((b, i) => {
      if (b.name) poseByName.set(b.name.toLowerCase(), { rest: b, stand: pose.stands[i] })
    })
    const changedBones: Array<{ index: number; name: string; stand: Stand }> = []
    for (const [nameLower, { rest, stand }] of poseByName) {
      if (hostBones.has(nameLower)) continue
      const index = byName.get(nameLower)
      if (index === undefined) continue
      const posNode = posList.items[index]
      const rotNode = rotList.items[index]
      if (posNode?.kind !== 'array' || rotNode?.kind !== 'array') continue
      const restPos = floats(data, posNode, 3)
      const restRot = floats(data, rotNode, 4)
      if (!restPos || !restRot) continue
      // Only bones whose bind pose in DATA is the AGRP rest pose: otherwise the animation's base and
      // the mesh's bind disagree, and this cannot tell which rest pose the model means.
      if (!samePos(restPos, rest.position) || !sameRot(restRot, rest.rotation)) continue
      const newScale = stand.scale
      if (samePos(restPos, stand.position) && sameRot(restRot, stand.rotation) && Math.abs(newScale - 1) <= 0.001) continue
      changedBones.push({ index, name: nameLower, stand })
    }
    if (changedBones.length === 0) return model
    for (const { index, stand } of changedBones) {
      const posNode = posList.items[index] as Arr
      const rotNode = rotList.items[index] as Arr
      for (let i = 0; i < 3; i++) setArrayFloat(data, posNode, i, stand.position[i], 5)
      const quat = normalizeQuat(stand.rotation)
      for (let i = 0; i < 4; i++) setArrayFloat(data, rotNode, i, quat[i], 5)
      if (scaleList?.kind === 'array' && scaleList.items[index]?.kind === 'number') {
        const node = scaleList.items[index] as Num
        if (!setNumber(data, node, stand.scale)) scaleList.items[index] = floatNode(5, stand.scale)
      }
    }
    let out = resourceBlock(model, 'DATA').replace(writeKv3(data))
    // The animation system keeps its own rest pose in AGRP (`m_decodeKey.m_boneArray`). The game
    // renders the bones a hero's animation does not key from there, so DATA alone leaves the item
    // in its bind pose in game. Move the same bones in AGRP's rest pose as well.
    try {
      if (resourceBlocks(out).some((b) => b.name === 'AGRP')) {
        const agrp = readKv3(resourceBlock(out, 'AGRP').data)
        const decode = get(agrp.root, 'm_decodeKey')
        const bones = list(get(decode, 'm_boneArray'))
        const changed = new Map(changedBones.map((b) => [b.name, b.stand]))
        let touched = false
        for (const bone of bones) {
          if (bone.kind !== 'object') continue
          const name = text(get(bone, 'm_name')).toLowerCase()
          const stand = changed.get(name)
          if (!stand) continue
          const posNode = get(bone, 'm_pos')
          const rotNode = get(bone, 'm_quat')
          if (posNode?.kind === 'array') {
            for (let i = 0; i < 3; i++) setArrayFloat(agrp, posNode, i, stand.position[i], 5)
            touched = true
          }
          if (rotNode?.kind === 'array') {
            const quat = normalizeQuat(stand.rotation)
            for (let i = 0; i < 4; i++) setArrayFloat(agrp, rotNode, i, quat[i], 5)
            touched = true
          }
          const scaleNode = get(bone, 'm_scale')
          if (scaleNode?.kind === 'number' && !setNumber(agrp, scaleNode, stand.scale)) {
            bone.members.set('m_scale', floatNode(5, stand.scale))
          }
        }
        if (touched) out = resourceBlock(out, 'AGRP').replace(writeKv3(agrp))
      }
    } catch {
      // AGRP missing or not KV3: the baked DATA block still stands.
    }
    return out
  } catch {
    return model
  }
}
