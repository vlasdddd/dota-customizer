/**
 * Attachment points of compiled models, and copying missing ones between models.
 *
 * A `particle_create` system names attachment points on the hero or on the wearable it comes from
 * (e.g. Magus Accord's ambient glows on `attach_hand_l` / `attach_hand_r`, the Dark Artistry Cape's
 * ambient on `attach_spine`). With model combining off (`dota_combine_models 0`) each wearable is
 * drawn as its own model, so a particle hosted on the hero body only sees the hero body's own
 * attachments. Copying the needed attachment definitions from the item model into the hero body
 * (or the other way around) gives the hosted particle the points it was authored for.
 *
 * Attachments live in every MDAT block of a model (`m_attachments`). Each is a keyed node whose
 * `m_influenceNames` name the skeleton bones it is attached to; the bones must exist on the host
 * model's skeleton for the attachment to follow the animation.
 */
import { readKv3, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock, resourceBlocks } from './resource'

type AttNode = Extract<Kv3Node, { kind: 'object' }>

interface SourceAttachment {
  node: AttNode
  kv: Kv3Block
}

const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined)

function nodes(model: Buffer | null): Array<{ block: number; kv: Kv3Block }> {
  if (!model) return []
  const out: Array<{ block: number; kv: Kv3Block }> = []
  const count = resourceBlocks(model).filter((b) => b.name === 'MDAT').length
  for (let i = 0; i < count; i++) {
    try {
      out.push({ block: i, kv: readKv3(resourceBlock(model, 'MDAT', i).data) })
    } catch { /* older binary mesh layout */ }
  }
  return out
}

function attachmentKey(node: Kv3Node): string {
  const k = member(node, 'key')
  return k?.kind === 'string' ? k.value.toLowerCase() : ''
}

function attachmentBoneNames(node: Kv3Node): string[] {
  const value = member(node, 'value')
  const names = member(value, 'm_influenceNames')
  if (names?.kind !== 'array') return []
  return names.items.flatMap((x) => (x.kind === 'string' && x.value ? [x.value.toLowerCase()] : []))
}

/** Attachment name (lowercased) → skeleton bones its influence names use, from all MDAT blocks. */
export function modelAttachmentBones(model: Buffer | null): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const { kv } of nodes(model)) {
    const list = member(kv.root, 'm_attachments')
    if (list?.kind !== 'array') continue
    for (const a of list.items) {
      if (a.kind !== 'object') continue
      const name = attachmentKey(a)
      if (name && !out.has(name)) out.set(name, attachmentBoneNames(a))
    }
  }
  return out
}

/** Names of all attachment points in a model (lowercased). */
export function modelAttachmentNames(model: Buffer | null): Set<string> {
  return new Set(modelAttachmentBones(model).keys())
}

/** Skeleton bone names of a compiled model (lowercased), from its DATA block. */
export function modelBoneNames(model: Buffer | null): Set<string> {
  const out = new Set<string>()
  if (!model) return out
  try {
    const root = readKv3(resourceBlock(model, 'DATA').data).root
    const sk = member(root, 'm_modelSkeleton')
    const list = member(sk, 'm_boneName')
    if (list?.kind !== 'array') return out
    for (const x of list.items) if (x.kind === 'string' && x.value) out.add(x.value.toLowerCase())
  } catch { /* unreadable model */ }
  return out
}

/** A KV3 node copied into another block: numeric cells become raw bytes so they survive the move. */
function cloneNode(n: Kv3Node, source: Kv3Block): Kv3Node {
  const flag = n.flag !== undefined ? { flag: n.flag } : {}
  switch (n.kind) {
    case 'number': {
      const raw = n.raw ?? (n.cell ? source.buffers[n.cell.buffer].subarray(n.cell.offset, n.cell.offset + n.cell.width) : undefined)
      return { kind: 'number', type: n.type, cell: null, typeAt: null, raw: raw ? Buffer.from(raw) : undefined, ...flag }
    }
    case 'other':
      return { kind: 'other', type: n.type, value: n.value, ...flag }
    case 'string':
      return { kind: 'string', value: n.value, ...flag }
    case 'blob':
      return { kind: 'blob', data: Buffer.from(n.data), ...flag }
    case 'array':
      return {
        kind: 'array',
        items: n.items.map((x) => cloneNode(x, source)),
        ...(n.element ? { element: { ...n.element } } : {}),
        ...(n.type !== undefined ? { type: n.type } : {}),
        ...flag
      }
    case 'object':
      return {
        kind: 'object',
        members: new Map([...n.members].map(([k, v]) => [k, cloneNode(v, source)])),
        ...flag
      }
  }
}

/**
 * `model` with the listed attachment definitions copied from `sources` (first source that has each
 * name wins). Attachments the model already has are left untouched. Additions go into every MDAT
 * block of the model, as Valve writes the list into each LOD block.
 */
export function withAttachments(model: Buffer, sources: Array<{ model: Buffer | null; names: string[] }>): Buffer {
  const wanted = new Set(sources.flatMap((s) => s.names.map((n) => n.toLowerCase())))
  if (!wanted.size) return model
  const available = new Map<string, SourceAttachment>()
  for (const source of sources) {
    for (const { kv } of nodes(source.model)) {
      const list = member(kv.root, 'm_attachments')
      if (list?.kind !== 'array') continue
      for (const a of list.items) {
        if (a.kind !== 'object') continue
        const name = attachmentKey(a)
        if (name && wanted.has(name) && !available.has(name)) available.set(name, { node: a, kv })
      }
    }
  }
  if (!available.size) return model
  let out = model
  const blocks = resourceBlocks(model).filter((b) => b.name === 'MDAT').length
  for (let i = 0; i < blocks; i++) {
    try {
      const block = resourceBlock(out, 'MDAT', i)
      const kv = readKv3(block.data)
      if (kv.root.kind !== 'object') continue
      let list = kv.root.members.get('m_attachments')
      if (!list || list.kind !== 'array') {
        list = { kind: 'array', items: [], type: 8 }
        kv.root.members.set('m_attachments', list)
      }
      const present = new Set(list.items.map(attachmentKey).filter(Boolean))
      let changed = false
      for (const [name, src] of available) {
        if (present.has(name)) continue
        list.items.push(cloneNode(src.node, src.kv))
        present.add(name)
        changed = true
      }
      if (changed) out = block.replace(writeKv3(kv))
    } catch { /* a block this cannot read is left as it was */ }
  }
  return out
}
