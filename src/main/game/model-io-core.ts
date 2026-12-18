/**
 * Io's equipped head skins are full models drawn in addition to the hero body (`wisp.vmdl`).
 * The stock body is a small opaque orb that sits inside every larger skin. When the arcana model
 * is put at the hero body path, that orb is an arcana figure and shows through the other skins'
 * openings. Adding an opaque copy of the stock orb to the other Io skin models restores the
 * intended inner core and hides the replaced base body when one of those skins is equipped.
 *
 * The stock orb mesh is rebound rigidly to the skin's own root bone: its DATA skeleton is renamed
 * to the skin's root name before `mergedModel`, so no extra skeleton bones/AGRP mismatch is added,
 * and its inverse bind matrix is the skin root's inverse bind so the orb stays at the stock hero
 * body space at rest and follows the skin's root motion.
 *
 * Models of the older age (Altar Ball: MDAT/MBUF rows under the short field names) get the orb
 * mesh in their own legacy row + MBUF layout; models of the newer age (Madame Scrio: MVTX/MIDX
 * rows under `m_n...`) keep the stock MVTX/MIDX blocks.
 */
import { numberOf, readKv3, type Kv3Node } from './kv3'
import { numberLike } from './kv3-nodes'
import { writeKv3 } from './kv3-write'
import { withBlocks } from './model-merge'
import { resourceBlock, resourceBlocks } from './resource'

export const IO_CORE_MODEL_PATH = 'models/heroes/wisp/wisp.vmdl_c'
/** The same stock orb mesh as the older MDAT/MBUF layout (KotL's summoned wisp). */
export const IO_LEGACY_CORE_MODEL_PATH = 'models/heroes/keeper_of_the_light/kotl_wisp.vmdl_c'
export const IO_OTHER_SKIN_MODELS = [
  'models/items/io/io_calavera/io_calavera.vmdl_c',
  'models/items/io/dark_carnival_io/dark_carnival_io.vmdl_c'
] as const
export const IO_ARCANA_MODEL = 'models/items/io/io_ti7/io_ti7.vmdl_c'

type Obj = Extract<Kv3Node, { kind: 'object' }>
type Arr = Extract<Kv3Node, { kind: 'array' }>

const get = (n: Kv3Node | undefined, key: string): Kv3Node | undefined => (n?.kind === 'object' ? n.members.get(key) : undefined)
const list = (n: Kv3Node | undefined): Kv3Node[] => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined): string => (n?.kind === 'string' ? n.value : '')
const int = (kv: ReturnType<typeof readKv3>, n: Kv3Node | undefined): number => (n?.kind === 'number' ? numberOf(kv, n) : 0)
const num = (v: number, type = 19): Extract<Kv3Node, { kind: 'number' }> => {
  const raw = Buffer.alloc(type === 5 ? 8 : 4)
  if (type === 5) raw.writeDoubleLE(v)
  else raw.writeFloatLE(v)
  return { kind: 'number', type, cell: null, typeAt: null, raw }
}

function replaceNumberArray(node: Kv3Node | undefined, values: number[]): void {
  if (node?.kind !== 'array' || node.items.length === 0) return
  const elem = node.element?.type ?? node.items.find((x): x is Extract<Kv3Node, { kind: 'number' }> => x.kind === 'number')?.type ?? 19
  node.items = values.map((v) => num(v, elem))
}

function rootBone(kv: ReturnType<typeof readKv3>): { name: string; index: number } | null {
  const sk = get(kv.root, 'm_modelSkeleton')
  if (sk?.kind !== 'object') return null
  const names = list(get(sk, 'm_boneName'))
  const parents = list(get(sk, 'm_nParent'))
  const index = names.findIndex((_, i) => int(kv, parents[i]) < 0)
  if (index < 0) return null
  const name = text(names[index])
  return name ? { name, index } : null
}

function skinRootInverseBind(skin: Buffer, rootName: string): number[] | null {
  for (const block of resourceBlocks(skin)) {
    if (block.name !== 'MDAT') continue
    try {
      const kv = readKv3(skin.subarray(block.at, block.at + block.size))
      const bones = list(get(get(kv.root, 'm_skeleton'), 'm_bones'))
      const hit = bones.find((b) => text(get(b, 'm_boneName')).toLowerCase() === rootName.toLowerCase())
      if (!hit) continue
      const inv = list(get(hit, 'm_invBindPose')).map((n) => int(kv, n))
      if (inv.length === 12 && inv.every(Number.isFinite)) return inv
    } catch { /* next MDAT */ }
  }
  return null
}

