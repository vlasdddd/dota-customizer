import { describe, it, expect } from 'vitest'
import { keyValueParticles, keyValuesWithMoreParticles, keyValuesWithParticles } from '../src/main/game/model-particles'
import { withCombineModelsLine, withRingLine, withWeatherLine } from '../src/main/pack/installer'

describe('particle_cfg_list для эффектов предметов', () => {
  it('добавляет список частиц в пустые key values модели', () => {
    const text = keyValuesWithParticles('', ['particles/econ/items/hero/test_ambient.vpcf'])
    expect(text).toContain('particle_cfg_list')
    expect(keyValueParticles(text)).toEqual([{ path: 'particles/econ/items/hero/test_ambient.vpcf', config: 'preview' }])
  })

  it('дописывает новые частицы к существующему списку без дублей', () => {
    const first = keyValuesWithParticles('', ['particles/econ/items/hero/a.vpcf'])
    const merged = keyValuesWithMoreParticles(first, ['particles/econ/items/hero/a.vpcf', 'particles/econ/items/hero/b.vpcf'])
    expect(keyValueParticles(merged).map((p) => p.path)).toEqual([
      'particles/econ/items/hero/a.vpcf',
      'particles/econ/items/hero/b.vpcf'
    ])
    expect(keyValuesWithMoreParticles(merged, ['particles/econ/items/hero/b.vpcf'])).toBe(merged)
  })
})

describe('строка кольца эмблемы в autoexec.cfg', () => {
  it('добавляет и убирает только свою пару строк, сохраняя пользовательские', () => {
    const user = 'bind "F5" "dota_glyph"\n'
    const on = withRingLine(user, true)
    expect(on).toContain('bind "F5" "dota_glyph"')
    expect(on).toContain('r_draw_selected_ring 1')
    expect(withRingLine(on, true)).toBe(on)
    expect(withRingLine(on, false)).toBe(user)
  })

  it('не дублирует строку, если пользователь уже включил её сам', () => {
    const user = 'r_draw_selected_ring 1\n'
    expect(withRingLine(user, true)).toBe(user)
    expect(withRingLine(user, false)).toBe(user)
  })
})

describe('строка погоды в autoexec.cfg', () => {
  it('не трогает чужой cl_weather при удалении нашей строки', () => {
    const user = 'cl_weather 1\n'
    const withWeather = withWeatherLine(user, 2)
    expect(withWeather).toContain('cl_weather 1')
    expect(withWeather).toContain('cl_weather 2')
    expect(withWeatherLine(withWeather, 2)).toBe(withWeather)
    expect(withWeatherLine(withWeather, null)).toBe(user)
    expect(withWeatherLine(user, null)).toBe(user)
  })
})

describe('отключение объединения моделей через autoexec.cfg', () => {
  it('добавляет dota_combine_models 0, идемпотентен и убирает только свою пару строк', () => {
    const user = 'bind "F5" "dota_glyph"\n'
    const on = withCombineModelsLine(user, true)
    expect(on).toContain('bind "F5" "dota_glyph"')
    expect(on).toContain('dota_combine_models 0')
    expect(withCombineModelsLine(on, true)).toBe(on)
    expect(withCombineModelsLine(on, false)).toBe(user)
  })

  it('перебивает пользовательское значение 1 своей строкой и возвращает его при выключении', () => {
    const user = 'dota_combine_models 1\n'
    const on = withCombineModelsLine(user, true)
    expect(on).toContain('dota_combine_models 1')
    expect(on.trimEnd().endsWith('dota_combine_models 0')).toBe(true)
    expect(withCombineModelsLine(on, false)).toBe(user)
  })

  it('не дублирует строку, если пользователь уже выключил объединение сам', () => {
    const user = 'dota_combine_models "0"\n'
    expect(withCombineModelsLine(user, true)).toBe(user)
    expect(withCombineModelsLine(user, false)).toBe(user)
  })
})
