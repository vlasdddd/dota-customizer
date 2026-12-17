/**
 * Fitting Io's full-body arcana under the default hero model path.
 *
 * Io draws the base `wisp.vmdl` body under every equipped head skin. The stock body is a 51-unit
 * opaque orb that sits inside the larger skins; the arcana Companion Cube is authored around a
 * higher animated root and has card corners extending past that orb, so in the base path it pokes
 * through other skins. Scaling its root and centring it on the stock orb's idle position keeps it
 * inside the orb, and the stock orb copy merged into the other skins then hides it cleanly.
 *
 * Scaling is done on the root bone: its scale channel/rest scale is multiplied by the factor and
 * its position (rest + every clip's root Position track) is shifted by the delta. Every bone
 * descends from the root, so mesh inverse binds and vertex buffers stay untouched.
 */
import { readKv3, numberOf, setNumber, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'
import { idleRootPose } from './model-idle-pose'

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')

/** Fraction of the authored arcana size that fits inside the stock 51-unit Io orb. */
export const IO_ARCANA_FIT_SCALE = 0.78

function numberNode(inputType: number, value: number): Extract<Kv3Node, { kind: 'number' }> {
  // Types 15-18, 26, 27 store only the constants 0/1 in the type byte. A changed value needs
  // the matching real numeric type and its bytes.
  const type = inputType === 15 || inputType === 16 ? 3
    : inputType === 17 || inputType === 18 ? 5
      : inputType === 26 || inputType === 27 ? 12
        : inputType
  const width = type === 3 || type === 4 || type === 5 ? 8 : 4
  const raw = Buffer.alloc(width)
  if (type === 5) raw.writeDoubleLE(value)
  else if (type === 19) raw.writeFloatLE(value)
  else if (type === 3) raw.writeBigInt64LE(BigInt(Math.trunc(value)))
  else if (type === 4) raw.writeBigUInt64LE(BigInt(Math.max(0, Math.trunc(value))))
  else if (type === 12) raw.writeUInt32LE(value >>> 0)
  else if (type === 20) raw.writeInt16LE(Math.trunc(value))
  else if (type === 21) raw.writeUInt16LE(value & 0xffff)
  else if (type === 22) raw.writeInt8(Math.trunc(value))
  else if (type === 23) raw.writeUInt8(value & 0xff)
  else raw.writeInt32LE(Math.trunc(value))
  return { kind: 'number', type, cell: null, typeAt: null, raw }
}

function setArrayNumber(kv: Kv3Block, arr: Extract<Kv3Node, { kind: 'array' }>, index: number, value: number): boolean {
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

function localPos(kv: Kv3Block, bone: Kv3Node | undefined): number[] {
  const pos = list(get(bone, 'm_pos'))
  return [0, 1, 2].map((i) => (pos[i]?.kind === 'number' ? numberOf(kv, pos[i] as Extract<Kv3Node, { kind: 'number' }>) : 0))
}

function rootPosition(model: Buffer): number[] | null {
  try {
    const kv = readKv3(resourceBlock(model, 'AGRP').data)
    const bones = list(get(get(kv.root, 'm_decodeKey'), 'm_boneArray'))
    return localPos(kv, bones[rootIndex(kv)])
  } catch {
    return null
  }
}

function transformRoot(model: Buffer, delta: number[], scale: number): Buffer {
  if (!delta.every(Number.isFinite) || !Number.isFinite(scale) || scale <= 0) return model
  try {
    const blocks = resourceBlocks(model)
    if (!blocks.some((b) => b.name === 'AGRP') || !blocks.some((b) => b.name === 'DATA') || !blocks.some((b) => b.name === 'ANIM')) return model
    let out = model

    const agrpKv = readKv3(resourceBlock(out, 'AGRP').data)
    const decode = get(agrpKv.root, 'm_decodeKey')
    const boneArray = get(decode, 'm_boneArray')
    if (boneArray?.kind !== 'array' || boneArray.items.length === 0) return model
    const rootBone = boneArray.items[rootIndex(agrpKv)]
    if (rootBone?.kind !== 'object') return model
    const rootName = text(get(rootBone, 'm_name')).toLowerCase()
    const posNode = get(rootBone, 'm_pos')
    if (posNode?.kind !== 'array') return model
    for (let i = 0; i < 3; i++) setArrayNumber(agrpKv, posNode, i, localPos(agrpKv, rootBone)[i] + delta[i])
    const scaleNode = get(rootBone, 'm_scale')
    if (scaleNode?.kind === 'number') {
      const old = numberOf(agrpKv, scaleNode)
      if (!setNumber(agrpKv, scaleNode, old * scale)) rootBone.members.set('m_scale', numberNode(scaleNode.type, old * scale))
    } else {
      rootBone.members.set('m_scale', numberNode(19, scale))
    }

    const rootPosIds = new Set<number>()
    const rootScaleIds = new Set<number>()
    for (const channel of list(get(decode, 'm_dataChannelArray'))) {
      if (text(get(channel, 'm_szChannelClass')) !== 'BoneChannel') continue
      const variable = text(get(channel, 'm_szVariableName'))
      const target = variable === 'Position' ? rootPosIds : variable === 'Scale' ? rootScaleIds : null
      if (!target) continue
      const names = list(get(channel, 'm_szElementNameArray'))
      const ids = list(get(channel, 'm_nElementIndexArray'))
      names.forEach((n, i) => {
        if (text(n).toLowerCase() !== rootName) return
        const id = ids[i]
        if (id?.kind === 'number') target.add(numberOf(agrpKv, id) & 0xffff)
      })
    }
    out = resourceBlock(out, 'AGRP').replace(writeKv3(agrpKv))

    // DATA skeleton root position and rest scale.
    {
      const dataKv = readKv3(resourceBlock(out, 'DATA').data)
      const sk = get(dataKv.root, 'm_modelSkeleton')
      const names = list(get(sk, 'm_boneName')).map(text)
      const parents = list(get(sk, 'm_nParent'))
      let at = parents.findIndex((p) => p?.kind === 'number' && numberOf(dataKv, p) < 0)
      if (at < 0) at = names.findIndex((n) => n.toLowerCase() === rootName)
      if (at >= 0) {
        let touched = false
        const posArr = list(get(sk, 'm_bonePosParent'))[at]
        if (posArr?.kind === 'array') {
          for (let i = 0; i < 3; i++) setArrayNumber(dataKv, posArr, i, (posArr.items[i]?.kind === 'number' ? numberOf(dataKv, posArr.items[i] as Extract<Kv3Node, { kind: 'number' }>) : 0) + delta[i])
          touched = true
        }
        const scaleList = get(sk, 'm_boneScaleParent')
        if (scaleList?.kind === 'array' && scaleList.items[at]?.kind === 'number') {
          const node = scaleList.items[at] as Extract<Kv3Node, { kind: 'number' }>
          const scaled = numberOf(dataKv, node) * scale
          if (!setNumber(dataKv, node, scaled)) scaleList.items[at] = numberNode(node.type, scaled)
          touched = true
        }
        if (touched) out = resourceBlock(out, 'DATA').replace(writeKv3(dataKv))
      }
    }

    // ANIM clips: shift root Position tracks and multiply root Scale tracks.
    if (rootPosIds.size > 0 || rootScaleIds.size > 0) {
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
        const posThings = ids.map((id, i) => (rootPosIds.has(id) ? i : -1)).filter((i) => i >= 0)
        const scaleThings = ids.map((id, i) => (rootScaleIds.has(id) ? i : -1)).filter((i) => i >= 0)
        if (posThings.length === 0 && scaleThings.length === 0) continue
        let touched = false
        const payload = data.subarray(dataAt)
        if (posThings.length > 0) {
          if (decoder === 'CCompressedStaticFullVector3' || decoder === 'CCompressedDeltaVector3') {
            for (const thing of posThings) {
              for (let j = 0; j < 3; j++) {
                const at = thing * 12 + j * 4
                const limit = decoder === 'CCompressedDeltaVector3' ? Math.min(count * 12, payload.length) : payload.length
                if (at + 4 <= limit) { payload.writeFloatLE(payload.readFloatLE(at) + delta[j], at); touched = true }
              }
            }
          } else if (decoder === 'CCompressedFullVector3') {
            const stride = count * 12
            if (stride > 0) {
              const frames = Math.floor(payload.length / stride)
              for (const thing of posThings) {
                for (let f = 0; f < frames; f++) {
                  for (let j = 0; j < 3; j++) {
                    const at = f * stride + thing * 12 + j * 4
                    payload.writeFloatLE(payload.readFloatLE(at) + delta[j], at)
                  }
                }
                touched = true
              }
            }
          }
        }
        if (scaleThings.length > 0) {
          if (decoder === 'CCompressedStaticFloat') {
            for (const thing of scaleThings) {
              const at = thing * 4
              if (at + 4 <= payload.length) { payload.writeFloatLE(payload.readFloatLE(at) * scale, at); touched = true }
            }
          } else if (decoder === 'CCompressedFullFloat') {
            const frames = Math.floor(payload.length / (count * 4))
            for (const thing of scaleThings) {
              for (let f = 0; f < frames; f++) {
                const at = (f * count + thing) * 4
                if (at + 4 <= payload.length) payload.writeFloatLE(payload.readFloatLE(at) * scale, at)
              }
              touched = true
            }
          }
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

/** Fit a full-body Io arcana under the default body path inside the stock orb's volume. */
export function alignIoBodyToStock(model: Buffer, stock: Buffer): Buffer {
  try {
    const stockRoot = rootPosition(stock)
    const idle = idleRootPose(model)
    if (!stockRoot || !idle) return model
    const delta = stockRoot.map((v, i) => v - (idle.position[i] ?? 0))
    return transformRoot(model, delta, IO_ARCANA_FIT_SCALE)
  } catch {
    return model
  }
}
