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

/**
 * Removes every active item modifier at once from clips/sequences that need one of them. When the
 * model was numbered as a plain one (`displaced` names the stock sequences that lost their index),
 * only those displaced stock duplicates have their primary activity taken away; the sequences that
 * replaced them (and other variants the item itself uses) keep theirs. Without `displaced`, as in
 * Dota 2 Mod Manager's asModel, plain siblings of the modified sequences lose the shared activities.
 * All modifiers are handled together: a sequence tagged `arcana` must not become a plain sibling of
 * `arcana_style` in a second pass and lose the activity it just gained (Juggernaut's `arcana_spawn`
 * lost ACT_DOTA_SPAWN that way).
 */
function playWithout(
  list: Kv3Node[],
  modifiers: string[],
  nameKey: 'm_sName' | 'm_name',
  displaced?: Set<string>,
): boolean {
  const active = new Set(modifiers.filter(Boolean).map((m) => m.toLowerCase()))
  if (active.size === 0) return false
  const activities = (x: Kv3Node) => {
    const a = x.kind === 'object' ? x.members.get('m_activityArray') : undefined
    return a?.kind === 'array' ? a : null
  }
  const isAct = (a: Kv3Node) => nameOf(a).startsWith('ACT_')
  const isActName = (n: string) => n.startsWith('ACT_')
  const nameOfItem = (x: Kv3Node) => {
    const v = x.kind === 'object' ? x.members.get(nameKey) : undefined
    return v?.kind === 'string' ? v.value.toLowerCase() : ''
  }
  const keyOf = (names: string[]) => [...new Set(names.map((n) => n.toLowerCase()))].sort().join('|')
  const needed = new Set<Kv3Node>()
  const takenPure = new Set<string>()
  const neededEffectiveKeys = new Set<string>()
  for (const x of list) {
    const acts = activities(x)
    if (!acts?.items.some((a) => active.has(nameOf(a).toLowerCase()))) continue
    needed.add(x)
    const effective = acts.items.map(nameOf).filter((n) => n && !active.has(n.toLowerCase()))
    const hasModifier = effective.some((n) => !n.startsWith('ACT_'))
    neededEffectiveKeys.add(keyOf(effective))
    if (!hasModifier) for (const n of effective) if (n.startsWith('ACT_')) takenPure.add(n.toLowerCase())
  }
  for (const x of list) {
    const acts = activities(x)
    if (!acts) continue
    if (displaced) {
      // Stock-position sequences stay protected; `displaced` lists the sequences that must not
      // keep their activities: stock leftovers and, when Golden Ripper equips harpoon clips,
      // the arcana plain rare-idle/attack/loadout variants (including ones that used another
      // equipped modifier such as arcana_back or pudge_ti7_immortal).
      if (displaced.has(nameOfItem(x))) acts.items = acts.items.filter((a) => !isAct(a))
      continue
    }
    if (needed.has(x)) continue
    const names = acts.items.map(nameOf)
    if (names.some((n) => !isActName(n))) {
      // A sibling with modifiers competes only when its whole activity set equals one the item
      // just turned on (e.g. stock loadout_spawn [SPAWN, loadout] vs arcana loadout_spawn).
      if (neededEffectiveKeys.has(keyOf(names))) {
        acts.items = acts.items.filter((a) => !isAct(a))
      }
    } else {
      acts.items = acts.items.filter((a) => !takenPure.has(nameOf(a).toLowerCase()))
    }
  }
  // Strip the active modifiers from the sequences that need them.
  for (const x of needed) {
    const acts = activities(x)!
    acts.items = acts.items.filter((a) => !active.has(nameOf(a).toLowerCase()))
  }
  return needed.size > 0
}

/**
 * `file` with the given activity modifiers taken off its animations (ASEQ/ANIM), so the hero
 * plays the animation that the game picks when the item's activity modifier is switched on.
 */
export function asModel(file: Buffer, modifiers: string[], displaced?: Iterable<string>): Buffer {
  let out = file
  const active = modifiers.filter(Boolean)
  if (!active.length) return out
  const gone = displaced ? new Set([...displaced].map((n) => n.toLowerCase())) : undefined
  for (const [blockName, listKey, nameKey] of [
    ['ASEQ', 'm_localS1SeqDescArray', 'm_sName'],
    ['ANIM', 'm_animArray', 'm_name']
  ] as const) {
    if (!resourceBlocks(out).some((b) => b.name === blockName)) continue
    const block = resourceBlock(out, blockName)
    const kv = readKv3(block.data)
    const list = kv.root.kind === 'object' ? kv.root.members.get(listKey) : undefined
    if (list?.kind === 'array' && playWithout(list.items, active, nameKey, gone)) out = block.replace(writeKv3(kv))
  }
  return out
}
