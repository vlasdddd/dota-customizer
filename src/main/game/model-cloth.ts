/**
 * Cloth simulation (finite-element m_pFeModel in PHYS) of a wearable.
 *
 * Some items carry a cloth simulation for collars, capes, tails and tassels. Copied under another
 * model's stock path, a cloth simulation that the engine does not drive together with the hero
 * (or whose extra bones are not carried by the hero) stretches behind a running hero. Setting
 * m_pFeModel to null is the shape Valve ships for models without cloth: those bones then stay
 * still on their parents and the piece hangs normally instead of trailing.
 *
 * Ported from Dota 2 Mod Manager (GPL-3.0-or-later), src/model-cloth.ts.
 */
import { numberOf, readKv3, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

function feModel(model: Buffer): { kv: Kv3Block; fe: Kv3Node } | null {
  if (!resourceBlocks(model).some((b) => b.name === 'PHYS')) return null
  const kv = readKv3(resourceBlock(model, 'PHYS').data)
  const fe = kv.root.kind === 'object' ? kv.root.members.get('m_pFeModel') : undefined
  return fe?.kind === 'object' ? { kv, fe } : null
}

/** The model with its cloth simulation taken out; the same buffer when it has none, or cannot be read. */
export function withoutCloth(model: Buffer): Buffer {
  try {
    const found = feModel(model)
    if (!found || found.kv.root.kind !== 'object') return model
    // null in KV3 is a type alone, which is how the game writes a model with no cloth
    found.kv.root.members.set('m_pFeModel', { kind: 'other', type: 1 })
    return resourceBlock(model, 'PHYS').replace(writeKv3(found.kv))
  } catch {
    return model
  }
}

/** Whether a model carries a cloth simulation. */
export function hasCloth(model: Buffer): boolean {
  try {
    return feModel(model) !== null
  } catch {
    return false
  }
}

/**
 * Skeleton bones driven by a model's cloth simulation (its FE model control points), lowercased.
 * Control names starting with `$` are internal cloth helpers rather than skeleton bones.
 */
export function clothControlBones(model: Buffer | null): string[] {
  if (!model) return []
  try {
    const found = feModel(model)
    if (!found || found.fe.kind !== 'object') return []
    const names = found.fe.members.get('m_CtrlName')
    if (names?.kind !== 'array') return []
    const out = new Set<string>()
    for (const item of names.items) {
      if (item.kind !== 'string') continue
      const name = item.value.trim().toLowerCase()
      if (name && !name.startsWith('$')) out.add(name)
    }
    return [...out]
  } catch {
    return []
  }
}

/** Whether a hero's body has cloth that is carried with a local force other than 1 (e.g. Centaur). */
export function dragsCloth(body: Buffer | null): boolean {
  try {
    const found = body && feModel(body)
    if (!found || found.fe.kind !== 'object') return false
    const force = found.fe.members.get('m_flLocalForce')
    return force?.kind === 'number' && Math.abs(Number(numberOf(found.kv, force)) - 1) > 1e-3
  } catch {
    return false
  }
}