function usesLegacyMeshLayout(model: Buffer): boolean {
  try {
    const ctrl = readKv3(resourceBlock(model, 'CTRL').data)
    const rows = list(get(ctrl.root, 'embedded_meshes'))
    return rows.length > 0 && rows.every((row) => get(row, 'mesh_index')?.kind === 'number' && !get(row, 'm_nMeshIndex'))
  } catch {
    return false
  }
}

/**
 * The stock orb (a modern MVTX/MIDX model) rebuilt as a legacy MDAT/MBUF model. Older item
 * models such as Altar Ball are read by the engine through their older CTRL layout, which ignores
 * a row written with the modern field names (or fails the file), so their added mesh has to come
 * in the same layout as their own. The mesh's buffer blocks already store the meshopt frames the
 * legacy MBUF format holds; only the table around them is rewritten.
 */
function legacyOrbModel(core: Buffer): Buffer | null {
  try {
    const blocks = resourceBlocks(core)
    const ctrl = readKv3(resourceBlock(core, 'CTRL').data)
    const meshes = get(ctrl.root, 'embedded_meshes')
    if (ctrl.root.kind !== 'object' || meshes?.kind !== 'array' || meshes.items.length === 0) return null
    const row = meshes.items[0]
    if (row?.kind !== 'object') return null
    const vbs = list(get(row, 'm_vertexBuffers'))
    const ibs = list(get(row, 'm_indexBuffers'))
    const vb = vbs[0]
    const ib = ibs[0]
    if (!vb || !ib) return null
    const vbBlock = blocks[int(ctrl, get(vb, 'm_nBlockIndex'))]
    const ibBlock = blocks[int(ctrl, get(ib, 'm_nBlockIndex'))]
    if (!vbBlock || !ibBlock) return null
    const vbCount = int(ctrl, get(vb, 'm_nElementCount'))
    const vbStride = int(ctrl, get(vb, 'm_nElementSizeInBytes'))
    const ibCount = int(ctrl, get(ib, 'm_nElementCount'))
    const ibWidth = int(ctrl, get(ib, 'm_nElementSizeInBytes'))
    const fields = list(get(vb, 'm_inputLayoutFields')).map((f) => ({
      name: text(get(f, 'm_pSemanticName')),
      index: int(ctrl, get(f, 'm_nSemanticIndex')),
      format: int(ctrl, get(f, 'm_Format')),
      offset: int(ctrl, get(f, 'm_nOffset'))
    }))
    if (vbCount <= 0 || vbStride <= 0 || ibCount <= 0 || (ibWidth !== 2 && ibWidth !== 4) || fields.length === 0) return null
    const vbRaw = core.subarray(vbBlock.at, vbBlock.at + vbBlock.size)
    const ibRaw = core.subarray(ibBlock.at, ibBlock.at + ibBlock.size)
    const VB_AT = 16
    const IB_AT = 40
    const FIELDS_AT = 64
    const vbRawAt = FIELDS_AT + fields.length * 56
    const ibRawAt = vbRawAt + vbRaw.length
    const mbuf = Buffer.alloc(ibRawAt + ibRaw.length)
    // Legacy VBIB header: vertex table offset, its count, index table offset from +8, its count.
    mbuf.writeUInt32LE(VB_AT, 0)
    mbuf.writeUInt32LE(1, 4)
    mbuf.writeUInt32LE(IB_AT - 8, 8)
    mbuf.writeUInt32LE(1, 12)
    mbuf.writeUInt32LE(vbCount, VB_AT)
    mbuf.writeUInt32LE(vbStride, VB_AT + 4)
    mbuf.writeUInt32LE(FIELDS_AT - (VB_AT + 8), VB_AT + 8)
    mbuf.writeUInt32LE(fields.length, VB_AT + 12)
    mbuf.writeUInt32LE(vbRawAt - (VB_AT + 16), VB_AT + 16)
    mbuf.writeUInt32LE(vbRaw.length, VB_AT + 20)
    fields.forEach((f, k) => {
      const at = FIELDS_AT + k * 56
      mbuf.write(f.name.slice(0, 31), at, 'ascii')
      mbuf.writeUInt32LE(f.index, at + 32)
      mbuf.writeUInt32LE(f.format, at + 36)
      mbuf.writeUInt32LE(f.offset, at + 40)
    })
    mbuf.writeUInt32LE(ibCount, IB_AT)
    mbuf.writeUInt32LE(ibWidth, IB_AT + 4)
    mbuf.writeUInt32LE(ibRawAt - (IB_AT + 16), IB_AT + 16)
    mbuf.writeUInt32LE(ibRaw.length, IB_AT + 20)
    vbRaw.copy(mbuf, vbRawAt)
    ibRaw.copy(mbuf, ibRawAt)

    const dataBlock = int(ctrl, get(row, 'm_nDataBlock'))
    const nameNode = get(row, 'm_Name')
    const dataNode = get(row, 'm_nDataBlock')
    if (dataBlock < 0 || nameNode?.kind !== 'string' || dataNode?.kind !== 'number') return null
    // The appended MBUF takes the block number right after the model's own blocks.
    const members = new Map<string, Kv3Node>([
      ['name', { ...nameNode, value: 'wisp_model' }],
      ['mesh_index', numberLike(dataNode, 0)],
      ['data_block', numberLike(dataNode, dataBlock)],
      ['vbib_block', numberLike(dataNode, blocks.length)],
      ['morph_block', numberLike(dataNode, -1)],
      ['morph_texture', { ...nameNode, value: '' }]
    ])
    const legacyRow: Kv3Node = { ...row, members }
    ctrl.root.members.set('embedded_meshes', { ...meshes, items: [legacyRow] })
    let out = resourceBlock(core, 'CTRL').replace(writeKv3(ctrl))
    out = withBlocks(out, [{ name: 'MBUF', data: mbuf }])
    return out
  } catch {
    return null
  }
}

