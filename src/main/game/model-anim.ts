/**
 * Animation fixes for a hero model placed under another hero's path.
 *
 * An arcana's model plays special animations (e.g. Shadow Fiend's Requiem of Souls statue) by
 * tagging animation clips and sequences with the item's `activity` modifier (`arcana`). In the real
 * game the equipped item switches that modifier on; in our file-only installation the plain hero
 * is used and the modifier is never enabled, so those clips are ignored and the game falls back to
 * a clip from the other skeleton — the ultimate animation glitches.
 *
 * This mirrors Dota 2 Mod Manager's `asModel`: for each sequence (ASEQ) and animation clip (ANIM)
 * that needs the modifier, remove the modifier from its activity list, and remove those activities
 * from the plain clips that would otherwise be chosen as well.
 *
 * Adapted from Dota 2 Mod Manager (GPL-3.0-or-later), src/arcana.ts.
 */
import { readKv3, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

const nameOf = (n: Kv3Node | undefined): string => {
  const v = n?.kind === 'object' ? n.members.get('m_name') : undefined
  return v?.kind === 'string' ? v.value : ''
}

/** Removes `modifier` from clips/sequences that need it and their activities from plain siblings. */
function playWithout(list: Kv3Node[], modifier: string): boolean {
  const activities = (x: Kv3Node) => {
    const a = x.kind === 'object' ? x.members.get('m_activityArray') : undefined
    return a?.kind === 'array' ? a : null
  }
  const isAct = (a: Kv3Node) => nameOf(a).startsWith('ACT_')
  const needed = new Set<Kv3Node>()
  const taken = new Set<string>()
  for (const x of list) {
    const acts = activities(x)
    if (!acts?.items.some((a) => nameOf(a) === modifier)) continue
    needed.add(x)
    for (const a of acts.items) if (isAct(a)) taken.add(nameOf(a))
    acts.items = acts.items.filter((a) => nameOf(a) !== modifier)
  }
  for (const x of list) {
    const acts = activities(x)
    if (!acts || needed.has(x) || acts.items.some((a) => !isAct(a))) continue
    acts.items = acts.items.filter((a) => !taken.has(nameOf(a)))
  }
  return needed.size > 0
}

/**
 * `file` with the given activity modifiers taken off its animations (ASEQ/ANIM), so the hero
 * plays the animation that the game picks when the item's activity modifier is switched on.
 */
export function asModel(file: Buffer, modifiers: string[]): Buffer {
  let out = file
  for (const modifier of modifiers) {
    if (!modifier) continue
    for (const [blockName, listKey] of [
      ['ASEQ', 'm_localS1SeqDescArray'],
      ['ANIM', 'm_animArray']
    ] as const) {
      if (!resourceBlocks(out).some((b) => b.name === blockName)) continue
      const block = resourceBlock(out, blockName)
      const kv = readKv3(block.data)
      const list = kv.root.kind === 'object' ? kv.root.members.get(listKey) : undefined
      if (list?.kind === 'array' && playWithout(list.items, modifier)) out = block.replace(writeKv3(kv))
    }
  }
  return out
}
