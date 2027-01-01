/**
 * A wearable model with extra bones made static for the hero body it is combined with.
 *
 * Dota's runtime model combiner expects a wearable under a stock slot path to be a static mesh
 * bound to bones of the hero body (like the stock sniper cape or shoulder models, which carry a
 * DATA skeleton and no AGRP/ANIM). Items marked `skip_model_combine: 1` (Sniper's Ardalan pack
 * and rifle, Arc Warden's Wraithbinder shoulders, ...) instead carry their own animated skeleton:
 * unique bones, AGRP rest pose and clips. When such a file is put under a stock wearable path its
 * unique bones are not driven by the hero's clips (and their baked rest pose/extra hero bones do
 * not survive the combiner reliably), so the piece stays in its authored bind pose and detaches
 * from the moving hero.
 *
 * This module bakes the item's own idle pose into the vertices, maps every weight to the nearest
 * bone the hero body actually has, and writes a plain static wearable: DATA skeleton of host
 * bones only, MDAT palette of those same bones, rewritten vertex positions/normals and weights,
 * and no ANIM/ASEQ/AGRP/PHYS blocks. The game's model combiner then treats it exactly like the
 * stock static wearables.
 */
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { readKv3, numberOf, setNumber, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { addResourceBlock, buildResourceFile, resourceBlock, resourceBlocks } from './resource'
import { bakeIdlePose } from './model-idle-pose'
import { modelBoneNames } from './model-attachments'
import { array, detached, items, member, numberLike, val as int, type Arr, type Num } from './kv3-nodes'

type Obj = Extract<Kv3Node, { kind: 'object' }>
type BoneKind = 'position' | 'rotation' | 'scale'

const FLOATS = new Set([5, 19])

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')
const finite = (v: number, fallback = 0): number => (Number.isFinite(v) ? v : fallback)

function floatNode(type: number, value: number): Num {
  const raw = Buffer.alloc(type === 5 ? 8 : 4)
  if (type === 5) raw.writeDoubleLE(value)
  else raw.writeFloatLE(value)
  return { kind: 'number', type, cell: null, typeAt: null, raw }
}

/** A number node whose bytes match KV3's declared number type. Typed array elements carry no
 * cell/raw of their own, so copying only their declaration and writing a 4-byte int would put a
 * mismatched lane into writeKv3; every type gets the right width. */
function numberOfType(type: number, value: number): Num {
  const v = Number.isFinite(value) ? value : 0
  switch (type) {
    case 15: case 16: return { kind: 'number', type: v ? 16 : 15, cell: null, typeAt: null }
    case 17: case 18: return { kind: 'number', type: v ? 18 : 17, cell: null, typeAt: null }
    case 26: case 27: return { kind: 'number', type: v ? 27 : 26, cell: null, typeAt: null }
    case 3: { const raw = Buffer.alloc(8); raw.writeBigInt64LE(BigInt(Math.trunc(v))); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 4: { const raw = Buffer.alloc(8); raw.writeBigUInt64LE(BigInt(Math.max(0, Math.trunc(v)))); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 5: { const raw = Buffer.alloc(8); raw.writeDoubleLE(v); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 19: { const raw = Buffer.alloc(4); raw.writeFloatLE(v); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 12: { const raw = Buffer.alloc(4); raw.writeUInt32LE(v >>> 0); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 20: { const raw = Buffer.alloc(2); raw.writeInt16LE(Math.trunc(v)); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 21: { const raw = Buffer.alloc(2); raw.writeUInt16LE(v & 0xffff); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 22: { const raw = Buffer.alloc(1); raw.writeInt8(Math.trunc(v)); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    case 23: { const raw = Buffer.alloc(1); raw.writeUInt8(v & 0xff); return { kind: 'number', type, cell: null, typeAt: null, raw } }
    default: { const raw = Buffer.alloc(4); raw.writeInt32LE(Math.trunc(v)); return { kind: 'number', type: 11, cell: null, typeAt: null, raw } }
  }
}

function scalarNode(value: number, float = false): Num {
  return numberOfType(float ? 19 : 11, value)
}

function numArray(kv: Kv3Block, template: Arr | null, values: number[], fallbackFloat = false): Arr {
  const cloned = template ? (detached(kv, template) as Arr) : { kind: 'array' as const, items: [] }
  const declared = template?.element?.type
  const firstNumber = template?.items.find((x): x is Num => x.kind === 'number')
  const type = declared !== undefined && declared !== 10 && declared !== 24 && declared !== 25
    ? declared
    : firstNumber?.type ?? (fallbackFloat ? 19 : 11)
  cloned.items = values.map((v) => numberOfType(type, v))
  return cloned
}

function cloneString(v: string): Kv3Node {
  return { kind: 'string', value: v }
}

// ---------------------------------------------------------------------------------------------
// Affine matrices, row-major 3x4, the layout of m_invBindPose and our computed bone matrices.

type Mat = number[]

function quatMatrix(q: number[], scale = 1): Mat {
  let [x, y, z, w] = q
  const len = Math.hypot(x, y, z, w) || 1
  x /= len; y /= len; z /= len; w /= len
  const s = scale
  return [
    (1 - 2 * (y * y + z * z)) * s, 2 * (x * y - z * w) * s, 2 * (x * z + y * w) * s, 0,
    2 * (x * y + z * w) * s, (1 - 2 * (x * x + z * z)) * s, 2 * (y * z - x * w) * s, 0,
    2 * (x * z - y * w) * s, 2 * (y * z + x * w) * s, (1 - 2 * (x * x + y * y)) * s, 0
  ]
}

function localMatrix(pos: number[], quat: number[], scale: number): Mat {
  const m = quatMatrix(quat, scale)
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

function inverseAffine(m: Mat): Mat | null {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10]
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null
  const inv = [
    A / det, (c * h - b * i) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, (c * d - a * f) / det,
    C / det, (b * g - a * h) / det, (a * e - b * d) / det
  ]
  const tx = m[3], ty = m[7], tz = m[11]
  return [
    inv[0], inv[1], inv[2], -(inv[0] * tx + inv[1] * ty + inv[2] * tz),
    inv[3], inv[4], inv[5], -(inv[3] * tx + inv[4] * ty + inv[5] * tz),
    inv[6], inv[7], inv[8], -(inv[6] * tx + inv[7] * ty + inv[8] * tz)
  ]
}

function applyMat(m: Mat, p: number[]): number[] {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]
  ]
}

function applyDir(m: Mat, p: number[]): number[] {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2]
  ]
}

function normalizeQuat(q: number[]): number[] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1
  const out = q.map((v) => v / len)
  return out[3] < 0 ? out.map((v) => -v) : out
}

function quatFromMatrix(m: Mat): number[] {
  const [m00, m01, m02] = [m[0], m[1], m[2]]
  const [m10, m11, m12] = [m[4], m[5], m[6]]
  const [m20, m21, m22] = [m[8], m[9], m[10]]
  const trace = m00 + m11 + m22
  let x: number, y: number, z: number, w: number
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2
    w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s
  }
  return normalizeQuat([x, y, z, w])
}

function readNumbers(kv: Kv3Block, node: Kv3Node | undefined): number[] | null {
  if (node?.kind !== 'array' || node.items.length === 0) return null
  const values = node.items.map((x) => (x.kind === 'number' ? int(kv, x) : NaN))
  return values.every(Number.isFinite) ? values : null
}

function replaceNumbers(node: Kv3Node | undefined, values: number[]): boolean {
  if (node?.kind !== 'array' || node.items.length === 0) return false
  const elemType = node.element?.type ?? node.items.find((x): x is Num => x.kind === 'number')?.type ?? 19
  node.items = values.map((v) => numberOfType(elemType, v))
  return true
}

function normalize(v: number[]): number[] {
  const l = Math.hypot(v[0], v[1], v[2])
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1]
}

// ---------------------------------------------------------------------------------------------
// Skeleton readers.

interface AgrpBone {
  name: string
  lower: string
  parent: number
  pos: number[]
  quat: number[]
  scale: number
}

function readAgrp(model: Buffer): AgrpBone[] | null {
  try {
    if (!resourceBlocks(model).some((b) => b.name === 'AGRP')) return null
    const kv = readKv3(resourceBlock(model, 'AGRP').data)
    const key = get(kv.root, 'm_decodeKey')
    return list(get(key, 'm_boneArray')).map((b) => {
      if (b.kind !== 'object') return { name: '', lower: '', parent: -1, pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: 1 }
      const name = text(get(b, 'm_name'))
      const parentNode = get(b, 'm_parent')
      return {
        name,
        lower: name.toLowerCase(),
        parent: parentNode?.kind === 'number' ? Math.trunc(int(kv, parentNode)) : -1,
        pos: list(get(b, 'm_pos')).map((x) => int(kv, x)),
        quat: list(get(b, 'm_quat')).map((x) => int(kv, x)),
        scale: get(b, 'm_scale') ? int(kv, get(b, 'm_scale')) : 1
      }
    })
  } catch {
    return null
  }
}

function agrpWorld(bones: AgrpBone[]): Mat[] {
  const out = new Array<Mat>(bones.length)
  const visiting = new Set<number>()
  const at = (i: number): Mat => {
    if (out[i]) return out[i]
    const b = bones[i]
    if (!b || b.lower === '' || b.parent < 0 || b.parent >= bones.length || visiting.has(i)) {
      const local = localMatrix(b?.pos ?? [0, 0, 0], b?.quat ?? [0, 0, 0, 1], finite(b?.scale ?? 1, 1))
      out[i] = local
      return local
    }
    visiting.add(i)
    const parent = at(b.parent)
    visiting.delete(i)
    out[i] = mulMat(parent, localMatrix(b.pos, b.quat, finite(b.scale, 1)))
    return out[i]
  }
  for (let i = 0; i < bones.length; i++) at(i)
  return out
}

interface SkeletonInfo {
  names: string[]
  parents: number[]
}

function readDataSkeleton(model: Buffer): SkeletonInfo | null {
  try {
    const kv = readKv3(resourceBlock(model, 'DATA').data)
    const sk = get(kv.root, 'm_modelSkeleton')
    if (sk?.kind !== 'object') return null
    const names = list(get(sk, 'm_boneName')).map(text)
    const parents = list(get(sk, 'm_nParent')).map((n) => Math.trunc(int(kv, n)))
    return { names, parents }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// Old packed normal/tangent bytes (dxgi 28). The engine repacks these four bytes as it loads; we
// decode them with the standard packed-frame mapping and encode a transformed direction back.

function direction(x0: number, y0: number): { v: number[]; spare: boolean } {
  const half = (v: number): [number, boolean, boolean] => {
    const low = v < 128
    const rest = Math.abs(v - 128) - (low ? 1 : 0)
    const minus = rest < 64
    return [(Math.abs(rest - 64) - (minus ? 1 : 0)) / 63, minus, low]
  }
  const [x, xMinus, zMinus] = half(x0)
  const [y, yMinus, spare] = half(y0)
  const z = 1 - x - y
  const length = Math.sqrt(x * x + y * y + z * z) || 1
  return {
    v: [(xMinus ? -x : x) / length, (yMinus ? -y : y) / length, (zMinus ? -z : z) / length],
    spare
  }
}

interface DirEntry { v: number[]; a: number; b: number; spare: boolean }
let directionTable: { all: DirEntry[]; buckets: Map<number, DirEntry[]> } | null = null

function bucketKey(qx: number, qy: number, qz: number): number {
  return (qx * 16 + qy) * 16 + qz
}

function buildDirectionTable(): { all: DirEntry[]; buckets: Map<number, DirEntry[]> } {
  const all: DirEntry[] = []
  const buckets = new Map<number, DirEntry[]>()
  for (let a = 0; a < 256; a++) {
    for (let b = 0; b < 256; b++) {
      const d = direction(a, b)
      if (!Number.isFinite(d.v[0]) || !Number.isFinite(d.v[1]) || !Number.isFinite(d.v[2])) continue
      const e: DirEntry = { v: d.v, a, b, spare: d.spare }
      all.push(e)
      const key = bucketKey(
        Math.min(15, Math.max(0, Math.floor((d.v[0] * 0.5 + 0.5) * 16))),
        Math.min(15, Math.max(0, Math.floor((d.v[1] * 0.5 + 0.5) * 16))),
        Math.min(15, Math.max(0, Math.floor((d.v[2] * 0.5 + 0.5) * 16)))
      )
      const bucket = buckets.get(key)
      if (bucket) bucket.push(e)
      else buckets.set(key, [e])
    }
  }
  return { all, buckets }
}

function encodeDirection(v: number[], spare?: boolean): { a: number; b: number; spare: boolean } {
  const n = normalize(v)
  if (!directionTable) directionTable = buildDirectionTable()
  const table = directionTable
  const cx = Math.min(15, Math.max(0, Math.floor((n[0] * 0.5 + 0.5) * 16)))
  const cy = Math.min(15, Math.max(0, Math.floor((n[1] * 0.5 + 0.5) * 16)))
  const cz = Math.min(15, Math.max(0, Math.floor((n[2] * 0.5 + 0.5) * 16)))
  let best: DirEntry | null = null
  let bestScore = -2
  for (let radius = 0; radius <= 3 && !best; radius++) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dz = -radius; dz <= radius; dz++) {
          const x = cx + dx, y = cy + dy, z = cz + dz
          if (x < 0 || x > 15 || y < 0 || y > 15 || z < 0 || z > 15) continue
          for (const e of table.buckets.get(bucketKey(x, y, z)) ?? []) {
            if (spare !== undefined && e.spare !== spare) continue
            const dot = e.v[0] * n[0] + e.v[1] * n[1] + e.v[2] * n[2]
            if (dot > bestScore) { bestScore = dot; best = e }
          }
        }
      }
    }
  }
  if (!best) {
    for (const e of table.all) {
      if (spare !== undefined && e.spare !== spare) continue
      const dot = e.v[0] * n[0] + e.v[1] * n[1] + e.v[2] * n[2]
      if (dot > bestScore) { bestScore = dot; best = e }
    }
  }
  if (!best) return { a: 128, b: 128, spare: spare ?? false }
  return { a: best.a, b: best.b, spare: best.spare }
}

