/**
 * A model with nothing to draw: every LOD/mesh group mask set to zero.
 *
 * Used when an item model is pre-merged into the hero body (preserving its own material and
 * skeleton-driven cloth) and the stock slot model at the default item's path must draw nothing,
 * otherwise the game would show both the merged mesh and the stock slot's replacement.
 *
 * Adapted from Dota 2 Mod Manager (GPL-3.0-or-later), src/model-bodygroups.ts.
 */
import { readKv3, setNumber, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock } from './resource'

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)

/** The model with nothing to draw, or null when it has no group masks this can zero. */
export function withoutMeshes(model: Buffer): Buffer | null {
  try {
    const block = resourceBlock(model, 'DATA')
    const kv = readKv3(block.data)
    const masks = member(kv.root, 'm_refMeshGroupMasks')
    const held = member(kv.root, 'm_nDefaultMeshGroupMask')
    if (masks?.kind !== 'array' || held?.kind !== 'number') return null
    const all = [held, ...masks.items]
    if (!all.every((n) => n.kind === 'number' && setNumber(kv, n, 0))) return null
    return block.replace(writeKv3(kv))
  } catch {
    return null
  }
}
