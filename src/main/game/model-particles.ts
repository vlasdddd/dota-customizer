/**
 * Ambient particles attached directly to a compiled model via its KV3 `particle_cfg_list`.
 *
 * A model's key values (`m_modelInfo.m_keyValueText`) can list particle systems (`particle_cfg_list`);
 * the game starts them on the model with the `preview` control point configuration (which binds
 * control points to the model's attachment points). That is the file-only way to reproduce an
 * item's `particle_create` modifiers without editing the item table: put the particle list into the
 * wearable/hero model that is written under the stock path.
 *
 * Adapted from Dota 2 Mod Manager (GPL-3.0-or-later), src/model-particles.ts.
 */
import { readKv3, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { buildResourceFile, encodeReferences, references, resourceBlock, resourceBlocks, withReferences } from './resource'

const LIST = /(^|[\s{,])particle_cfg_list\s*=\s*\[[\s\S]*?\n?\s*\]\s*,?/

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)

/** The key values' list of these systems, as the game's own models write it. */
function listText(paths: string[]): string {
  const rows = paths
    .map((p) => `\t\t{\n\t\t\tname = resource:"${p.replace(/_c$/i, '')}"\n\t\t\tconfig = "preview"\n\t\t},\n`)
    .join('')
  return `particle_cfg_list = \n\t[\n${rows}\t]`
}

/** `text` with its particle list replaced by these systems; a text of the KV3 kind stays one. */
export function keyValuesWithParticles(text: string, paths: string[]): string {
  const list = listText(paths)
  if (LIST.test(text)) return text.replace(LIST, (_m, before: string) => `${before}${list}`)
  const open = text.lastIndexOf('}')
  if (open < 0) {
    return `<!-- kv3 encoding:text:version{e21c7f3c-8a33-41c5-9977-a76d3a32aa0d} format:generic:version{7412167c-06e9-4698-aff2-e63eb59037e7} -->\n{\n\t${list}\n}\n`
  }
  return `${text.slice(0, open)}\t${list}\n${text.slice(open)}`
}

/** Read only the authored ambient list from the model's KV3 text. */
export function keyValueParticles(text: string): { path: string; config: string }[] {
  const list = LIST.exec(text)?.[0] ?? ''
  return [...list.matchAll(/\{([^{}]*)\}/g)].flatMap(([, row]) => {
    const path = /\bname\s*=\s*(?:resource\s*:\s*)?"(particles\/[\w/.-]+\.vpcf)"/i.exec(row)?.[1]
    const config = /\bconfig\s*=\s*"([^"]*)"/i.exec(row)?.[1] || ''
    return path ? [{ path: path.toLowerCase(), config }] : []
  })
}

/** Ambient systems authored on a compiled model. */
export function modelParticleEntries(model: Buffer | null): ReturnType<typeof keyValueParticles> {
  if (!model) return []
  try {
    const kv = readKv3(resourceBlock(model, 'DATA').data)
    const text = member(member(kv.root, 'm_modelInfo'), 'm_keyValueText')
    return text?.kind === 'string' ? keyValueParticles(text.value) : []
  } catch {
    return []
  }
}

/** Existing particle list plus these systems, without duplicates. */
export function keyValuesWithMoreParticles(text: string, paths: string[]): string {
  const had = new Set(keyValueParticles(text).map((l) => l.path))
  const fresh = paths.map((p) => p.replace(/_c$/i, '').toLowerCase()).filter((p) => !had.has(p))
  if (!fresh.length) return text
  const list = LIST.exec(text)
  if (!list) return keyValuesWithParticles(text, fresh)
  const at = list.index + list[0].lastIndexOf(']')
  if (at < list.index) return text
  const rows = fresh
    .map((p) => `\t\t{\n\t\t\tname = resource:"${p}"\n\t\t\tconfig = "preview"\n\t\t},\n`)
    .join('')
  const before = text.slice(0, at).trimEnd()
  return `${before}${before.endsWith('}') ? ',' : ''}\n${rows}\t${text.slice(at)}`
}

/**
 * A compiled particle with additional child systems appended to its `m_Children`, and named in its
 * RERL block. Used to make the stock selection ring (particles/ui_mouseactions/selected_ring.vpcf_c)
 * also draw the chosen Diretide emblem under the selected hero.
 */