/**
 * The stock Io orb model prepared to merge into another full-body Io skin. Returns null if the
 * core or skin cannot be read.
 */
export function prepareIoCoreDonor(core: Buffer, skin: Buffer, legacyCore?: Buffer): Buffer | null {
  try {
    const skinData = readKv3(resourceBlock(skin, 'DATA').data)
    const root = rootBone(skinData)
    if (!root) return null
    const invBind = skinRootInverseBind(skin, root.name)
    if (!invBind) return null

    let out = core
    if (usesLegacyMeshLayout(skin)) {
      // Prefer the game's own legacy-layout copy of the orb: its MDAT and uncompressed MBUF
      // are laid out exactly the way the older model loader expects. Rebuilding the modern
      // buffers is only a fallback if that model is unavailable.
      if (legacyCore && usesLegacyMeshLayout(legacyCore)) {
        out = legacyCore
      } else {
        const legacy = legacyOrbModel(core)
        if (!legacy) return null
        out = legacy
      }
    }
    // DATA skeleton: both stock orb bones become the skin's root bone, so mergedModel maps them
    // onto the existing host root index and adds no bones.
    {
      const data = readKv3(resourceBlock(out, 'DATA').data)
      const names = get(get(data.root, 'm_modelSkeleton'), 'm_boneName')
      if (names?.kind !== 'array') return null
      for (const n of names.items) if (n.kind === 'string') n.value = root.name
      out = resourceBlock(out, 'DATA').replace(writeKv3(data))
    }
    // Every embedded MDAT palette bone of the orb gets the host root name and inverse bind.
    for (let i = 0; i < resourceBlocks(out).filter((b) => b.name === 'MDAT').length; i++) {
      const block = resourceBlock(out, 'MDAT', i)
      const kv = readKv3(block.data)
      const sk = get(kv.root, 'm_skeleton')
      const bones = get(sk, 'm_bones')
      if (bones?.kind !== 'array') return null
      for (const b of bones.items) {
        if (b.kind !== 'object') continue
        const nameNode = get(b, 'm_boneName')
        if (nameNode?.kind === 'string') nameNode.value = root.name
        const parentNode = get(b, 'm_parentName')
        if (parentNode?.kind === 'string') parentNode.value = ''
        replaceNumberArray(get(b, 'm_invBindPose'), invBind)
      }
      out = resourceBlock(out, 'MDAT', i).replace(writeKv3(kv))
    }
    return out
  } catch {
    return null
  }
}
