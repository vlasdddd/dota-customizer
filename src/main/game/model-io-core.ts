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
 */
import { readKv3, numberOf, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

export const IO_CORE_MODEL_PATH = 'models/heroes/wisp/wisp.vmdl_c'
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

/**
 * The stock Io orb model prepared to merge into another full-body Io skin. Returns null if the
 * core or skin cannot be read.
 */
export function prepareIoCoreDonor(core: Buffer, skin: Buffer): Buffer | null {
  try {
    const skinData = readKv3(resourceBlock(skin, 'DATA').data)
    const root = rootBone(skinData)
    if (!root) return null
    const invBind = skinRootInverseBind(skin, root.name)
    if (!invBind) return null

    let out = core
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
