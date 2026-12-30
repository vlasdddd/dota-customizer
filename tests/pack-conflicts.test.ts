import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { buildCatalog } from '../src/main/catalog/build'
import { planPack } from '../src/main/pack/planner'
import type { CatalogData } from '../src/main/catalog/types'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'
const POWERSHOT = 'particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf_c'
const ARCANA_POWERSHOT = 'particles/econ/items/windrunner/windranger_arcana/windranger_arcana_spell_powershot.vpcf_c'
const RUBICK_POWERSHOT = 'particles/units/heroes/hero_windrunner/windrunner_spell_powershot_rubick.vpcf_c'

function heroConfig(data: CatalogData, heroId: string, selections: Array<[slot: string, itemId: string]>): any {
  const hero = data.heroes[heroId]
  return {
    id: `cfg:heroes:${heroId}`,
    category: 'heroes',
    targetId: heroId,
    title: hero.name,
    subtitle: '',
    imageUrl: '',
    createdAt: 1,
    updatedAt: 1,
    selections: selections.map(([slot, itemId]) => ({
      slot,
      itemId,
      itemName: data.items[itemId]?.name || itemId,
      imageUrl: '',
      support: 'full'
    }))
  }
}

describe.skipIf(!fs.existsSync(STOCK))('пак: Rubick и Windranger вместе (Powershot)', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('приоритет у героя-владельца способности: ошибки нет, обе конфигурации применяются', () => {
    const windranger = heroConfig(data, 'windrunner', [
      ['head', '32650'],
      ['shoulder', '35990'],
      ['weapon', '13805'],
      ['offhand_weapon', '13808'],
      ['back', '13804'],
      ['hero_base', '13806']
    ])
    const rubick = heroConfig(data, 'rubick', [
      ['head', '12253'],
      ['shoulder', '12392'],
      ['weapon', '7507'],
      ['back', '12451']
    ])
    const lion = heroConfig(data, 'lion', [
      ['arms', '25680'],
      ['back', '35385']
    ])
    const plan = planPack([windranger, rubick, lion], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.conflicts).toEqual([])
    const byTitle = new Map(plan.plans.map((p) => [p.config.title, p]))
    expect(byTitle.get('Windranger')?.status).toBe('ready')
    expect(byTitle.get('Lion')?.status).toBe('ready')
    expect(byTitle.get('Rubick')?.status).toBe('partial')

    // Powershot остаётся в варианте Windranger (владелец способности).
    const powershot = plan.files.find((f) => f.target === POWERSHOT)
    expect(powershot?.source).toBe(ARCANA_POWERSHOT)
    expect(plan.files.some((f) => f.source === RUBICK_POWERSHOT)).toBe(false)

    // Rubick предупреждён о пропуске, но остальные его файлы на месте.
    const rubickPlan = byTitle.get('Rubick')!
    expect(rubickPlan.warnings.some((w) => w.includes('не заменена') && w.includes(POWERSHOT))).toBe(true)
    expect(rubickPlan.operations.length).toBeGreaterThan(10)
    expect(plan.files.some((f) => f.target === 'models/heroes/rubick/rubick.vmdl_c')).toBe(true)
    expect(plan.files.some((f) => f.target === 'models/heroes/lion/lion_demonarm.vmdl_c')).toBe(true)
    expect(plan.warnings.some((w) => w.startsWith('Rubick:') && w.includes('не заменена'))).toBe(true)
  }, 120000)
})
