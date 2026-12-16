/**
 * Item sounds and hero voice lines without equipping the item.
 *
 * The game client only gets the NAME of a sound event from the server and plays what its own
 * `soundevents/*.vsndevts_c` files say that event is. So an item's `sound` modifiers (e.g. Shadow
 * Fiend's Requiem / Shadowraze) and its arcana voice lines are installed by rewriting those files:
 * - `sound` / `chatwheel` swaps: copy the item's event definition over the stock event's definition;
 * - `response_criteria`: rewrite the hero's `response_rules_<hero>.vrr_c` mapping so every plain
 *   voice line plays the arcana line said in the same situation (see voiceSwaps).
 *
 * Adapted from Dota 2 Mod Manager (GPL-3.0-or-later), src/item-sounds.ts.
 */
import type { VpkArchive } from './vpk'
import { readKv3, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { dataBlock, resourceBlock } from './resource'

/** An event to play as another: the stock event the game names, and the item's event to hear. */
export interface SoundSwap {
  sound: string
  as: string
}

/** A response criterion an item sets for a hero ("customresponse" = "arcana"). */
export interface VoiceCue {
  hero: string
  key: string
  value: string
  /** a persona's voice replaces the whole plain voice, not just matching situations */
  whole?: boolean
}

type Obj = Extract<Kv3Node, { kind: 'object' }>

const str = (n: Kv3Node | undefined, key: string): string => {
  const v = n?.kind === 'object' ? n.members.get(key) : undefined
  return v?.kind === 'string' ? v.value : ''
}
const list = (n: Kv3Node | undefined, key: string): Kv3Node[] => {
  const v = n?.kind === 'object' ? n.members.get(key) : undefined
  return v?.kind === 'array' ? v.items : []
}

/** A node out of one block copied so it can be put into another block (numbers carry their raw bytes). */
export function detached(kv: Kv3Block, n: Kv3Node): Kv3Node {
  switch (n.kind) {
    case 'object':
      return { ...n, members: new Map([...n.members].map(([k, v]) => [k, detached(kv, v)])) }
    case 'array':
      return { ...n, items: n.items.map((x) => detached(kv, x)) }
    case 'number': {
      const raw = n.raw ?? (n.cell ? Buffer.from(kv.buffers[n.cell.buffer].subarray(n.cell.offset, n.cell.offset + n.cell.width)) : undefined)
      return { ...n, cell: null, typeAt: null, ...(raw ? { raw } : {}) }
    }
    default:
      return { ...n }
  }
}

/** The rules file of a hero: response_rules_<name>, spelt with or without underscores (drowranger). */
function rulesOf(archive: VpkArchive, hero: string): Kv3Node | null {
  const name = hero.toLowerCase().replace(/^npc_dota_hero_/, '')
  for (const n of [name, name.replace(/_/g, '')]) {
    const file = archive.read(`scripts/talker/response_rules_${n}.vrr_c`)
    if (file) {
      try {
        return readKv3(dataBlock(file).data).root
      } catch {
        return null
      }
    }
  }
  return null
}

/**
 * The plain lines of a hero, each as the item's line for the same situation: finds response groups
 * that require the item's criterion and maps each plain group's SPEAK lines to the matching arcana
 * group's lines (same other requirements, or same concept with fewest extra requirements).
 */
export function voiceSwaps(rules: Kv3Node, cue: Pick<VoiceCue, 'key' | 'value' | 'whole'>): SoundSwap[] {
  const criteria = list(rules, 'm_Requirements')
  const named = (expr: string) => new Set(criteria
    .filter((c) => str(c, 'm_matchKey').toLowerCase() === cue.key.toLowerCase() && str(c, 'm_matchExpr') === expr)
    .map((c) => str(c, 'm_name')))
  const is = named(cue.value)
  const isNot = named(`!=${cue.value}`)
  if (!is.size) return []
  const keyed = new Set(cue.whole ? criteria.filter((c) => str(c, 'm_matchKey').toLowerCase() === cue.key.toLowerCase()).map((c) => str(c, 'm_name')) : [])
  const groups = list(rules, 'm_ResponseGroups').map((g) => {
    const req = list(g.kind === 'object' ? g.members.get('m_pEmbeddedRule') : undefined, 'm_Requirements')
      .map((r) => (r.kind === 'string' ? r.value : ''))
    const rest = req.filter((r) => !is.has(r) && !isNot.has(r) && !keyed.has(r))
    return {
      item: req.some((r) => is.has(r)),
      concept: req[0] || '',
      rest: new Set(rest),
      key: [...rest].sort().join('|'),
      lines: list(g, 'm_responses').filter((r) => str(r, 'm_type') === 'SPEAK').map((r) => str(r, 'm_value')).filter(Boolean)
    }
  }).filter((g) => g.lines.length)
  const own = groups.filter((g) => g.item)
  const out = new Map<string, string>()
  for (const plain of groups.filter((g) => !g.item)) {
    const twin = own.find((g) => g.key === plain.key)
      ?? own.filter((g) => g.concept === plain.concept && [...plain.rest].every((r) => g.rest.has(r)))
        .sort((a, b) => a.rest.size - b.rest.size)[0]
      ?? (cue.whole ? own : []).filter((g) => g.concept === plain.concept && [...g.rest].every((r) => plain.rest.has(r)))
        .sort((a, b) => b.rest.size - a.rest.size)[0]
    if (!twin) continue
    plain.lines.forEach((line, i) => { if (!out.has(line)) out.set(line, twin.lines[i % twin.lines.length]) })
  }
  return [...out].map(([sound, as]) => ({ sound, as }))
}

/**
 * The soundevents files that make these swaps and voices, each rewritten once with all changes.
 * Events not present in the game are skipped. Returns compiled VPK entries ready for the pak.
 */
export function buildSoundEntries(archive: VpkArchive, swaps: SoundSwap[], cues: VoiceCue[]): Array<{ path: string; data: Buffer }> {
  const all: SoundSwap[] = [...swaps]
  for (const cue of cues) {
    const rules = rulesOf(archive, cue.hero)
    if (rules) all.push(...voiceSwaps(rules, cue))
  }
  if (all.length === 0) return []

  const files = new Map<string, { raw: Buffer; kv: Kv3Block }>()
  const homes = new Map<string, string[]>()
  const events = archive.list().map((e) => e.path).filter((p) => p.startsWith('soundevents/') && p.endsWith('.vsndevts_c'))
  for (const p of events) {
    try {
      const raw = archive.read(p)
      if (!raw) continue
      const kv = readKv3(dataBlock(raw).data)
      files.set(p, { raw, kv })
      if (kv.root.kind === 'object') {
        for (const k of kv.root.members.keys()) homes.set(k, [...(homes.get(k) || []), p])
      }
    } catch { /* a file the reader cannot open has no event anyone can swap */ }
  }
  // the item's events as the game has them, before any swap overwrites one of them
  const original = new Map<string, Kv3Node>()
  for (const { as } of all) {
    const from = homes.get(as)?.[0]
    if (from && !original.has(as)) {
      const f = files.get(from)!
      original.set(as, detached(f.kv, (f.kv.root as Obj).members.get(as)!))
    }
  }
  const changed = new Set<string>()
  for (const { sound, as } of all) {
    const event = original.get(as)
    if (!event || sound === as) continue
    for (const at of homes.get(sound) || []) {
      const f = files.get(at)
      if (f?.kv.root.kind === 'object') {
        f.kv.root.members.set(sound, event)
        changed.add(at)
      }
    }
  }
  return [...changed].map((p) => {
    const f = files.get(p)!
    return { path: p, data: resourceBlock(f.raw, 'DATA').replace(writeKv3(f.kv)) }
  })
}
