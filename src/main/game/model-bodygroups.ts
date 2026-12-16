/**
 * A model with nothing to draw: every LOD/mesh group mask set to zero.
 *
 * Used when an item model is pre-merged into the hero body (preserving its own material and
 * skeleton-driven cloth) and the stock slot model at the default item's path must draw nothing,
 * otherwise the game would show both the merged mesh and the stock slot's replacement.
 *
 * Adapted from Dota 2 Mod Manager (GPL-3.0-or-later), src/model-bodygroups.ts.
 */
import { numberOf, readKv3, setNumber, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock } from './resource'

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)

type Num = Extract<Kv3Node, { kind: 'number' }>
const CHOICE = /^(.+?)_@(\d+)_/
/** KV3's type of an unsigned 64-bit number. */
const UINT64 = 4
/** The bits a mask can hold exactly in the number this reads it into. */
const SAFE_BITS = 52

/** The default mask with these groups set; null when the model has none of them. */
function maskWith(kv: ReturnType<typeof readKv3>, groups: Map<string, number>): { held: Num; mask: bigint } | null {
  const root = kv.root.kind === 'object' ? kv.root.members : null
  const names = root?.get('m_meshGroups')
  const held = root?.get('m_nDefaultMeshGroupMask')
  if (names?.kind !== 'array' || held?.kind !== 'number' || names.items.length > SAFE_BITS) return null
  let mask = BigInt(Math.round(numberOf(kv, held) ?? 0))
  let did = false
  names.items.forEach((n, bit) => {
    const m = n.kind === 'string' ? CHOICE.exec(n.value) : null
    const want = m ? groups.get(m[1].toLowerCase()) : undefined
    if (!m || want === undefined) return
    const on = BigInt(1) << BigInt(bit)
    mask = Number(m[2]) === want ? mask | on : mask & ~on
    did = true
  })
  return did ? { held, mask } : null
}

/**
 * A model with some of its body groups shown differently by default (bodygroup_visibility):
 * m_meshGroups names the choices ("head_@1_#&1"), m_nDefaultMeshGroupMask holds a bit per choice.
 * Ported from Dota 2 Mod Manager (GPL-3.0-or-later), src/model-bodygroups.ts.
 */
export function withBodygroups(model: Buffer, groups: Map<string, number>): Buffer | null {
  if (groups.size === 0) return model
  try {
    const block = resourceBlock(model, 'DATA')
    const kv = readKv3(block.data)
    const made = maskWith(kv, groups)
    if (!made) return null
    if (!setNumber(kv, made.held, Number(made.mask)) && kv.root.kind === 'object') {
      const raw = Buffer.alloc(8)
      raw.writeBigUInt64LE(BigInt.asUintN(64, made.mask))
      kv.root.members.set('m_nDefaultMeshGroupMask', { kind: 'number', type: UINT64, cell: null, typeAt: null, raw })
    }
    return block.replace(writeKv3(kv))
  } catch {
    return null
  }
}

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