export function addParticleChildren(particle: Buffer, children: string[]): Buffer | null {
  try {
    const block = resourceBlock(particle, 'DATA')
    const kv = readKv3(block.data)
    const list = member(kv.root, 'm_Children')
    if (list?.kind !== 'array') return null
    const first = list.items.find(
      (item): item is Extract<Kv3Node, { kind: 'object' }> =>
        item.kind === 'object' && item.members.get('m_ChildRef')?.kind === 'string'
    )
    if (!first) return null
    const ref0 = first.members.get('m_ChildRef') as Extract<Kv3Node, { kind: 'string' }>
    const existing = new Set(
      list.items
        .map((item) => (item.kind === 'object' && item.members.get('m_ChildRef')?.kind === 'string' ? (item.members.get('m_ChildRef') as { value: string }).value.toLowerCase() : ''))
        .filter(Boolean)
    )
    const added: string[] = []
    for (const raw of children) {
      const ref = raw.replace(/_c$/i, '').replace(/\\/g, '/').toLowerCase()
      if (existing.has(ref)) continue
      existing.add(ref)
      // A clean child row: do not inherit m_bEndCap / m_flDelay / m_bDisableChild from whatever
      // child happened to be first (Windrunner's first attack child is an endcap, which made the
      // added emblem modifier run only at projectile end and left a small emblem after each shot).
      const members = new Map<string, Kv3Node>([['m_ChildRef', { ...ref0, value: ref }]])
      list.items.push({ kind: 'object', members })
      added.push(ref)
    }
    const out = block.replace(writeKv3(kv))
    if (!added.length) return out
    try {
      return withReferences(out, added)
    } catch {
      return out
    }
  } catch {
    return null
  }
}

/**
 * A minimal wrapper particle from `template` (the game's empty attack particle system) whose only
 * content is `m_Children` naming `children`: used to put an attack modifier effect and the original
 * hero attack particle side by side under the hero's stock projectile particle path.
 */
export function particleWrapper(template: Buffer, children: string[]): Buffer | null {
  try {
    const block = resourceBlock(template, 'DATA')
    const kv = readKv3(block.data)
    if (kv.root.kind !== 'object') return null
    const refs = children.map((c) => c.replace(/_c$/i, '').replace(/\\/g, '/').toLowerCase())
    const items: Kv3Node[] = refs.map((ref) => ({
      kind: 'object',
      members: new Map<string, Kv3Node>([['m_ChildRef', { kind: 'string', value: ref }]])
    }))
    kv.root.members.set('m_Children', { kind: 'array', items, element: { type: 9 } })
    const data = writeKv3(kv)
    const rawBlocks = resourceBlocks(template)
    const red2 = rawBlocks.find((b) => b.name === 'RED2')
    const tableStart = 8 + template.readUInt32LE(8)
    const header = template.subarray(0, tableStart)
    // Same block order as Valve/D2MM compiled particles: RERL, RED2, DATA.
    return buildResourceFile(header, [
      { name: 'RERL', data: encodeReferences(refs) },
      ...(red2 ? [{ name: 'RED2', data: template.subarray(red2.at, red2.at + red2.size) }] : []),
      { name: 'DATA', data }
    ])
  } catch {
    return null
  }
}

/** Existing particle references (used by the installer to detect self-referencing wrappers). */
export function particleReferences(particle: Buffer): string[] {
  try {
    return references(particle)
  } catch {
    return []
  }
}

/**
 * `model` with these particle systems attached to its `particle_cfg_list`, keeping any list the
 * model already has, and naming them in its RERL reference block. Returns null when the model's
 * DATA block cannot be read or has no key-value text field.
 */
export function withParticles(model: Buffer, paths: string[]): Buffer | null {
  try {
    const block = resourceBlock(model, 'DATA')
    const kv = readKv3(block.data)
    const text = member(member(kv.root, 'm_modelInfo'), 'm_keyValueText')
    if (text?.kind !== 'string') return null
    text.value = keyValuesWithMoreParticles(text.value, paths)
    const out = block.replace(writeKv3(kv))
    try {
      return withReferences(out, paths)
    } catch {
      return out
    }
  } catch {
    return null
  }
}
