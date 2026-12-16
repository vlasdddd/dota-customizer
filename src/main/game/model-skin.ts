/**
 * A model with one of its material sets made the one it wears by default (model_skin).
 *
 * An item can wear its model in another material set ("skin" in its visuals). A model put under a
 * stock path is worn in set 0 online, so the chosen set's materials are copied into set 0's places
 * and into the mesh draw calls. Ported from Dota 2 Mod Manager (GPL-3.0-or-later), src/model-skin.ts.
 */
import { readKv3, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)
const items = (n: Kv3Node | undefined) => (n?.kind === 'array' ? n.items : [])
const text = (n: Kv3Node | undefined) => (n?.kind === 'string' ? n.value : '')

/** Every m_material string under a node, the draw calls' of a mesh. */
function materials(n: Kv3Node, out: Extract<Kv3Node, { kind: 'string' }>[] = []) {
  if (n.kind === 'object') {
    for (const [k, v] of n.members) {
      if (k === 'm_material' && v.kind === 'string') out.push(v)
      else materials(v, out)
    }
  } else if (n.kind === 'array') {
    for (const v of n.items) materials(v, out)
  }
  return out
}

function materialSwaps(groups: Kv3Node[], skin: number): Map<string, string> {
  const plain = items(member(groups[0], 'm_materials')).map(text)
  const chosen = items(member(groups[skin], 'm_materials')).map(text)
  return new Map(plain.flatMap((material, i) => chosen[i] && chosen[i].toLowerCase() !== material.toLowerCase()
    ? [[material.toLowerCase(), chosen[i]] as const]
    : []))
}

/** The native material substitutions for a skin, including external meshes. */
export function modelSkinMaterials(model: Buffer | null, skin: number): Map<string, string> {
  if (!model || !skin) return new Map()
  try {
    return materialSwaps(items(member(readKv3(resourceBlock(model, 'DATA').data).root, 'm_materialGroups')), skin)
  } catch {
    return new Map()
  }
}

/** `model` wearing material set `skin` by default; null where it has no such set. */
export function withSkin(model: Buffer, skin: number): Buffer | null {
  if (!skin) return model
  try {
    const data = readKv3(resourceBlock(model, 'DATA').data)
    const groups = member(data.root, 'm_materialGroups')
    if (groups?.kind !== 'array' || skin >= groups.items.length) return null
    const swap = materialSwaps(groups.items, skin)
    if (!swap.size) return model

    let out = model
    const meshCount = resourceBlocks(model).filter((b) => b.name === 'MDAT').length
    for (let k = 0; k < meshCount; k++) {
      const block = resourceBlock(out, 'MDAT', k)
      let kv
      try { kv = readKv3(block.data) } catch { continue } // a mesh of the older binary kind
      let hit = false
      for (const s of materials(kv.root)) {
        const to = swap.get(s.value.toLowerCase())
        if (to) { s.value = to; hit = true }
      }
      if (hit) out = block.replace(writeKv3(kv))
    }
    const first = groups.items[0]
    const set = member(groups.items[skin], 'm_materials')
    if (first.kind !== 'object' || !set) return null
    first.members.set('m_materials', set)
    return resourceBlock(out, 'DATA').replace(writeKv3(data))
  } catch {
    return null
  }
}
