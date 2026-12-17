/**
 * Moving a full-body Io skin under the default hero model path so it sits where the stock
 * `wisp.vmdl` body sits. Io's base body and an equipped head skin are both rendered, with the
 * base orb normally centred inside the larger skin. The arcana model's root is authored 32.6
 * units lower than the stock root; put under the base path it pokes out below/inside other skins.
 * Shifting the root bone (its rest pose and every root position track) makes it occupy the stock
 * body volume, so the other skins cover it as they cover the stock orb.
 *
 * The shift is rigid: every bone descends from the root, so mesh inverse binds and vertex buffers
 * stay untouched.
 */
import { readKv3, numberOf, setNumber, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')

function numberNode(type: number, value: number): Extract<Kv3Node, { kind: 'number' }> {
  const width = type === 3 || type === 4 || type === 5 ? 8 : type === 19 || type === 11 || type === 12 ? 4 : 4
  const raw = Buffer.alloc(width)
  if (type === 5) raw.writeDoubleLE(value)
  else if (type === 19) raw.writeFloatLE(value)
  else if (width === 8) raw.writeBigInt64LE(BigInt(Math.trunc(value)))
  else raw.writeInt32LE(Math.trunc(value))
  return { kind: 'number', type, cell: null, typeAt: null, raw }
}

function setArrayFloat(kv: Kv3Block, arr: Extract<Kv3Node, { kind: 'array' }>, index: number, value: number): boolean {
  const node = arr.items[index]
  if (node?.kind === 'number') {
    if (setNumber(kv, node, value)) return true
    arr.items[index] = numberNode(node.type, value)
    return true
  }
  arr.items[index] = numberNode(arr.element?.type ?? 19, value)
  return true
}

function rootIndex(kv: Kv3Block): number {
  const root = kv.root.kind === 'object' ? kv.root.members.get('m_decodeKey') : undefined
  const bones = list(get(root, 'm_boneArray'))
  const at = bones.findIndex((b) => {
    const p = get(b, 'm_parent')
    return p?.kind === 'number' ? numberOf(kv, p) < 0 : true
  })
  return at >= 0 ? at : 0
}

function localZ(kv: Kv3Block, bone: Kv3Node | undefined): number {
  const pos = list(get(bone, 'm_pos'))
  const z = pos[2]
  return z?.kind === 'number' ? numberOf(kv, z) : 0
}

/** Shift the root bone of `model` by `delta` on Z in its rest skeleton, model skeleton and clips. */
export function shiftRootZ(model: Buffer, delta: number): Buffer {
  if (!Number.isFinite(delta) || Math.abs(delta) < 0.001) return model
  try {
    const blocks = resourceBlocks(model)
    if (!blocks.some((b) => b.name === 'AGRP') || !blocks.some((b) => b.name === 'DATA') || !blocks.some((b) => b.name === 'ANIM')) return model
    let out = model

    const agrpKv = readKv3(resourceBlock(out, 'AGRP').data)
    const decode = get(agrpKv.root, 'm_decodeKey')
    const boneArray = get(decode, 'm_boneArray')
    if (boneArray?.kind !== 'array' || boneArray.items.length === 0) return model
    const rIndex = rootIndex(agrpKv)
    const rootBone = boneArray.items[rIndex]
    if (rootBone?.kind !== 'object') return model
    const rootName = text(get(rootBone, 'm_name')).toLowerCase()
    const posNode = get(rootBone, 'm_pos')
    if (posNode?.kind !== 'array') return model
    const oldZ = localZ(agrpKv, rootBone)
    if (!setArrayFloat(agrpKv, posNode, 2, oldZ + delta)) return model

    // Root Position channel element ids: their tracks carry the root offset in every clip.
    const rootPosIds = new Set<number>()
    for (const channel of list(get(decode, 'm_dataChannelArray'))) {
      if (text(get(channel, 'm_szChannelClass')) !== 'BoneChannel' || text(get(channel, 'm_szVariableName')) !== 'Position') continue
      const names = list(get(channel, 'm_szElementNameArray'))
      const ids = list(get(channel, 'm_nElementIndexArray'))
      names.forEach((n, i) => {
        if (text(n).toLowerCase() !== rootName) return
        const id = ids[i]
        if (id?.kind === 'number') rootPosIds.add(numberOf(agrpKv, id) & 0xffff)
      })
    }
    out = resourceBlock(out, 'AGRP').replace(writeKv3(agrpKv))

    // DATA skeleton root.
    {
      const dataKv = readKv3(resourceBlock(out, 'DATA').data)
      const sk = get(dataKv.root, 'm_modelSkeleton')
      const names = list(get(sk, 'm_boneName')).map(text)
      const parents = list(get(sk, 'm_nParent'))
      let at = parents.findIndex((p) => p?.kind === 'number' && numberOf(dataKv, p) < 0)
      if (at < 0) at = names.findIndex((n) => n.toLowerCase() === rootName)
      if (at >= 0) {
        const posList = get(sk, 'm_bonePosParent')
        const arr = list(posList)[at]
        if (arr?.kind === 'array') {
          const zNode = arr.items[2]
          const z = zNode?.kind === 'number' ? numberOf(dataKv, zNode) : 0
          if (setArrayFloat(dataKv, arr, 2, z + delta)) out = resourceBlock(out, 'DATA').replace(writeKv3(dataKv))
        }
      }
    }

    // ANIM clips: patch root Position tracks in every segment that carries them.
    if (rootPosIds.size > 0) {
      const animKv = readKv3(resourceBlock(out, 'ANIM').data)
      const decoders = list(get(animKv.root, 'm_decoderArray')).map((d) => text(get(d, 'm_szName')))
      for (const segment of list(get(animKv.root, 'm_segmentArray'))) {
        if (segment.kind !== 'object') continue
        const container = get(segment, 'm_container')
        if (container?.kind !== 'blob' || container.data.length < 8) continue
        const data = Buffer.from(container.data)
        const decoder = decoders[data.readUInt16LE(0)] ?? ''
        const count = data.readUInt16LE(4)
        const dataAt = 8 + count * 2
        if (dataAt > data.length) continue
        const ids: number[] = []
        for (let i = 0; i < count; i++) ids.push(data.readUInt16LE(8 + i * 2))
        const things = ids.map((id, i) => (rootPosIds.has(id) ? i : -1)).filter((i) => i >= 0)
        if (things.length === 0) continue
        let touched = false
        const payload = data.subarray(dataAt)
        if (decoder === 'CCompressedStaticFullVector3') {
          for (const thing of things) {
            const at = thing * 12 + 8
            if (at + 4 <= payload.length) { payload.writeFloatLE(payload.readFloatLE(at) + delta, at); touched = true }
          }
        } else if (decoder === 'CCompressedFullVector3') {
          const stride = count * 12
          if (stride > 0) {
            const frames = Math.floor(payload.length / stride)
            for (const thing of things) {
              for (let f = 0; f < frames; f++) {
                const at = f * stride + thing * 12 + 8
                payload.writeFloatLE(payload.readFloatLE(at) + delta, at)
              }
              touched = true
            }
          }
        } else if (decoder === 'CCompressedDeltaVector3') {
          // Base vector per element is full float3; per-frame steps are halfs.
          for (const thing of things) {
            const at = thing * 12 + 8
            if (at + 4 <= count * 12 && at + 4 <= payload.length) {
              payload.writeFloatLE(payload.readFloatLE(at) + delta, at)
              touched = true
            }
          }
        } else if (decoder === 'CCompressedAnimVector3' || decoder === 'CCompressedStaticVector3') {
          // Not used by Io's tracks; half-precision vectors are left alone.
        }
        if (touched) {
          segment.members.set('m_container', {
            kind: 'blob',
            data,
            ...(container.flag !== undefined ? { flag: container.flag } : {})
          })
        }
      }
      out = resourceBlock(out, 'ANIM').replace(writeKv3(animKv))
    }
    return out
  } catch {
    return model
  }
}

/** Shift a full-body Io model so its root sits where the stock hero body's root does. */
export function alignIoBodyToStock(model: Buffer, stock: Buffer): Buffer {
  try {
    const modelAgrp = readKv3(resourceBlock(model, 'AGRP').data)
    const stockAgrp = readKv3(resourceBlock(stock, 'AGRP').data)
    const a = list(get(get(modelAgrp.root, 'm_decodeKey'), 'm_boneArray'))[rootIndex(modelAgrp)]
    const b = list(get(get(stockAgrp.root, 'm_decodeKey'), 'm_boneArray'))[rootIndex(stockAgrp)]
    const delta = localZ(stockAgrp, b) - localZ(modelAgrp, a)
    return shiftRootZ(model, delta)
  } catch {
    return model
  }
}
