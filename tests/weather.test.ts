import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildCatalog } from '../src/main/catalog/build'
import { readKv3, numberOf } from '../src/main/game/kv3'
import { resourceBlock } from '../src/main/game/resource'
import { VpkArchive } from '../src/main/game/vpk'
import { buildTerrainVpk } from '../src/main/pack/installer'
import { planPack } from '../src/main/pack/planner'
import type { PackConfig } from '../src/shared/types'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const tempFiles: string[] = []

function weatherConfig(itemId: string, title: string): PackConfig {
  return {
    id: `cfg:weather:${itemId}`,
    category: 'weather',
    targetId: itemId,
    title,
    subtitle: '',
    imageUrl: '',
    createdAt: 1,
    updatedAt: 1,
    selections: [{ itemId, itemName: title, imageUrl: '', support: 'full' }]
  }
}

function weatherEffects(archive: VpkArchive): Array<{ type: number; effect: string }> {
  const result: Array<{ type: number; effect: string }> = []
  for (const entry of archive.list().filter((e) => e.path.toLowerCase().endsWith('.vents_c'))) {
    const bytes = archive.read(entry.path)
    if (!bytes) continue
    let kv: ReturnType<typeof readKv3>
    try { kv = readKv3(resourceBlock(bytes, 'DATA').data) } catch { continue }
    const root = kv.root.kind === 'object' ? kv.root : null
    const entities = root?.members.get('m_entityKeyValues')
    if (entities?.kind !== 'array') continue
    for (const entity of entities.items) {
      if (entity.kind !== 'object') continue
      const wrapper = entity.members.get('keyValues3Data')
      const values = wrapper?.kind === 'object' ? wrapper.members.get('values') : undefined
      if (values?.kind !== 'object') continue
      const cls = values.members.get('classname')
      if (cls?.kind !== 'string' || cls.value !== 'ent_dota_lightinfo') continue
      const effect = values.members.get('weather_effect')
      if (effect?.kind !== 'string') continue
      const wt = values.members.get('weather_type')
      const type = wt?.kind === 'number' ? numberOf(kv, wt) : wt?.kind === 'string' ? Number(wt.value) : -99
      result.push({ type, effect: effect.value })
    }
  }
  return result
}

describe.skipIf(!fs.existsSync(STOCK))('Категория погоды из ресурсов Dota 2', () => {
  let archive: VpkArchive
  let data: CatalogData
  const mapsDir = path.join(path.dirname(STOCK), 'maps')
  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'weather-test', stamp: 'weather-test' })
  })
  afterAll(() => archive?.close())

  it('показывает только погодные предметы с установленной погодной частицей и добавляет саму частицу в pak', () => {
    expect(data.categories.weather.itemIds).toHaveLength(9)
    const rain = data.items['10706']
    expect(rain?.apply.weatherParticle).toBe('particles/rain_fx/econ_rain.vpcf')
    const plan = planPack([weatherConfig(rain.id, rain.name)], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.weatherParticle).toBe(rain.apply.weatherParticle)
    expect(plan.files.some((f) =>
      f.target === 'particles/rain_fx/econ_rain.vpcf_c' && f.source === 'particles/rain_fx/econ_rain.vpcf_c'
    )).toBe(true)
    const conflicting = planPack([
      weatherConfig('10706', 'Weather Rain'),
      weatherConfig('10704', 'Weather Snow')
    ], data, archive)
    expect(conflicting.errors.join(' ')).toMatch(/Конфликт погоды/)
  })

  it('пишет визуальную погоду и погодные профили освещения в maps/dota.vpk', () => {
    const rain = data.items['10706']!
    const mapPath = path.join(mapsDir, 'dota.vpk')
    const built = buildTerrainVpk(mapPath, null, rain.apply.weatherParticle, mapPath)
    const temp = path.join(os.tmpdir(), `dc-weather-${process.pid}.vpk`)
    tempFiles.push(temp)
    fs.writeFileSync(temp, built.buffer)
    const map = new VpkArchive(temp)
    try {
      const effects = weatherEffects(map)
      const selected = effects.filter((e) => e.effect === rain.apply.weatherParticle)
      expect(selected.length).toBeGreaterThanOrEqual(8)
      expect(selected.some((e) => e.type === 0)).toBe(true)
      expect(selected.some((e) => e.type === 2)).toBe(true)
      expect(map.has('maps/dota.gnv')).toBe(true)
      expect(map.has('maps/dota.vhcg')).toBe(true)
    } finally {
      map.close()
    }
  })

  it('сочетает зимнюю карту с выбранной погодой и создаёт обычные зоны, если в terrain их нет', () => {
    const rain = data.items['10706']!
    const winterPath = path.join(mapsDir, 'dota_winter.vpk')
    const built = buildTerrainVpk(winterPath, 'winter', rain.apply.weatherParticle, path.join(mapsDir, 'dota.vpk'))
    const temp = path.join(os.tmpdir(), `dc-weather-winter-${process.pid}.vpk`)
    tempFiles.push(temp)
    fs.writeFileSync(temp, built.buffer)
    const map = new VpkArchive(temp)
    try {
      expect(map.has('maps/dota.vmap_c')).toBe(true)
      expect(map.list().some((e) => /dota_winter/i.test(e.path))).toBe(false)
      expect(weatherEffects(map).filter((e) => e.effect === rain.apply.weatherParticle && e.type === 0).length).toBeGreaterThan(0)
    } finally {
      map.close()
    }
  })

  it('сохраняет общие файлы базовой карты при установке ландшафта', () => {
    const rain = data.items['10706']!
    const springPath = path.join(mapsDir, 'dota_spring.vpk')
    const built = buildTerrainVpk(springPath, 'spring', rain.apply.weatherParticle, path.join(mapsDir, 'dota.vpk'))
    const temp = path.join(os.tmpdir(), `dc-terrain-base-${process.pid}.vpk`)
    tempFiles.push(temp)
    fs.writeFileSync(temp, built.buffer)
    const map = new VpkArchive(temp)
    try {
      // Без этих файлов базовая карта теряет видимость/физику/навигацию: камера приближается, герой не ходит.
      for (const p of [
        'maps/dota.gnv',
        'maps/dota.vhcg',
        'maps/dota.trm',
        'maps/dota/world_visibility.vvis_c',
        'maps/dota/world_physics.vrman_c',
        'maps/dota/world_physics.vmdl_c'
      ]) expect(map.has(p), `terrain map keeps base map file ${p}`).toBe(true)
      expect(map.has('maps/dota.vmap_c')).toBe(true)
      expect(map.list().some((e) => /dota_spring/i.test(e.path))).toBe(false)
      expect(built.entryCount).toBeGreaterThan(1078)
      expect(built.entries).toContain('maps/dota/worldnodes/n0_lr0_c94_s_cb_mesh.vmdl_c')
      expect(weatherEffects(map).some((e) => e.effect === rain.apply.weatherParticle)).toBe(true)
    } finally {
      map.close()
    }
  })
})

afterAll(() => {
  for (const file of tempFiles) {
    try { fs.rmSync(file, { force: true }) } catch { /* temp archive cleanup */ }
  }
})
