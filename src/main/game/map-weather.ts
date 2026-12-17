import { numberOf, readKv3, type Kv3Block, type Kv3Node } from './kv3'
import { writeKv3 } from './kv3-write'
import { resourceBlock } from './resource'

const OWN_FIELDS = new Set([
  'classname', 'targetname', 'weather_type', 'weather_effect', 'origin', 'angles', 'scales',
  'inner_radius', 'outer_radius', 'compile_source_id', 'hammerUniqueId', 'preview_day_or_night',
  'height_fog_textureOpacity', 'fog_flow_map_texture', 'water_flow_map_texture'
])
const LIGHTINFO = 'ent_dota_lightinfo'
const ZONES = new Set(['RF', 'RB', 'DF', 'DT'])

type WeatherProfile = { kv: Kv3Block; values: Kv3Node }

const member = (node: Kv3Node | undefined, key: string): Kv3Node | undefined =>
  node?.kind === 'object' ? node.members.get(key) : undefined
const items = (node: Kv3Node | undefined): Kv3Node[] => node?.kind === 'array' ? node.items : []
const text = (node: Kv3Node | undefined): string => node?.kind === 'string' ? node.value : ''

function valuesOf(entity: Kv3Node): Kv3Node | undefined {
  return member(member(entity, 'keyValues3Data'), 'values')
}

function isLightinfo(values: Kv3Node | undefined): boolean {
  return text(member(values, 'classname')) === LIGHTINFO
}

function weatherType(kv: Kv3Block, values: Kv3Node): number {
  const node = member(values, 'weather_type')
  if (node?.kind === 'string') {
    const parsed = Number(node.value.trim())
    return Number.isFinite(parsed) ? Math.trunc(parsed) : 0
  }
  return node?.kind === 'number' ? Math.trunc(numberOf(kv, node)) : 0
}

function zoneOf(values: Kv3Node): string {
  const target = text(member(values, 'targetname'))
  const at = target.lastIndexOf('_')
  return at < 0 ? '' : target.slice(at + 1).toUpperCase()
}

/** Deep copy a KV3 subtree and detach number bytes from their original resource buffer. */
function detached(kv: Kv3Block, node: Kv3Node): Kv3Node {
  if (node.kind === 'number') {
    const raw = node.raw ?? (node.cell
      ? Buffer.from(kv.buffers[node.cell.buffer].subarray(node.cell.offset, node.cell.offset + node.cell.width))
      : undefined)
    return {
      kind: 'number',
      type: node.type,
      cell: null,
      typeAt: null,
      ...(raw ? { raw: Buffer.from(raw) } : {}),
      ...(node.flag !== undefined ? { flag: node.flag } : {})
    }
  }
  if (node.kind === 'object') {
    return { ...node, members: new Map([...node.members].map(([key, value]) => [key, detached(kv, value)])) }
  }
  if (node.kind === 'array') {
    return { ...node, items: node.items.map((value) => detached(kv, value)) }
  }
  return { ...node }
}

function zeroWeatherType(kv: Kv3Block, values: Kv3Node): void {
  const node = member(values, 'weather_type')
  if (node?.kind === 'string') {
    node.value = '0'
  } else if (node?.kind === 'number') {
    if (node.raw) node.raw.fill(0)
    else node.type = ({ 16: 15, 18: 17, 27: 26 } as Record<number, number>)[node.type] ?? node.type
  } else if (values.kind === 'object') {
    values.members.set('weather_type', { kind: 'string', value: '0' })
  }
}

/** Weather-specific lighting/fog profile per map zone, read from Dota's installed default map. */
export function weatherProfiles(lumps: Buffer[], weatherTypeId: number): Map<string, WeatherProfile> {
  const result = new Map<string, WeatherProfile>()
  for (const file of lumps) {
    let kv: Kv3Block
    try { kv = readKv3(resourceBlock(file, 'DATA').data) } catch { continue }
    for (const entity of items(member(kv.root, 'm_entityKeyValues'))) {
      const values = valuesOf(entity)
      if (!values || !isLightinfo(values) || weatherType(kv, values) !== weatherTypeId) continue
      const zone = zoneOf(values)
      if (ZONES.has(zone) && !result.has(zone)) result.set(zone, { kv, values })
    }
  }
  return result
}

/** Null if the map already has everyday zones; otherwise the first available weather to clone. */
export function weatherFallbackType(lumps: Buffer[]): number | null {
  const types: number[] = []
  for (const file of lumps) {
    let kv: Kv3Block
    try { kv = readKv3(resourceBlock(file, 'DATA').data) } catch { continue }
    for (const entity of items(member(kv.root, 'm_entityKeyValues'))) {
      const values = valuesOf(entity)
      if (values && isLightinfo(values)) types.push(weatherType(kv, values))
    }
  }
  if (types.some((type) => type === 0 || type === -1)) return null
  const positive = types.filter((type) => type > 0)
  return positive.length ? Math.min(...positive) : null
}

/**
 * Put the selected Dota weather in everyday map light zones. The map's own weather-specific
 * zone supplies its matching fog/light settings; the particle path is an installed game resource.
 */
export function applyWeatherToEntityLump(
  file: Buffer,
  particle: string,
  profiles: Map<string, WeatherProfile>,
  fallbackType: number | null,
  weatherTypeId: number | null = null
): { data: Buffer; zones: number } {
  const block = resourceBlock(file, 'DATA')
  const kv = readKv3(block.data)
  const entityList = member(kv.root, 'm_entityKeyValues')
  if (entityList?.kind !== 'array') return { data: file, zones: 0 }

  if (fallbackType !== null) {
    const copies: Kv3Node[] = []
    entityList.items.forEach((entity, index) => {
      const values = valuesOf(entity)
      if (!values || !isLightinfo(values) || weatherType(kv, values) !== fallbackType) return
      const copy = detached(kv, entity)
      const copyValues = valuesOf(copy)
      if (copyValues?.kind === 'object') {
        zeroWeatherType(kv, copyValues)
        const zone = zoneOf(values)
        copyValues.members.set('targetname', { kind: 'string', value: `dc_weather_${index}_${zone}` })
        copyValues.members.delete('compile_source_id')
      }
      copies.push(copy)
    })
    entityList.items.push(...copies)
  }

  let zones = 0
  for (const entity of entityList.items) {
    const values = valuesOf(entity)
    if (!values || !isLightinfo(values) || values.kind !== 'object') continue
    const type = weatherType(kv, values)
    const everyday = type === 0 || type === -1
    // The everyday zone draws the weather without a weather item equipped; the selected
    // weather's own zone is the one active when that weather is selected, so it gets the
    // effect too (e.g. in local training/demo modes).
    const selectedWeatherZone = weatherTypeId !== null && type === weatherTypeId
    if (!everyday && !selectedWeatherZone) continue
    if (everyday) {
      const profile = profiles.get(zoneOf(values))
      if (profile?.values.kind === 'object') {
        for (const [key, node] of profile.values.members) {
          if (!OWN_FIELDS.has(key)) values.members.set(key, detached(profile.kv, node))
        }
      }
    }
    values.members.set('weather_effect', { kind: 'string', value: particle, flag: 0 })
    zones++
  }
  return zones ? { data: block.replace(writeKv3(kv)), zones } : { data: file, zones: 0 }
}
