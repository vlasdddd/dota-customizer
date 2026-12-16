/**
 * What a `particle_create` system needs from the model it is attached to.
 *
 * - `C_INIT_CreateOnModel` reads the model surface: it needs the surface hitboxes
 *   (`model-hitboxes.ts`) on the model that hosts it.
 * - Snapshot systems (`m_hSnapshot`, `C_INIT_InitSkinnedPositionFromCPSnapshot`,
 *   `C_OP_SnapshotRigidSkinToBones`) skin their particles to bones of the host model's skeleton.
 *   Some snapshots bind to the hero body's skeleton (most immortal ambient effects), others to the
 *   item model's own bones (e.g. Venomancer's Aktok's Emissaries). The host is chosen by which
 *   model's skeleton holds the snapshot bones, so both kinds play where they were authored.
 * - Attachment drivers (`m_attachmentName`) name points the particle places its emitters on. With
 *   model combining off a particle on the hero body sees only the hero body's own attachments, and
 *   one on a wearable sees that wearable's attachments; the installer copies missing attachment
 *   definitions between the two models when the host skeleton has the attachment's bones.
 */
import { readKv3, type Kv3Node } from './kv3'
import { resourceBlock } from './resource'

interface ParticleArchive {
  has(p: string): boolean
  read?(p: string): Buffer | null
}

export interface ParticleFacts {
  surface: boolean
  snapshot: boolean
  selfWithWearables: boolean
  attachments: Set<string>
  entities: Set<string>
  snapshots: Set<string>
  snapshotBones: Set<string>
}

export function emptyParticleFacts(): ParticleFacts {
  return {
    surface: false,
    snapshot: false,
    selfWithWearables: false,
    attachments: new Set(),
    entities: new Set(),
    snapshots: new Set(),
    snapshotBones: new Set()
  }
}

function compiled(p: string): string {
  const clean = p.trim().replace(/\\/g, '/').toLowerCase()
  return clean.endsWith('_c') ? clean : `${clean}_c`
}

/** Bones a `.vsnap_c` snapshot skins to (its DATA block's `string_list`). */
export function snapshotBoneNames(snapshot: Buffer): string[] {
  try {
    const root = readKv3(resourceBlock(snapshot, 'DATA').data).root
    if (root.kind !== 'object') return []
    const list = root.members.get('string_list')
    if (list?.kind !== 'array') return []
    return list.items.flatMap((x) => (x.kind === 'string' && x.value ? [x.value.toLowerCase()] : []))
  } catch {
    return []
  }
}

function inspectTree(kvFile: Buffer, archive: ParticleArchive, snapshotBonesCache: Map<string, string[]>): ParticleFacts {
  const facts = emptyParticleFacts()
  let kv
  try {
    kv = readKv3(resourceBlock(kvFile, 'DATA').data)
  } catch {
    return facts
  }
  const seen = new Set<Kv3Node>()
  const addSnapshot = (raw: string): void => {
    const key = compiled(raw)
    facts.snapshots.add(key)
    if (!snapshotBonesCache.has(key)) {
      const bytes = archive.read?.(key) ?? null
      snapshotBonesCache.set(key, bytes ? snapshotBoneNames(bytes) : [])
    }
    for (const bone of snapshotBonesCache.get(key) || []) facts.snapshotBones.add(bone)
  }
  const walk = (n: Kv3Node | undefined): void => {
    if (!n || seen.has(n)) return
    seen.add(n)
    if (n.kind === 'object') {
      const cls = n.members.get('_class')
      if (cls?.kind === 'string') {
        if (cls.value === 'C_INIT_CreateOnModel') facts.surface = true
        if (/snapshot/i.test(cls.value)) facts.snapshot = true
      }
      for (const [k, v] of n.members) {
        if (k === '_class') continue
        if (v.kind === 'string') {
          if (k === 'm_attachmentName' && v.value) facts.attachments.add(v.value.toLowerCase())
          if (k === 'm_entityName' && v.value) {
            facts.entities.add(v.value)
            if (v.value === 'self_with_wearables') facts.selfWithWearables = true
          }
          if (k === 'm_hSnapshot' && v.value) {
            facts.snapshot = true
            addSnapshot(v.value)
          }
        } else {
          walk(v)
        }
      }
    } else if (n.kind === 'array') {
      for (const x of n.items) walk(x)
    }
  }
  walk(kv.root)
  return facts
}

function mergeFacts(into: ParticleFacts, from: ParticleFacts): void {
  into.surface = into.surface || from.surface
  into.snapshot = into.snapshot || from.snapshot
  into.selfWithWearables = into.selfWithWearables || from.selfWithWearables
  for (const x of from.attachments) into.attachments.add(x)
  for (const x of from.entities) into.entities.add(x)
  for (const x of from.snapshots) into.snapshots.add(x)
  for (const x of from.snapshotBones) into.snapshotBones.add(x)
}

function scan(
  archive: ParticleArchive,
  path: string,
  cache: Map<string, ParticleFacts>,
  snapshotBonesCache: Map<string, string[]>,
  depth = 0,
  visiting = new Set<string>()
): ParticleFacts {
  const key = compiled(path)
  const cached = cache.get(key)
  if (cached) return cached
  const empty = emptyParticleFacts()
  if (depth > 8 || visiting.has(key) || !archive.read) return empty
  visiting.add(key)
  const bytes = archive.read(key)
  if (!bytes) {
    visiting.delete(key)
    return empty
  }
  const out = inspectTree(bytes, archive, snapshotBonesCache)
  try {
    const kv = readKv3(resourceBlock(bytes, 'DATA').data)
    const root = kv.root
    if (root.kind === 'object') {
      const ch = root.members.get('m_Children')
      if (ch?.kind === 'array') {
        for (const item of ch.items) {
          if (item.kind !== 'object') continue
          const ref = item.members.get('m_ChildRef')
          if (ref?.kind === 'string' && ref.value) {
            mergeFacts(out, scan(archive, ref.value, cache, snapshotBonesCache, depth + 1, visiting))
          }
        }
      }
    }
  } catch { /* no children */ }
  visiting.delete(key)
  cache.set(key, out)
  return out
}

/** Everything a particle tree requires of its host model; cached by `cache`. */
export function particleFacts(
  archive: ParticleArchive,
  particlePath: string,
  cache = new Map<string, ParticleFacts>(),
  snapshotBonesCache = new Map<string, string[]>()
): ParticleFacts {
  return scan(archive, particlePath, cache, snapshotBonesCache)
}

/** True when the particle tree contains C_INIT_CreateOnModel (needs surface hitboxes). */
export function particleNeedsSurface(
  archive: ParticleArchive,
  particlePath: string,
  cache = new Map<string, ParticleFacts>()
): boolean {
  return particleFacts(archive, particlePath, cache).surface
}

/** True when the particle tree skins to skeleton bones and needs the hero body's skeleton. */
export function particleNeedsHeroEntity(
  archive: ParticleArchive,
  particlePath: string,
  cache = new Map<string, ParticleFacts>()
): boolean {
  return particleFacts(archive, particlePath, cache).snapshot
}