function decodeFrame(b0: number, b1: number, b2: number, b3: number): { normal: number[]; tangent: number[]; left: boolean } {
  return {
    normal: direction(b0, b1).v,
    tangent: direction(b2, b3).v,
    left: direction(b2, b3).spare
  }
}

function encodeFrame(normal: number[], tangent: number[], left: boolean): [number, number, number, number] {
  const n = encodeDirection(normal)
  const t = encodeDirection(tangent, left)
  return [n.a, n.b, t.a, t.b]
}

// ---------------------------------------------------------------------------------------------
// Old VBIB block (MBUF) vertex buffers.

interface VbField { name: string; dxgi: number; offset: number; formatAt: number }
interface VertexBufferInfo {
  count: number
  size: number
  dataStart: number
  fields: VbField[]
  compressed: boolean
}

function readVbib(raw: Buffer): VertexBufferInfo[] | null {
  try {
    if (raw.length < 16) return null
    const u32 = (at: number) => raw.readUInt32LE(at)
    const vbTable = u32(0)
    const vbCount = u32(4)
    if (vbCount <= 0 || vbTable + vbCount * 24 > raw.length) return null
    const out: VertexBufferInfo[] = []
    for (let i = 0; i < vbCount; i++) {
      const at = vbTable + i * 24
      const count = u32(at)
      const size = u32(at + 4) & 0x3ffffff
      const fieldsAt = at + 8 + u32(at + 8)
      const fieldCount = u32(at + 12)
      const dataStart = at + 16 + u32(at + 16)
      const rawLen = u32(at + 20)
      if (!count || !size || fieldsAt + fieldCount * 56 > raw.length) return null
      if (rawLen !== count * size || dataStart + rawLen > raw.length) return null
      const fields: VbField[] = []
      for (let k = 0; k < fieldCount; k++) {
        const fa = fieldsAt + k * 56
        const name = raw.toString('latin1', fa, fa + 32).replace(/\0.*$/, '')
        fields.push({ name, dxgi: u32(fa + 36), offset: u32(fa + 40), formatAt: fa + 36 })
      }
      out.push({ count, size, dataStart, fields, compressed: false })
    }
    return out
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// Static conversion.

interface StaticBone {
  name: string
  lower: string
  parentName: string
  invBind: Mat
  world: Mat
}

interface MeshPaletteBone {
  name: string
  lower: string
  invBind: Mat
}

const stripBlocks = new Set(['ANIM', 'ASEQ', 'AGRP', 'PHYS'])

function stripAnimationBlocks(model: Buffer, ctrlKv: Kv3Block): Buffer {
  const oldBlocks = resourceBlocks(model)
  const keepIndices = oldBlocks.map((b, i) => (stripBlocks.has(b.name) ? -1 : i)).filter((i) => i >= 0)
  if (keepIndices.length === oldBlocks.length) return model
  const remap = new Map<number, number>()
  keepIndices.forEach((old, next) => remap.set(old, next))

  // CTRL block references live in its embedded_meshes rows and (removed) embedded_physics/animation.
  const remapIndex = (n: number): number => (n < 0 ? -1 : remap.get(n) ?? -1)
  const updateCtrl = (node: Kv3Node): void => {
    if (node.kind === 'object') {
      for (const [k, v] of node.members) {
        if (v.kind === 'number' && /(^|_)block(index)?$/i.test(k)) {
          const old = int(ctrlKv, v)
          node.members.set(k, numberLike(v, remapIndex(old)))
        } else if (v.kind === 'number' && k === 'm_nBlockIndex') {
          node.members.set(k, numberLike(v, remapIndex(int(ctrlKv, v))))
        } else updateCtrl(v)
      }
    } else if (node.kind === 'array') {
      for (const x of node.items) updateCtrl(x)
    }
  }
  if (ctrlKv.root.kind === 'object') {
    ctrlKv.root.members.delete('embedded_animation')
    ctrlKv.root.members.delete('embedded_physics')
    ctrlKv.root.members.delete('pool_size_hint_anim')
    ctrlKv.root.members.delete('pool_size_hint_physics')
  }
  updateCtrl(ctrlKv.root)

  const ctrlIndex = oldBlocks.findIndex((b) => b.name === 'CTRL')
  const blocks = keepIndices.map((oldIndex) => {
    const b = oldBlocks[oldIndex]
    const data = oldIndex === ctrlIndex ? writeKv3(ctrlKv) : model.subarray(b.at, b.at + b.size)
    return { name: b.name, data }
  })
  const tableStart = 8 + model.readUInt32LE(8)
  return buildResourceFile(model.subarray(0, tableStart), blocks)
}

function replaceBlockAt(file: Buffer, oldIndex: number, next: Buffer): Buffer {
  const blocks = resourceBlocks(file)
  const target = blocks[oldIndex]
  if (!target) return file
  const nth = blocks.slice(0, oldIndex).filter((b) => b.name === target.name).length
  return resourceBlock(file, target.name, nth).replace(next)
}

function blockIndexAt(kv: Kv3Block, obj: Kv3Node | undefined, key: string): number {
  const n = get(obj, key)
  return n?.kind === 'number' ? Math.trunc(int(kv, n)) : -1
}

function renameStringValue(node: Kv3Node, fromLower: string, to: string): void {
  if (node.kind === 'string') {
    if (node.value.toLowerCase() === fromLower) node.value = to
    return
  }
  if (node.kind === 'array') {
    for (const item of node.items) renameStringValue(item, fromLower, to)
    return
  }
  if (node.kind === 'object') {
    for (const value of node.members.values()) renameStringValue(value, fromLower, to)
  }
}

/** Rename a bone in every block of a legacy model that names skeleton bones. */
function renameBoneInModel(model: Buffer, from: string, to: string): Buffer {
  const fromLower = from.toLowerCase()
  let out = model
  for (const name of ['DATA', 'AGRP', 'MDAT']) {
    const count = resourceBlocks(out).filter((b) => b.name === name).length
    for (let nth = 0; nth < count; nth++) {
      try {
        const kv = readKv3(resourceBlock(out, name, nth).data)
        renameStringValue(kv.root, fromLower, to)
        out = resourceBlock(out, name, nth).replace(writeKv3(kv))
      } catch { /* leave this block untouched */ }
    }
  }
  return out
}

function isPudgeHookWearable(model: Buffer): boolean {
  const ownBones = modelBoneNames(model)
  return ownBones.has('hh_base') && ownBones.has('hh_pronga_01')
}

/**
 * Pudge's Golden Ripper's Reel (harpoon_hook) and its bracer carry `hh_base`, the hook socket
 * bone of the Feast of Abscession arcana. On the arcana body that bone is animated by the
 * harpoon-combo clips (hh_idle, hh_loadout, ...) and places the hook in the hand hole, so the
 * static bake must keep the hook vertices on it instead of moving them to the arm bone. Without
 * the arcana body (the plain Pudge model has no `hh_base`), rename the socket so the bake maps
 * the hook to `weapon_rt_1`, which carries the plain right-hand motion.
 */
function rebindPudgeHookForHost(model: Buffer, hostBones: ReadonlySet<string>): Buffer {
  if (!isPudgeHookWearable(model)) return model
  if (hostBones.has('hh_base')) return model
  if (!hostBones.has('weapon_rt_1')) return model
  return renameBoneInModel(model, 'hh_base', 'pudge_hook_base')
}

function staticWearableSingleMesh(model: Buffer, host: Buffer | null, preserveRestPose = false): Buffer {
  if (!host) return model
  const hostBones = modelBoneNames(host)
  if (hostBones.size === 0) return model
  let source = model
  if (!preserveRestPose) {
    try {
      source = rebindPudgeHookForHost(model, hostBones)
    } catch {
      source = model
    }
  }
  // Bake the item's idle first frame into its unique bone rest transforms. The Pudge hook keeps
  // its authored rest pose: the item's standalone idle clip points the hook away from the socket;
  // the hero's own (harpoon) clips drive the socket bone that the mesh is bound to.
  let baked: Buffer = source
  if (!preserveRestPose && !isPudgeHookWearable(model)) {
    try {
      baked = bakeIdlePose(source, hostBones)
    } catch {
      baked = source
    }
  }
  const bakedBones = modelBoneNames(baked)
  const unique = [...bakedBones].filter((name) => !hostBones.has(name))
  if (unique.length === 0) return model

  try {
    const blocks = resourceBlocks(baked)
    const blockIndex = (name: string) => blocks.findIndex((b) => b.name === name)
    const dataIndex = blockIndex('DATA')
    const ctrlIndex = blockIndex('CTRL')
    const mdatIndices = blocks.map((b, i) => (b.name === 'MDAT' ? i : -1)).filter((i) => i >= 0)
    const agrpIndex = blockIndex('AGRP')
    if (dataIndex < 0 || ctrlIndex < 0 || agrpIndex < 0 || mdatIndices.length !== 1) return baked
    const vbibIndex = blocks.findIndex((b) => b.name === 'MBUF')
    if (vbibIndex < 0) return baked

    const ctrlKv = readKv3(baked.subarray(blocks[ctrlIndex].at, blocks[ctrlIndex].at + blocks[ctrlIndex].size))
    const meshes = list(get(ctrlKv.root, 'embedded_meshes'))
    if (meshes.length !== 1) return baked
    const meshRow = meshes[0]
    const meshVbibIndex = blockIndexAt(ctrlKv, meshRow, 'vbib_block')
    const meshDataIndex = blockIndexAt(ctrlKv, meshRow, 'data_block')
    if (meshVbibIndex < 0 || blocks[meshVbibIndex]?.name !== 'MBUF' || meshDataIndex < 0 || blocks[meshDataIndex]?.name !== 'MDAT') return baked

    const agrp = readAgrp(baked)
    if (!agrp || agrp.length === 0) return baked
    const agrpWorldMatrices = agrpWorldMatricesFor(agrp)
    const agrpByName = new Map<string, number>()
    agrp.forEach((b, i) => { if (b.lower && !agrpByName.has(b.lower)) agrpByName.set(b.lower, i) })

    // Every donor bone maps to the nearest ancestor the hero skeleton has.
    const hostParent = new Map<string, string>()
    const readHostParents = (() => {
      try {
        const kv = readKv3(resourceBlock(host, 'DATA').data)
        const sk = get(kv.root, 'm_modelSkeleton')
        const names = list(get(sk, 'm_boneName')).map(text)
        const parents = list(get(sk, 'm_nParent')).map((n) => Math.trunc(int(kv, n)))
        names.forEach((n, i) => {
          if (!n) return
          const p = parents[i]
          if (p >= 0 && p < names.length) hostParent.set(n.toLowerCase(), names[p].toLowerCase())
        })
      } catch { /* host parent map optional */ }
    })()

    const ancestorOf = new Map<number, string | null>()
    const findAncestor = (index: number, seen = new Set<number>()): string | null => {
      if (ancestorOf.has(index)) return ancestorOf.get(index) ?? null
      const b = agrp[index]
      if (!b || !b.lower || seen.has(index)) return null
      if (hostBones.has(b.lower)) { ancestorOf.set(index, b.lower); return b.lower }
      seen.add(index)
      const p = b.parent
      const found = p >= 0 && p < agrp.length ? findAncestor(p, seen) : null
      ancestorOf.set(index, found)
      return found
    }
    for (let i = 0; i < agrp.length; i++) findAncestor(i)

    // Static skeleton palette: every host bone present in the item, in AGRP order. It is the
    // same list in MDAT's palette and DATA's skeleton so remapping is the identity.
    const palette: StaticBone[] = []
    const paletteIndex = new Map<string, number>()
    for (let i = 0; i < agrp.length; i++) {
      const b = agrp[i]
      if (!b.lower || !hostBones.has(b.lower) || paletteIndex.has(b.lower) || !b.name) continue
      const world = agrpWorldMatrices[i]
      const inv = inverseAffine(world)
      if (!inv) continue
      let parentName = ''
      const hp = hostParent.get(b.lower)
      if (hp && hostBones.has(hp)) parentName = hp
      paletteIndex.set(b.lower, palette.length)
      palette.push({ name: b.name, lower: b.lower, parentName, invBind: inv, world })
    }
    if (palette.length === 0) return baked
    // If a host ancestor was not present in AGRP, add it from the host DATA skeleton.
    for (const b of agrp) {
      if (!b.lower || !hostBones.has(b.lower) || paletteIndex.has(b.lower)) continue
      // (already copied above; kept for clarity)
    }

    const nearestPalette = (boneIndex: number): number => {
      const ancestor = findAncestor(boneIndex)
      return ancestor !== null ? paletteIndex.get(ancestor) ?? -1 : -1
    }

    // Rewrite the mesh palette and DATA skeleton from the original per-mesh remapping table.
    const mdatKv = readKv3(baked.subarray(blocks[meshDataIndex].at, blocks[meshDataIndex].at + blocks[meshDataIndex].size))
    const mdatSkeleton = get(mdatKv.root, 'm_skeleton')
    const mdatBones = get(mdatSkeleton, 'm_bones')
    if (mdatBones?.kind !== 'array' || mdatBones.items.length === 0) return baked
    const originalMeshBones: MeshPaletteBone[] = mdatBones.items.map((node) => {
      if (node.kind !== 'object') return { name: '', lower: '', invBind: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }
      const name = text(get(node, 'm_boneName'))
      return {
        name,
        lower: name.toLowerCase(),
        invBind: list(get(node, 'm_invBindPose')).map((n) => int(mdatKv, n))
      }
    })
    if (originalMeshBones.length === 0) return baked

    const boneMatrixCache = new Map<number, Mat>()
    const skinMatrix = (paletteBone: number): Mat => {
      const cached = boneMatrixCache.get(paletteBone)
      if (cached) return cached
      const mb = originalMeshBones[paletteBone]
      const m = mulMat(agrpByName.has(mb.lower) ? agrpWorldMatrices[agrpByName.get(mb.lower)!] : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], mb.invBind)
      boneMatrixCache.set(paletteBone, m)
      return m
    }

    // Use the donor mesh's original inverse binds for palette bones that already exist there.
    const existingInvBind = new Map<string, Mat>()
    for (const b of originalMeshBones) if (b.lower && !existingInvBind.has(b.lower)) existingInvBind.set(b.lower, b.invBind)
    for (const b of palette) {
      const existing = existingInvBind.get(b.lower)
      if (existing) b.invBind = existing
    }

    // Transform vertices in the MBUF block.
    const raw = Buffer.from(baked.subarray(blocks[meshVbibIndex].at, blocks[meshVbibIndex].at + blocks[meshVbibIndex].size))
    const vbs = readVbib(raw)
    if (!vbs) return baked
    for (const vb of vbs) {
      const posField = vb.fields.find((f) => f.name.toUpperCase() === 'POSITION')
      const normalField = vb.fields.find((f) => f.name.toUpperCase() === 'NORMAL')
      const indexField = vb.fields.find((f) => f.name.toUpperCase() === 'BLENDINDICES')
      const weightField = vb.fields.find((f) => f.name.toUpperCase() === 'BLENDWEIGHT')
      if (!posField || !normalField || !indexField || !weightField) return baked
      if (posField.dxgi !== 6 || (normalField.dxgi !== 28 && normalField.dxgi !== 42) || indexField.dxgi !== 30 || weightField.dxgi !== 28) return baked
      if (posField.offset + 12 > vb.size || normalField.offset + 4 > vb.size || indexField.offset + 4 > vb.size || weightField.offset + 4 > vb.size) return baked
      // Older items can already store the normal as a packed 32-bit frame (dxgi 42); it is
      // rewritten below into the legacy packed frame (dxgi 28) the combiner expects.
      const packedNormal = normalField.dxgi === 42
      for (let n = 0; n < vb.count; n++) {
        const at = vb.dataStart + n * vb.size
        const p = [raw.readFloatLE(at + posField.offset), raw.readFloatLE(at + posField.offset + 4), raw.readFloatLE(at + posField.offset + 8)]
        const nb = at + normalField.offset
        const ib = at + indexField.offset
        const wb = at + weightField.offset
        const frame = packedNormal ? decodePackedFrame(raw, nb) : decodeFrame(raw[nb], raw[nb + 1], raw[nb + 2], raw[nb + 3])
        const idx = [raw[ib], raw[ib + 1], raw[ib + 2], raw[ib + 3]]
        const weights = [raw[wb], raw[wb + 1], raw[wb + 2], raw[wb + 3]].map((x) => x / 255)

        const outPos = [0, 0, 0]
        const outNormal = [0, 0, 0]
        const outTangent = [0, 0, 0]
        const byPalette = new Map<number, number>()
        let total = 0
        for (let k = 0; k < 4; k++) {
          const w = weights[k]
          if (!(w > 1e-5)) continue
          const bone = originalMeshBones[idx[k]]
          if (!bone) continue
          const m = skinMatrix(idx[k])
          const pp = applyMat(m, p)
          const nn = applyDir(m, frame.normal)
          const tt = applyDir(m, frame.tangent)
          for (let j = 0; j < 3; j++) {
            outPos[j] += pp[j] * w
            outNormal[j] += nn[j] * w
            outTangent[j] += tt[j] * w
          }
          const agrpAt = agrpByName.get(bone.lower)
          const mapped = agrpAt !== undefined ? nearestPalette(agrpAt) : -1
          if (mapped >= 0) {
            byPalette.set(mapped, (byPalette.get(mapped) ?? 0) + w)
            total += w
          }
        }
        if (!(total > 0)) {
          const fallback = paletteIndex.get('root') ?? 0
          byPalette.set(fallback, 1)
          total = 1
        }
        const top = [...byPalette.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
        const weightSum = top.reduce((s, [, w]) => s + w, 0) || 1
        const outIdx = [0, 0, 0, 0]
        const outW = [0, 0, 0, 0]
        let placed = 0
        for (let k = 0; k < top.length; k++) {
          outIdx[k] = top[k][0]
          outW[k] = Math.round((top[k][1] / weightSum) * 255)
          placed += outW[k]
        }
        if (placed !== 255 && top.length > 0) outW[0] = Math.max(0, Math.min(255, outW[0] + 255 - placed))
        for (let k = 0; k < 4; k++) {
          raw[ib + k] = outIdx[k]
          raw[wb + k] = outW[k]
        }
        raw.writeFloatLE(finite(outPos[0], p[0]), at + posField.offset)
        raw.writeFloatLE(finite(outPos[1], p[1]), at + posField.offset + 4)
        raw.writeFloatLE(finite(outPos[2], p[2]), at + posField.offset + 8)
        const enc = encodeFrame(normalize(outNormal), normalize(outTangent), frame.left)
        raw[nb] = enc[0]; raw[nb + 1] = enc[1]; raw[nb + 2] = enc[2]; raw[nb + 3] = enc[3]
      }
      if (packedNormal) raw.writeUInt32LE(28, normalField.formatAt)
    }

    // New MDAT skeleton: static palette entries only, in the same order as DATA's skeleton.
    const templateBone = mdatBones.items.find((x): x is Obj => x.kind === 'object')
    if (!templateBone) return baked
    const originalByName = new Map<string, Obj>()
    for (const node of mdatBones.items) {
      if (node.kind !== 'object') continue
      const nm = text(get(node, 'm_boneName')).toLowerCase()
      if (nm && !originalByName.has(nm)) originalByName.set(nm, node)
    }
    const newMeshBones: Kv3Node[] = palette.map((b) => {
      const src = originalByName.get(b.lower) ?? templateBone
      const copied = detached(mdatKv, src) as Obj
      copied.members.set('m_boneName', cloneString(b.name))
      copied.members.set('m_parentName', cloneString(b.parentName ? (agrp.find((x) => x.lower === b.parentName)?.name ?? '') : ''))
      const invTemplate = array(get(src, 'm_invBindPose'))
      copied.members.set('m_invBindPose', numArray(mdatKv, invTemplate, b.invBind, true))
      return copied
    })
    ;(mdatBones as Arr).items = newMeshBones
    const boneParents = get(mdatSkeleton, 'm_boneParents')
    if (boneParents?.kind === 'array') boneParents.items = []

    // Rewrite DATA's model skeleton to the same static palette.
    const dataKv = readKv3(baked.subarray(blocks[dataIndex].at, blocks[dataIndex].at + blocks[dataIndex].size))
    const dataRoot = dataKv.root
    if (dataRoot.kind !== 'object') return baked
    const dataSkeleton = get(dataRoot, 'm_modelSkeleton')
    if (dataSkeleton?.kind !== 'object') return baked
    const dataNames = list(get(dataSkeleton, 'm_boneName')).map(text)
    const dataIndexByName = new Map<string, number>()
    dataNames.forEach((n, i) => { const l = n.toLowerCase(); if (l && !dataIndexByName.has(l)) dataIndexByName.set(l, i) })
    const pickDataBone = (b: StaticBone): number => dataIndexByName.get(b.lower) ?? dataIndexByName.get('root') ?? 0
    const parentIndexOf = (b: StaticBone): number => {
      let p = b.parentName
      const seen = new Set<string>()
      while (p && !seen.has(p)) {
        seen.add(p)
        const at = paletteIndex.get(p)
        if (at !== undefined) return at
        p = hostParent.get(p) ?? ''
      }
      return -1
    }
    for (const [field, value] of [...(dataSkeleton as Obj).members]) {
      if (value.kind !== 'array') continue
      if (field === 'm_nParent') {
        ;(dataSkeleton as Obj).members.set(field, numArray(dataKv, value, palette.map(parentIndexOf), false))
        continue
      }
      const replaced = palette.map((b) => {
        const node = value.items[pickDataBone(b)]
        if (!node) return numberOfType(field === 'm_bonePosParent' || field === 'm_boneRotParent' || field === 'm_boneScaleParent' ? 5 : 11, 0)
        return detached(dataKv, node)
      })
      ;(dataSkeleton as Obj).members.set(field, { ...value, items: replaced })
    }
    // The remapping table maps the single mesh's palette onto the same DATA skeleton indices.
    const oldTable = get(dataRoot, 'm_remappingTable')
    const oldStarts = get(dataRoot, 'm_remappingTableStarts')
    if (oldTable?.kind === 'array') {
      ;(dataRoot as Obj).members.set('m_remappingTable', numArray(dataKv, oldTable, palette.map((_, i) => i), false))
    }
    if (oldStarts?.kind === 'array') {
      ;(dataRoot as Obj).members.set('m_remappingTableStarts', numArray(dataKv, oldStarts, [0], false))
    }

    // Attachments may name unique bones; point them at the static ancestor instead.
    const attachments = get(mdatKv.root, 'm_attachments')
    if (attachments?.kind === 'array') {
      for (const att of attachments.items) {
        const value = get(att, 'value')
        const names = get(value, 'm_influenceNames')
        if (names?.kind !== 'array') continue
        const rotations = get(value, 'm_vInfluenceRotations')
        const offsets = get(value, 'm_vInfluenceOffsets')
        const changedSlots = new Set<number>()
        names.items = names.items.map((n, slot) => {
          const lower = text(n).toLowerCase()
          const agrpAt = agrpByName.get(lower)
          if (agrpAt === undefined) return n
          const pal = nearestPalette(agrpAt)
          if (pal < 0) return n
          if (palette[pal].lower === lower) return n
          // Preserve the attachment's world transform at the baked pose: the influence moves from
          // the stripped unique bone to the host ancestor, with offset/rotation rebased into that
          // ancestor's local frame. Jetpack nozzles, hanging chains and ambient FX stay in place.
          try {
            const off = readNumbers(mdatKv, offsets?.kind === 'array' ? offsets.items[slot] : undefined) ?? [0, 0, 0]
            const rot = readNumbers(mdatKv, rotations?.kind === 'array' ? rotations.items[slot] : undefined) ?? [0, 0, 0, 1]
            const desired = mulMat(agrpWorldMatrices[agrpAt], localMatrix(off, rot, 1))
            const ancestorInverse = inverseAffine(palette[pal].world) ?? palette[pal].invBind
            const local = mulMat(ancestorInverse, desired)
            const newOff = [local[3], local[7], local[11]]
            const newRot = quatFromMatrix(local)
            if (offsets?.kind !== 'array' || rotations?.kind !== 'array'
              || !replaceNumbers(offsets.items[slot], newOff) || !replaceNumbers(rotations.items[slot], newRot)) return n
          } catch {
            return n
          }
          changedSlots.add(slot)
          return cloneString(palette[pal].name)
        })
        if (changedSlots.size === 0) continue
      }
    }

    let out = replaceBlockAt(baked, meshVbibIndex, raw)
    out = replaceBlockAt(out, mdatIndices[0], writeKv3(mdatKv))
    out = replaceBlockAt(out, dataIndex, writeKv3(dataKv))
    out = stripAnimationBlocks(out, ctrlKv)
    return out
  } catch {
    return baked
  }
}

/** Static bake for older MDAT/MBUF wearables with several embedded LOD meshes. */
function staticWearableMultiMesh(model: Buffer, host: Buffer | null, preserveRestPose = false): Buffer {
  if (!host) return model
  const hostBones = modelBoneNames(host)
  if (hostBones.size === 0) return model
  let baked: Buffer = model
  if (!preserveRestPose) {
    try {
      baked = bakeIdlePose(model, hostBones)
    } catch {
      baked = model
    }
  }
  const bakedBones = modelBoneNames(baked)
  const unique = [...bakedBones].filter((name) => !hostBones.has(name))
  if (unique.length === 0) return model
  try {
    const blocks = resourceBlocks(baked)
    const dataIndex = blocks.findIndex((b) => b.name === 'DATA')
    const ctrlIndex = blocks.findIndex((b) => b.name === 'CTRL')
    const agrpIndex = blocks.findIndex((b) => b.name === 'AGRP')
    if (dataIndex < 0 || ctrlIndex < 0 || agrpIndex < 0) return baked
    const ctrlKv = readKv3(baked.subarray(blocks[ctrlIndex].at, blocks[ctrlIndex].at + blocks[ctrlIndex].size))
    const meshes = list(get(ctrlKv.root, 'embedded_meshes'))
    if (meshes.length < 2) return baked
    const meshInfos = meshes.map((row) => ({
      meshDataIndex: blockIndexAt(ctrlKv, row, 'data_block'),
      meshVbibIndex: blockIndexAt(ctrlKv, row, 'vbib_block')
    }))
    if (!meshInfos.every((m) => m.meshDataIndex >= 0 && m.meshVbibIndex >= 0
      && blocks[m.meshDataIndex]?.name === 'MDAT' && blocks[m.meshVbibIndex]?.name === 'MBUF')) return baked

    const agrp = readAgrp(baked)
    if (!agrp || agrp.length === 0) return baked
    const agrpWorldMatrices = agrpWorldMatricesFor(agrp)
    const agrpByName = new Map<string, number>()
    agrp.forEach((b, i) => { if (b.lower && !agrpByName.has(b.lower)) agrpByName.set(b.lower, i) })

    const hostParent = new Map<string, string>()
    try {
      const kv = readKv3(resourceBlock(host, 'DATA').data)
      const sk = get(kv.root, 'm_modelSkeleton')
      const names = list(get(sk, 'm_boneName')).map(text)
      const parents = list(get(sk, 'm_nParent')).map((n) => Math.trunc(int(kv, n)))
      names.forEach((n, i) => {
        if (!n) return
        const p = parents[i]
        if (p >= 0 && p < names.length) hostParent.set(n.toLowerCase(), names[p].toLowerCase())
      })
    } catch { /* optional */ }

    const ancestorOf = new Map<number, string | null>()
    const findAncestor = (index: number, seen = new Set<number>()): string | null => {
      if (ancestorOf.has(index)) return ancestorOf.get(index) ?? null
      const b = agrp[index]
      if (!b || !b.lower || seen.has(index)) return null
      if (hostBones.has(b.lower)) { ancestorOf.set(index, b.lower); return b.lower }
      seen.add(index)
      const p = b.parent
      const found = p >= 0 && p < agrp.length ? findAncestor(p, seen) : null
      ancestorOf.set(index, found)
      return found
    }
    for (let i = 0; i < agrp.length; i++) findAncestor(i)

    const palette: StaticBone[] = []
    const paletteIndex = new Map<string, number>()
    for (let i = 0; i < agrp.length; i++) {
      const b = agrp[i]
      if (!b.lower || !hostBones.has(b.lower) || paletteIndex.has(b.lower) || !b.name) continue
      const world = agrpWorldMatrices[i]
      const inv = inverseAffine(world)
      if (!inv) continue
      let parentName = ''
      const hp = hostParent.get(b.lower)
      if (hp && hostBones.has(hp)) parentName = hp
      paletteIndex.set(b.lower, palette.length)
      palette.push({ name: b.name, lower: b.lower, parentName, invBind: inv, world })
    }
    if (palette.length === 0) return baked
    const nearestPalette = (boneIndex: number): number => {
      const ancestor = findAncestor(boneIndex)
      return ancestor !== null ? paletteIndex.get(ancestor) ?? -1 : -1
    }

    const parsed = meshInfos.map((info, meshIndex) => {
      const mdatKv = readKv3(baked.subarray(blocks[info.meshDataIndex].at, blocks[info.meshDataIndex].at + blocks[info.meshDataIndex].size))
      const mdatSkeleton = get(mdatKv.root, 'm_skeleton')
      const mdatBones = get(mdatSkeleton, 'm_bones')
      if (mdatBones?.kind !== 'array' || mdatBones.items.length === 0) return null
      const originalMeshBones: MeshPaletteBone[] = mdatBones.items.map((node) => {
        if (node.kind !== 'object') return { name: '', lower: '', invBind: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }
        const name = text(get(node, 'm_boneName'))
        return {
          name,
          lower: name.toLowerCase(),
          invBind: list(get(node, 'm_invBindPose')).map((n) => int(mdatKv, n))
        }
      })
      if (originalMeshBones.length === 0) return null
      return { ...info, meshIndex, mdatKv, mdatSkeleton, mdatBones, originalMeshBones }
    })
    if (parsed.some((p) => p === null)) return baked
    const parts = parsed as Array<NonNullable<(typeof parsed)[number]>>

    const existingInvBind = new Map<string, Mat>()
    for (const pm of parts) {
      for (const b of pm.originalMeshBones) if (b.lower && !existingInvBind.has(b.lower)) existingInvBind.set(b.lower, b.invBind)
    }
    for (const b of palette) {
      const existing = existingInvBind.get(b.lower)
      if (existing) b.invBind = existing
    }

    const changedVbib = new Map<number, Buffer>()
    for (const pm of parts) {
      const raw = Buffer.from(baked.subarray(blocks[pm.meshVbibIndex].at, blocks[pm.meshVbibIndex].at + blocks[pm.meshVbibIndex].size))
      const vbs = readVbib(raw)
      if (!vbs) return baked
      const boneMatrixCache = new Map<number, Mat>()
      const skinMatrix = (paletteBone: number): Mat => {
        const cached = boneMatrixCache.get(paletteBone)
        if (cached) return cached
        const mb = pm.originalMeshBones[paletteBone]
        const m = mulMat(agrpByName.has(mb.lower) ? agrpWorldMatrices[agrpByName.get(mb.lower)!] : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], mb.invBind)
        boneMatrixCache.set(paletteBone, m)
        return m
      }
      for (const vb of vbs) {
        const posField = vb.fields.find((f) => f.name.toUpperCase() === 'POSITION')
        const normalField = vb.fields.find((f) => f.name.toUpperCase() === 'NORMAL')
        const indexField = vb.fields.find((f) => f.name.toUpperCase() === 'BLENDINDICES')
        const weightField = vb.fields.find((f) => f.name.toUpperCase() === 'BLENDWEIGHT')
        if (!posField || !normalField || !indexField || !weightField) return baked
        if (posField.dxgi !== 6 || (normalField.dxgi !== 28 && normalField.dxgi !== 42) || indexField.dxgi !== 30 || weightField.dxgi !== 28) return baked
        if (posField.offset + 12 > vb.size || normalField.offset + 4 > vb.size || indexField.offset + 4 > vb.size || weightField.offset + 4 > vb.size) return baked
        // Packed modern normal frames (dxgi 42) are rewritten below as legacy frames (dxgi 28).
        const packedNormal = normalField.dxgi === 42
        for (let n = 0; n < vb.count; n++) {
          const at = vb.dataStart + n * vb.size
          const p = [raw.readFloatLE(at + posField.offset), raw.readFloatLE(at + posField.offset + 4), raw.readFloatLE(at + posField.offset + 8)]
          const nb = at + normalField.offset
          const ib = at + indexField.offset
          const wb = at + weightField.offset
          const frame = packedNormal ? decodePackedFrame(raw, nb) : decodeFrame(raw[nb], raw[nb + 1], raw[nb + 2], raw[nb + 3])
          const idx = [raw[ib], raw[ib + 1], raw[ib + 2], raw[ib + 3]]
          const weights = [raw[wb], raw[wb + 1], raw[wb + 2], raw[wb + 3]].map((x) => x / 255)
          const outPos = [0, 0, 0]
          const outNormal = [0, 0, 0]
          const outTangent = [0, 0, 0]
          const byPalette = new Map<number, number>()
          let total = 0
          for (let k = 0; k < 4; k++) {
            const w = weights[k]
            if (!(w > 1e-5)) continue
            const bone = pm.originalMeshBones[idx[k]]
            if (!bone) continue
            const m = skinMatrix(idx[k])
            const pp = applyMat(m, p)
            const nn = applyDir(m, frame.normal)
            const tt = applyDir(m, frame.tangent)
            for (let j = 0; j < 3; j++) {
              outPos[j] += pp[j] * w
              outNormal[j] += nn[j] * w
              outTangent[j] += tt[j] * w
            }
            const agrpAt = agrpByName.get(bone.lower)
            const mapped = agrpAt !== undefined ? nearestPalette(agrpAt) : -1
            if (mapped >= 0) {
              byPalette.set(mapped, (byPalette.get(mapped) ?? 0) + w)
              total += w
            }
          }
          if (!(total > 0)) {
            const fallback = paletteIndex.get('root') ?? 0
            byPalette.set(fallback, 1)
            total = 1
          }
          const top = [...byPalette.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
          const weightSum = top.reduce((s, [, w]) => s + w, 0) || 1
          const outIdx = [0, 0, 0, 0]
          const outW = [0, 0, 0, 0]
          let placed = 0
          for (let k = 0; k < top.length; k++) {
            outIdx[k] = top[k][0]
            outW[k] = Math.round((top[k][1] / weightSum) * 255)
            placed += outW[k]
          }
          if (placed !== 255 && top.length > 0) outW[0] = Math.max(0, Math.min(255, outW[0] + 255 - placed))
          for (let k = 0; k < 4; k++) {
            raw[ib + k] = outIdx[k]
            raw[wb + k] = outW[k]
          }
          raw.writeFloatLE(finite(outPos[0], p[0]), at + posField.offset)
          raw.writeFloatLE(finite(outPos[1], p[1]), at + posField.offset + 4)
          raw.writeFloatLE(finite(outPos[2], p[2]), at + posField.offset + 8)
          const enc = encodeFrame(normalize(outNormal), normalize(outTangent), frame.left)
          raw[nb] = enc[0]; raw[nb + 1] = enc[1]; raw[nb + 2] = enc[2]; raw[nb + 3] = enc[3]
        }
        if (packedNormal) raw.writeUInt32LE(28, normalField.formatAt)
      }
      changedVbib.set(pm.meshVbibIndex, raw)
    }

    const changedMdat = new Map<number, Buffer>()
    for (const pm of parts) {
      const templateBone = pm.mdatBones.items.find((x) => x.kind === 'object')
      if (!templateBone) return baked
      const originalByName = new Map<string, Obj>()
      for (const node of pm.mdatBones.items) {
        if (node.kind !== 'object') continue
        const nm = text(get(node, 'm_boneName')).toLowerCase()
        if (nm && !originalByName.has(nm)) originalByName.set(nm, node)
      }
      const newMeshBones: Kv3Node[] = palette.map((b) => {
        const src = originalByName.get(b.lower) ?? templateBone
        const copied = detached(pm.mdatKv, src) as Obj
        copied.members.set('m_boneName', cloneString(b.name))
        copied.members.set('m_parentName', cloneString(b.parentName ? (agrp.find((x) => x.lower === b.parentName)?.name ?? '') : ''))
        const invTemplate = array(get(src, 'm_invBindPose'))
        copied.members.set('m_invBindPose', numArray(pm.mdatKv, invTemplate, b.invBind, true))
        return copied
      })
      ;(pm.mdatBones as Arr).items = newMeshBones
      const boneParents = get(pm.mdatSkeleton, 'm_boneParents')
      if (boneParents?.kind === 'array') boneParents.items = []
      const attachments = get(pm.mdatKv.root, 'm_attachments')
      if (attachments?.kind === 'array') {
        for (const att of attachments.items) {
          const value = get(att, 'value')
          const names = get(value, 'm_influenceNames')
          if (names?.kind !== 'array') continue
          const rotations = get(value, 'm_vInfluenceRotations')
          const offsets = get(value, 'm_vInfluenceOffsets')
          names.items = names.items.map((n, slot) => {
            const lower = text(n).toLowerCase()
            const agrpAt = agrpByName.get(lower)
            if (agrpAt === undefined) return n
            const pal = nearestPalette(agrpAt)
            if (pal < 0) return n
            if (palette[pal].lower === lower) return n
            try {
              const off = readNumbers(pm.mdatKv, offsets?.kind === 'array' ? offsets.items[slot] : undefined) ?? [0, 0, 0]
              const rot = readNumbers(pm.mdatKv, rotations?.kind === 'array' ? rotations.items[slot] : undefined) ?? [0, 0, 0, 1]
              const desired = mulMat(agrpWorldMatrices[agrpAt], localMatrix(off, rot, 1))
              const ancestorInverse = inverseAffine(palette[pal].world) ?? palette[pal].invBind
              const local = mulMat(ancestorInverse, desired)
              const newOff = [local[3], local[7], local[11]]
              const newRot = quatFromMatrix(local)
              if (offsets?.kind !== 'array' || rotations?.kind !== 'array'
                || !replaceNumbers(offsets.items[slot], newOff) || !replaceNumbers(rotations.items[slot], newRot)) return n
            } catch {
              return n
            }
            return cloneString(palette[pal].name)
          })
        }
      }
      changedMdat.set(pm.meshDataIndex, writeKv3(pm.mdatKv))
    }

    const dataKv = readKv3(baked.subarray(blocks[dataIndex].at, blocks[dataIndex].at + blocks[dataIndex].size))
    const dataRoot = dataKv.root
    if (dataRoot.kind !== 'object') return baked
    const dataSkeleton = get(dataRoot, 'm_modelSkeleton')
    if (dataSkeleton?.kind !== 'object') return baked
    const dataNames = list(get(dataSkeleton, 'm_boneName')).map(text)
    const dataIndexByName = new Map<string, number>()
    dataNames.forEach((n, i) => { const l = n.toLowerCase(); if (l && !dataIndexByName.has(l)) dataIndexByName.set(l, i) })
    const pickDataBone = (b: StaticBone): number => dataIndexByName.get(b.lower) ?? dataIndexByName.get('root') ?? 0
    const parentIndexOf = (b: StaticBone): number => {
      let p = b.parentName
      const seen = new Set<string>()
      while (p && !seen.has(p)) {
        seen.add(p)
        const at = paletteIndex.get(p)
        if (at !== undefined) return at
        p = hostParent.get(p) ?? ''
      }
      return -1
    }
    for (const [field, value] of [...(dataSkeleton as Obj).members]) {
      if (value.kind !== 'array') continue
      if (field === 'm_nParent') {
        ;(dataSkeleton as Obj).members.set(field, numArray(dataKv, value, palette.map(parentIndexOf), false))
        continue
      }
      const replaced = palette.map((b) => {
        const node = value.items[pickDataBone(b)]
        if (!node) return numberOfType(field === 'm_bonePosParent' || field === 'm_boneRotParent' || field === 'm_boneScaleParent' ? 5 : 11, 0)
        return detached(dataKv, node)
      })
      ;(dataSkeleton as Obj).members.set(field, { ...value, items: replaced })
    }
    const oldTable = get(dataRoot, 'm_remappingTable')
    const oldStarts = get(dataRoot, 'm_remappingTableStarts')
    if (oldTable?.kind === 'array') {
      const identity: number[] = []
      for (let m = 0; m < parts.length; m++) for (let i = 0; i < palette.length; i++) identity.push(i)
      ;(dataRoot as Obj).members.set('m_remappingTable', numArray(dataKv, oldTable, identity, false))
    }
    if (oldStarts?.kind === 'array') {
      const starts = parts.map((_, i) => i * palette.length)
      ;(dataRoot as Obj).members.set('m_remappingTableStarts', numArray(dataKv, oldStarts, starts, false))
    }

    let out = baked
    for (const [idx, data] of changedVbib) out = replaceBlockAt(out, idx, data)
    for (const [idx, data] of changedMdat) out = replaceBlockAt(out, idx, data)
    out = replaceBlockAt(out, dataIndex, writeKv3(dataKv))
    out = stripAnimationBlocks(out, ctrlKv)
    return out
  } catch {
    return baked
  }
}

/**
 * Adds an AGRP animation skeleton built from the model's DATA skeleton when the model has none.
 * Some modern-layout items (Lion's Tyrian Mulctant Pall cape) ship MVTX/MIDX + DATA only; after
 * modernStaticWearableForHost turns them into a legacy static mesh, this rest-pose AGRP (parent
 * indices and local bone transforms copied from DATA) lets staticWearableForHost bake the mesh
 * onto the hero body bones like any other wearable.
 */
export function withAgrpFromDataSkeleton(model: Buffer): Buffer {
  try {
    if (!resourceBlocks(model).some((b) => b.name === 'DATA')) return model
    if (resourceBlocks(model).some((b) => b.name === 'AGRP')) return model
    const dataKv = readKv3(resourceBlock(model, 'DATA').data)
    if (dataKv.root.kind !== 'object') return model
    const sk = get(dataKv.root, 'm_modelSkeleton')
    if (sk?.kind !== 'object') return model
    const names = list(get(sk, 'm_boneName'))
    const parents = list(get(sk, 'm_nParent'))
    const positions = list(get(sk, 'm_bonePosParent'))
    const rotations = list(get(sk, 'm_boneRotParent'))
    const scales = list(get(sk, 'm_boneScaleParent'))
    if (names.length === 0 || parents.length !== names.length || positions.length !== names.length
      || rotations.length !== names.length || scales.length !== names.length) return model
    const parentLike = parents.find((n): n is Num => n.kind === 'number')
    if (!parentLike) return model
    const bones: Kv3Node[] = names.map((nameNode, i) => {
      const members = new Map<string, Kv3Node>()
      members.set('m_name', { kind: 'string', value: nameNode.kind === 'string' ? nameNode.value : '' })
      members.set('m_parent', numberLike(parentLike, Math.trunc(int(dataKv, parents[i]))))
      members.set('m_pos', detached(dataKv, positions[i]))
      members.set('m_quat', detached(dataKv, rotations[i]))
      members.set('m_scale', detached(dataKv, scales[i]))
      return { kind: 'object', members }
    })
    const key: Kv3Node = {
      kind: 'object',
      members: new Map<string, Kv3Node>([
        ['m_name', { kind: 'string', value: '' }],
        ['m_boneArray', { kind: 'array', items: bones }]
      ])
    }
    const root: Kv3Node = { kind: 'object', members: new Map<string, Kv3Node>([['m_decodeKey', key]]) }
    return addResourceBlock(model, 'AGRP', writeKv3({ ...dataKv, root }))
  } catch {
    return model
  }
}

/**
 * Decodes one legacy MBUF block whose vertex/index buffers are Meshopt-compressed into the
 * plain layout staticWearableForHost works with. Returns null for already plain blocks.
 */
function decompressLegacyMbuf(raw: Buffer): Buffer | null {
  try {
    if (raw.length < 16) return null
    const u32 = (at: number) => raw.readUInt32LE(at)
    const vbAt = u32(0)
    const vbCount = u32(4)
    const ibAt = 8 + u32(8)
    const ibCount = u32(12)
    if (vbCount <= 0 || vbAt + vbCount * 24 > raw.length || ibAt + ibCount * 24 > raw.length) return null
    let compressed = false
    const vertices: LegacyVertexBuffer[] = []
    for (let i = 0; i < vbCount; i++) {
      const at = vbAt + i * 24
      const count = u32(at)
      const size = u32(at + 4) & 0x3ffffff
      const fieldsAt = at + 8 + u32(at + 8)
      const fieldCount = u32(at + 12)
      const dataStart = at + 16 + u32(at + 16)
      const dataLen = u32(at + 20)
      if (!count || !size || fieldsAt + fieldCount * 56 > raw.length || dataStart + dataLen > raw.length) return null
      const fields: LegacyVertexBuffer['fields'] = []
      for (let k = 0; k < fieldCount; k++) {
        const fa = fieldsAt + k * 56
        fields.push({
          name: raw.toString('latin1', fa, fa + 32).replace(/\0.*$/, ''),
          semanticIndex: u32(fa + 32),
          format: u32(fa + 36),
          offset: u32(fa + 40)
        })
      }
      let data: Buffer
      if (dataLen === count * size) {
        data = Buffer.from(raw.subarray(dataStart, dataStart + dataLen))
      } else {
        compressed = true
        data = Buffer.alloc(count * size)
        MeshoptDecoder.decodeVertexBuffer(data, count, size, raw.subarray(dataStart, dataStart + dataLen))
      }
      vertices.push({ count, stride: size, fields, data })
    }
    const indices: LegacyIndexBuffer[] = []
    for (let i = 0; i < ibCount; i++) {
      const at = ibAt + i * 24
      const count = u32(at)
      const width = u32(at + 4)
      const dataStart = at + 16 + u32(at + 16)
      const dataLen = u32(at + 20)
      if (count <= 0 || (width !== 2 && width !== 4) || dataStart + dataLen > raw.length) return null
      let data: Buffer
      if (dataLen === count * width) {
        data = Buffer.from(raw.subarray(dataStart, dataStart + dataLen))
      } else {
        compressed = true
        data = Buffer.alloc(count * width)
        try {
          MeshoptDecoder.decodeIndexBuffer(data, count, width, raw.subarray(dataStart, dataStart + dataLen))
        } catch {
          try {
            MeshoptDecoder.decodeIndexSequence(data, count, width, raw.subarray(dataStart, dataStart + dataLen))
          } catch {
            return null
          }
        }
      }
      indices.push({ count, width, data })
    }
    if (!compressed) return null
    const limit = vertices[0]?.count ?? 0
    for (const ib of indices) {
      for (let k = 0; k < ib.count; k++) {
        const v = ib.width === 2 ? ib.data.readUInt16LE(k * 2) : ib.data.readUInt32LE(k * 4)
        if (v >= limit) return null
      }
    }
    return legacyMbuf(vertices, indices)
  } catch {
    return null
  }
}

/** Replaces compressed legacy MBUF blocks referenced by CTRL with plain decoded ones. */
function decompressLegacyMbufs(model: Buffer): Buffer {
  try {
    const blocks = resourceBlocks(model)
    const ctrlIndex = blocks.findIndex((b) => b.name === 'CTRL')
    if (ctrlIndex < 0) return model
    const ctrlKv = readKv3(model.subarray(blocks[ctrlIndex].at, blocks[ctrlIndex].at + blocks[ctrlIndex].size))
    const rows = list(get(ctrlKv.root, 'embedded_meshes'))
    let out = model
    const done = new Set<number>()
    for (const row of rows) {
      const vbibIndex = blockIndexAt(ctrlKv, row, 'vbib_block')
      if (vbibIndex < 0 || done.has(vbibIndex)) continue
      const block = resourceBlocks(out)[vbibIndex]
      if (!block || block.name !== 'MBUF') continue
      const rebuilt = decompressLegacyMbuf(out.subarray(block.at, block.at + block.size))
      if (!rebuilt) continue
      done.add(vbibIndex)
      out = replaceBlockAt(out, vbibIndex, rebuilt)
    }
    return out
  } catch {
    return model
  }
}

/**
 * Static-bakes a wearable onto hero body bones; supports one or several legacy MDAT/MBUF meshes.
 */
export function staticWearableForHost(
  model: Buffer,
  host: Buffer | null,
  options: { preserveRestPose?: boolean; allowMultipleMeshes?: boolean } = {}
): Buffer {
  if (!host) return model
  try {
    model = decompressLegacyMbufs(model)
  } catch { /* uncompressed or unreadable buffers stay as they are */ }
  try {
    const blocks = resourceBlocks(model)
    const ctrlBlock = blocks.find((b) => b.name === 'CTRL')
    if (ctrlBlock) {
      const ctrlKv = readKv3(model.subarray(ctrlBlock.at, ctrlBlock.at + ctrlBlock.size))
      const rows = list(get(ctrlKv.root, 'embedded_meshes'))
      if (options.allowMultipleMeshes && rows.length > 1
        && rows.every((row) => get(row, 'data_block')?.kind === 'number' && get(row, 'vbib_block')?.kind === 'number')) {
        return staticWearableMultiMesh(model, host, options.preserveRestPose ?? false)
      }
    }
  } catch { /* fall through to single-mesh path */ }
  return staticWearableSingleMesh(model, host, options.preserveRestPose ?? false)
}

function agrpWorldMatricesFor(bones: AgrpBone[]): Mat[] {
  return agrpWorld(bones)
}

/** Meshopt decoder is async-initialised once; await before converting modern-layout wearables. */
export async function prepareModernWearableCodec(): Promise<void> {
  await MeshoptDecoder.ready
}

function truthField(node: Kv3Node | undefined): boolean {
  if (!node) return false
  if (node.kind === 'other') return node.type === 13 || (node.type === 2 && node.value === 1)
  if (node.kind === 'number') return node.type === 16 || node.type === 18 || node.type === 27
  return false
}

interface LegacyVertexBuffer {
  count: number
  stride: number
  fields: Array<{ name: string; semanticIndex: number; format: number; offset: number }>
  data: Buffer
}

interface LegacyIndexBuffer {
  count: number
  width: number
  data: Buffer
}

function legacyMbuf(vertices: LegacyVertexBuffer[], indices: LegacyIndexBuffer[]): Buffer {
  const VB_AT = 16
  const vbEntriesEnd = VB_AT + vertices.length * 24
  const fieldsAt = vbEntriesEnd
  const fieldsSize = vertices.reduce((sum, vb) => sum + vb.fields.length * 56, 0)
  const vbDataAt = fieldsAt + fieldsSize
  const vbDataSize = vertices.reduce((sum, vb) => sum + vb.data.length, 0)
  const IB_AT = vbDataAt + vbDataSize
  const ibDataAt = IB_AT + indices.length * 24
  const ibDataSize = indices.reduce((sum, ib) => sum + ib.data.length, 0)
  const mbuf = Buffer.alloc(ibDataAt + ibDataSize)
  mbuf.writeUInt32LE(VB_AT, 0)
  mbuf.writeUInt32LE(vertices.length, 4)
  mbuf.writeUInt32LE(IB_AT - 8, 8)
  mbuf.writeUInt32LE(indices.length, 12)
  let fieldCursor = fieldsAt
  let vbDataCursor = vbDataAt
  vertices.forEach((vb, i) => {
    const at = VB_AT + i * 24
    mbuf.writeUInt32LE(vb.count, at)
    mbuf.writeUInt32LE(vb.stride, at + 4)
    mbuf.writeUInt32LE(fieldCursor - (at + 8), at + 8)
    mbuf.writeUInt32LE(vb.fields.length, at + 12)
    mbuf.writeUInt32LE(vbDataCursor - (at + 16), at + 16)
    mbuf.writeUInt32LE(vb.data.length, at + 20)
    for (const f of vb.fields) {
      mbuf.write(f.name.slice(0, 31), fieldCursor, 'ascii')
      mbuf.writeUInt32LE(f.semanticIndex, fieldCursor + 32)
      mbuf.writeUInt32LE(f.format, fieldCursor + 36)
      mbuf.writeUInt32LE(f.offset, fieldCursor + 40)
      fieldCursor += 56
    }
    vb.data.copy(mbuf, vbDataCursor)
    vbDataCursor += vb.data.length
  })
  let ibDataCursor = ibDataAt
  indices.forEach((ib, i) => {
    const at = IB_AT + i * 24
    mbuf.writeUInt32LE(ib.count, at)
    mbuf.writeUInt32LE(ib.width, at + 4)
    mbuf.writeUInt32LE(ibDataCursor - (at + 16), at + 16)
    mbuf.writeUInt32LE(ib.data.length, at + 20)
    ib.data.copy(mbuf, ibDataCursor)
    ibDataCursor += ib.data.length
  })
  return mbuf
}

/**
 * A modern MVTX/MIDX wearable rebuilt as an old-layout static model with MDAT/MBUF rows, keeping
 * its own DATA skeleton (baked to the idle pose) and vertex weights. Stock wearable slot paths
 * are combined by the game's older combiner, which expects MDAT/MBUF rows; a modern submesh put
 * there is skinned with scrambled bones (QoP's 2022 immortal frock wrapped around the body).
 * Material references and mesh draw calls are kept; animation/physics blocks are dropped.
 */
function decodePackedFrame(data: Buffer, at: number): { normal: number[]; tangent: number[]; left: boolean } {
  const value = data.readUInt32LE(at)
  const left = (value & 1) !== 0
  const turn = (value >>> 1) & 0x7ff
  const qx = (value >>> 12) & 0x3ff
  const qy = (value >>> 22) & 0x3ff
  const back = (q: number): number => (q / 1023) * 2 - 1
  const x = back(qx)
  const y = back(qy)
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  let nx: number, ny: number, nz: number
  if (ax + ay <= 1) {
    nx = x; ny = y; nz = 1 - ax - ay
  } else {
    const sx = x < 0 ? -1 : 1
    const sy = y < 0 ? -1 : 1
    nx = (1 - ay) * sx
    ny = (1 - ax) * sy
    nz = -(ax + ay - 1)
  }
  const nl = Math.hypot(nx, ny, nz) || 1
  const normal = [nx / nl, ny / nl, nz / nl]
  const side = normal[2] >= 0 ? 1 : -1
  const r = 1 / (side + normal[2])
  const axis = [
    1 - side * normal[0] * normal[0] * r,
    -side * normal[0] * normal[1] * r,
    -side * normal[0]
  ]
  const across = [
    normal[1] * axis[2] - normal[2] * axis[1],
    normal[2] * axis[0] - normal[0] * axis[2],
    normal[0] * axis[1] - normal[1] * axis[0]
  ]
  const angle = (turn / 2047) * Math.PI * 2
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const tangent = [
    axis[0] * c + across[0] * s,
    axis[1] * c + across[1] * s,
    axis[2] * c + across[2] * s
  ]
  return { normal, tangent, left }
}

export function modernStaticWearableForHost(
  model: Buffer,
  host: Buffer | null,
  options: { keepAgrp?: boolean; preserveRestPose?: boolean } = {}
): Buffer {
  if (!host) return model
  const hostBones = modelBoneNames(host)
  if (hostBones.size === 0) return model
  try {
    const sourceBlocks = resourceBlocks(model)
    if (!sourceBlocks.some((b) => b.name === 'MVTX') || !sourceBlocks.some((b) => b.name === 'MIDX')) return model
    if (!sourceBlocks.some((b) => b.name === 'DATA') || !sourceBlocks.some((b) => b.name === 'CTRL')) return model
    // Refit wearables (QoP's 2022 frock) share their bone rest/snapshot space with their own bind
    // pose. Keep it when the caller static-bakes the geometry onto the host skeleton, otherwise
    // the host body's extra snapshot bones and the baked mesh sit in different poses.
    const baked = options.preserveRestPose ? model : bakeIdlePose(model, hostBones)
    const blocks = resourceBlocks(baked)
    const ctrlKv = readKv3(resourceBlock(baked, 'CTRL').data)
    if (ctrlKv.root.kind !== 'object') return model
    const meshes = get(ctrlKv.root, 'embedded_meshes')
    if (meshes?.kind !== 'array' || meshes.items.length === 0) return model

    const meshBlocks: Array<{ name: string; data: Buffer }> = []
    const legacyRows: Kv3Node[] = []
    for (let meshIndex = 0; meshIndex < meshes.items.length; meshIndex++) {
      const row = meshes.items[meshIndex]
      if (row?.kind !== 'object') return model
      const dataAt = int(ctrlKv, get(row, 'm_nDataBlock'))
      const vbNodes = list(get(row, 'm_vertexBuffers'))
      const ibNodes = list(get(row, 'm_indexBuffers'))
      if (dataAt < 0 || blocks[dataAt]?.name !== 'MDAT' || vbNodes.length === 0 || ibNodes.length === 0) return model
      const legacyVbs: LegacyVertexBuffer[] = []
      for (const vbNode of vbNodes) {
        const vbAt = int(ctrlKv, get(vbNode, 'm_nBlockIndex'))
        const vbBlock = blocks[vbAt]
        if (!vbBlock) return model
        const vbCount = int(ctrlKv, get(vbNode, 'm_nElementCount'))
        const vbStride = int(ctrlKv, get(vbNode, 'm_nElementSizeInBytes'))
        let fields = list(get(vbNode, 'm_inputLayoutFields')).map((f) => ({
          name: text(get(f, 'm_pSemanticName')),
          semanticIndex: int(ctrlKv, get(f, 'm_nSemanticIndex')),
          format: int(ctrlKv, get(f, 'm_Format')),
          offset: int(ctrlKv, get(f, 'm_nOffset'))
        }))
        if (vbCount <= 0 || vbStride <= 0 || fields.length === 0) return model
        const vbRaw = baked.subarray(vbBlock.at, vbBlock.at + vbBlock.size)
        let vbData: Buffer
        if (truthField(get(vbNode, 'm_bMeshoptCompressed'))) {
          vbData = Buffer.alloc(vbCount * vbStride)
          MeshoptDecoder.decodeVertexBuffer(vbData, vbCount, vbStride, vbRaw)
        } else {
          if (vbRaw.length < vbCount * vbStride) return model
          vbData = Buffer.from(vbRaw.subarray(0, vbCount * vbStride))
        }
        // Old-layout MBUF stores the packed 4-byte tangent frame (dxgi 28); the modern layout
        // writes the same direction in one 32-bit packed word (dxgi 42). Convert it back.
        const normalField = fields.find((f) => f.name.toUpperCase() === 'NORMAL')
        if (normalField && normalField.format === 42) {
          if (normalField.offset + 4 > vbStride) return model
          for (let n = 0; n < vbCount; n++) {
            const at = n * vbStride + normalField.offset
            const frame = decodePackedFrame(vbData, at)
            const enc = encodeFrame(frame.normal, frame.tangent, frame.left)
            vbData[at] = enc[0]; vbData[at + 1] = enc[1]; vbData[at + 2] = enc[2]; vbData[at + 3] = enc[3]
          }
          fields = fields.map((f) => (f === normalField ? { ...f, format: 28 } : f))
        }
        legacyVbs.push({ count: vbCount, stride: vbStride, fields, data: vbData })
      }
      const legacyIbs: LegacyIndexBuffer[] = []
      for (const ibNode of ibNodes) {
        const ibAt = int(ctrlKv, get(ibNode, 'm_nBlockIndex'))
        const ibBlock = blocks[ibAt]
        if (!ibBlock) return model
        const ibCount = int(ctrlKv, get(ibNode, 'm_nElementCount'))
        const ibWidth = int(ctrlKv, get(ibNode, 'm_nElementSizeInBytes'))
        if (ibCount <= 0 || (ibWidth !== 2 && ibWidth !== 4)) return model
        const ibRaw = baked.subarray(ibBlock.at, ibBlock.at + ibBlock.size)
        let ibData: Buffer
        if (truthField(get(ibNode, 'm_bMeshoptCompressed'))) {
          ibData = Buffer.alloc(ibCount * ibWidth)
          if (truthField(get(ibNode, 'm_bMeshoptIndexSequence'))) {
            MeshoptDecoder.decodeIndexSequence(ibData, ibCount, ibWidth, ibRaw)
          } else {
            MeshoptDecoder.decodeIndexBuffer(ibData, ibCount, ibWidth, ibRaw)
          }
        } else {
          if (ibRaw.length < ibCount * ibWidth) return model
          ibData = Buffer.from(ibRaw.subarray(0, ibCount * ibWidth))
        }
        legacyIbs.push({ count: ibCount, width: ibWidth, data: ibData })
      }
      const mbuf = legacyMbuf(legacyVbs, legacyIbs)
      const dataBlock = meshBlocks.length
      meshBlocks.push({ name: 'MDAT', data: baked.subarray(blocks[dataAt].at, blocks[dataAt].at + blocks[dataAt].size) })
      const vbibBlock = meshBlocks.length
      meshBlocks.push({ name: 'MBUF', data: mbuf })

      const nameNode = get(row, 'm_Name')
      const meshName = nameNode?.kind === 'string' ? nameNode.value : ''
      legacyRows.push({
        kind: 'object',
        members: new Map<string, Kv3Node>([
          ['name', { kind: 'string', value: meshName }],
          ['mesh_index', scalarNode(meshIndex)],
          ['data_block', scalarNode(dataBlock)],
          ['vbib_block', scalarNode(vbibBlock)],
          ['morph_block', scalarNode(-1)],
          ['morph_texture', { kind: 'string', value: '' }]
        ])
      })
    }
    ctrlKv.root.members.set('embedded_meshes', { ...meshes, items: legacyRows })
    ctrlKv.root.members.delete('embedded_animation')
    ctrlKv.root.members.delete('embedded_physics')
    ctrlKv.root.members.delete('pool_size_hint_anim')
    ctrlKv.root.members.delete('pool_size_hint_physics')

    const outBlocks: Array<{ name: string; data: Buffer }> = [
      ...meshBlocks,
      { name: 'CTRL', data: writeKv3(ctrlKv) }
    ]
    if (options.keepAgrp) {
      const agrp = blocks.find((b) => b.name === 'AGRP')
      if (agrp) outBlocks.push({ name: 'AGRP', data: baked.subarray(agrp.at, agrp.at + agrp.size) })
    }
    for (const name of ['RERL', 'RED2']) {
      const block = blocks.find((b) => b.name === name)
      if (block) outBlocks.push({ name, data: baked.subarray(block.at, block.at + block.size) })
    }
    const dataBlock = blocks.find((b) => b.name === 'DATA')
    if (!dataBlock) return model
    outBlocks.push({ name: 'DATA', data: baked.subarray(dataBlock.at, dataBlock.at + dataBlock.size) })
    const tableStart = 8 + baked.readUInt32LE(8)
    return buildResourceFile(baked.subarray(0, tableStart), outBlocks)
  } catch {
    return model
  }
}

/**
 * Copies the idle rest pose of bones shared by `target` and `donor` (refit model) into the
 * target's DATA and AGRP skeleton. Used when a selected item's legacy mesh stays under the stock
 * wearable path while the game would swap it to a modern refit: the legacy mesh keeps its own
 * topology but sits in the refit idle pose on the hero skeleton.
 */
export function copyIdlePoseFromDonor(target: Buffer, donor: Buffer, host: Buffer): Buffer {
  try {
    const hostBones = modelBoneNames(host)
    if (hostBones.size === 0) return target
    const bakedDonor = bakeIdlePose(donor, hostBones)
    if (!resourceBlocks(target).some((b) => b.name === 'DATA') || !resourceBlocks(target).some((b) => b.name === 'AGRP')) return target
    const donorData = readKv3(resourceBlock(bakedDonor, 'DATA').data)
    const targetData = readKv3(resourceBlock(target, 'DATA').data)
    const dSk = get(donorData.root, 'm_modelSkeleton')
    const tSk = get(targetData.root, 'm_modelSkeleton')
    if (dSk?.kind !== 'object' || tSk?.kind !== 'object') return target
    const dNames = list(get(dSk, 'm_boneName')).map(text)
    const tNames = list(get(tSk, 'm_boneName')).map(text)
    const donorIndex = new Map<string, number>()
    dNames.forEach((n, i) => { if (n) donorIndex.set(n.toLowerCase(), i) })
    const dPos = list(get(dSk, 'm_bonePosParent'))
    const dRot = list(get(dSk, 'm_boneRotParent'))
    const dScale = list(get(dSk, 'm_boneScaleParent'))
    const tPos = list(get(tSk, 'm_bonePosParent'))
    const tRot = list(get(tSk, 'm_boneRotParent'))
    const tScale = list(get(tSk, 'm_boneScaleParent'))
    for (let i = 0; i < tNames.length; i++) {
      const at = donorIndex.get(tNames[i].toLowerCase())
      if (at === undefined) continue
      const dP = dPos[at], dR = dRot[at]
      if (dP?.kind === 'array' && tPos[i]?.kind === 'array') {
        tPos[i] = numArray(targetData, tPos[i] as Arr, list(dP).map((x) => int(donorData, x)), true)
      }
      if (dR?.kind === 'array' && tRot[i]?.kind === 'array') {
        tRot[i] = numArray(targetData, tRot[i] as Arr, list(dR).map((x) => int(donorData, x)), true)
      }
      const dS = dScale[at]
      if (dS?.kind === 'number' && tScale[i]?.kind === 'number') {
        tScale[i] = detached(donorData, dS) as Num
      }
    }
    let out = resourceBlock(target, 'DATA').replace(writeKv3(targetData))

    const donorAgr = readKv3(resourceBlock(bakedDonor, 'AGRP').data)
    const targetAgr = readKv3(resourceBlock(out, 'AGRP').data)
    const dKey = get(donorAgr.root, 'm_decodeKey')
    const tKey = get(targetAgr.root, 'm_decodeKey')
    if (dKey?.kind === 'object' && tKey?.kind === 'object') {
      const dAgrBones = list(get(dKey, 'm_boneArray'))
      const tAgrBones = list(get(tKey, 'm_boneArray'))
      const dAgrByName = new Map<string, Obj>()
      for (const b of dAgrBones) {
        if (b.kind !== 'object') continue
        const n = text(get(b, 'm_name')).toLowerCase()
        if (n) dAgrByName.set(n, b)
      }
      for (const b of tAgrBones) {
        if (b.kind !== 'object') continue
        const d = dAgrByName.get(text(get(b, 'm_name')).toLowerCase())
        if (!d) continue
        const dPosArr = get(d, 'm_pos')
        const dRotArr = get(d, 'm_quat')
        if (dPosArr?.kind === 'array') replaceNumbers(get(b, 'm_pos'), list(dPosArr).map((x) => int(donorAgr, x)))
        if (dRotArr?.kind === 'array') replaceNumbers(get(b, 'm_quat'), list(dRotArr).map((x) => int(donorAgr, x)))
        const dScale = get(d, 'm_scale')
        if (dScale?.kind === 'number') b.members.set('m_scale', detached(donorAgr, dScale) as Num)
      }
      out = resourceBlock(out, 'AGRP').replace(writeKv3(targetAgr))
    }
    return out
  } catch {
    return target
  }
}

/**
 * Bind-pose world positions of a model's skeleton bones (lowercased name → [x, y, z]). Uses the
 * AGRP bind pose when the model has one, otherwise the DATA skeleton rest transforms. Snapshots
 * store points in this bind space, so comparing them against two models shows which one they were
 * authored on.
 */
export function modelBindBonePositions(model: Buffer | null): Map<string, number[]> {
  const out = new Map<string, number[]>()
  if (!model) return out
  const agrp = readAgrp(model)
  if (agrp && agrp.length > 0) {
    const world = agrpWorld(agrp)
    agrp.forEach((b, i) => {
      if (b.lower && !out.has(b.lower)) out.set(b.lower, [world[i][3], world[i][7], world[i][11]])
    })
    return out
  }
  try {
    const kv = readKv3(resourceBlock(model, 'DATA').data)
    const sk = get(kv.root, 'm_modelSkeleton')
    const names = list(get(sk, 'm_boneName')).map(text)
    if (names.length === 0) return out
    const parents = list(get(sk, 'm_nParent')).map((n) => Math.trunc(int(kv, n)))
    const positions = list(get(sk, 'm_bonePosParent')).map((n) => list(n).map((x) => int(kv, x)))
    const rotations = list(get(sk, 'm_boneRotParent')).map((n) => list(n).map((x) => int(kv, x)))
    const scales = list(get(sk, 'm_boneScaleParent')).map((n) => (n?.kind === 'number' ? int(kv, n) : 1))
    const world: Array<Mat | undefined> = new Array(names.length)
    const at = (i: number, visiting: Set<number>): Mat => {
      const cached = world[i]
      if (cached) return cached
      if (visiting.has(i)) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
      visiting.add(i)
      const local = localMatrix(positions[i] ?? [0, 0, 0], rotations[i] ?? [0, 0, 0, 1], scales[i] ?? 1)
      const p = parents[i]
      const m = Number.isInteger(p) && p >= 0 && p < names.length ? mulMat(at(p, visiting), local) : local
      visiting.delete(i)
      world[i] = m
      return m
    }
    names.forEach((name, i) => {
      const lower = name.toLowerCase()
      if (!lower || out.has(lower)) return
      const w = at(i, new Set())
      out.set(lower, [w[3], w[7], w[11]])
    })
  } catch { /* unreadable skeleton */ }
  return out
}
