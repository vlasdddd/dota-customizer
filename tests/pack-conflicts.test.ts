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

describe.skipIf(!fs.existsSync(STOCK))('пак: Rubick не подменяет способности других героев', () => {
  let archive: VpkArchive
  let data: CatalogData

  beforeAll(() => {
    archive = new VpkArchive(STOCK)
    data = buildCatalog({ archive, gameVersion: 'test', stamp: 'test' })
  })

  afterAll(() => {
    archive?.close()
  })

  it('Rubick + Windranger + Lion + Invoker: украденные способности Rubick не трогают чужие эффекты', () => {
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
    const invoker = heroConfig(data, 'invoker', [
      ['head', '12762-unusual-frostbloom'],
      ['shoulder', '5156'],
      ['arms', '7821'],
      ['back', '7979'],
      ['belt', '7989'],
      ['summon', '6199']
    ])
    // Drow Ranger (папка hero_drow) и Storm Spirit (hero_stormspirit): их собственные эффекты
    // не должны считаться «чужими» из-за несовпадения имени папки с id героя.
    const drow = heroConfig(data, 'drow_ranger', [
      ['head', '19094'],
      ['shoulder', '19093'],
      ['arms', '19088'],
      ['weapon', '37144'],
      ['back', '8035'],
      ['legs', '19091'],
      ['misc', '19092'],
      ['hero_base', '19090']
    ])
    const storm = heroConfig(data, 'storm_spirit', [
      ['head', '9557'],
      ['arms', '12423'],
      ['armor', '12614']
    ])
    const plan = planPack([windranger, rubick, lion, invoker, drow, storm], data, archive)
    expect(plan.errors).toEqual([])
    expect(plan.conflicts).toEqual([])
    const byTitle = new Map(plan.plans.map((p) => [p.config.title, p]))
    expect(byTitle.get('Windranger')?.status).toBe('ready')
    expect(byTitle.get('Lion')?.status).toBe('ready')
    expect(byTitle.get('Invoker')?.status).toBe('ready')
    expect(byTitle.get('Drow Ranger')?.status).toBe('ready')
    expect(byTitle.get('Storm Spirit')?.status).toBe('ready')
    expect(byTitle.get('Rubick')?.status).toBe('partial')
    // Собственные частицы Drow и Storm на месте (папки hero_drow / hero_stormspirit).
    expect(plan.files.some((f) => f.target === 'particles/units/heroes/hero_drow/drow_base_attack.vpcf_c' && f.configTitle === 'Drow Ranger')).toBe(true)
    expect(plan.files.some((f) => f.target === 'particles/units/heroes/hero_stormspirit/stormspirit_overload_ambient.vpcf_c' && f.configTitle === 'Storm Spirit')).toBe(true)

    // Powershot остаётся в варианте Windranger (владелец способности), Rubick его не заменяет.
    const powershot = plan.files.find((f) => f.target === POWERSHOT)
    expect(powershot?.source).toBe(ARCANA_POWERSHOT)
    expect(plan.files.some((f) => f.source === RUBICK_POWERSHOT)).toBe(false)

    // Метеор Invoker и Finger of Death Lion не заменяются арканой Rubick.
    expect(plan.files.some((f) => f.target === 'particles/units/heroes/hero_invoker/invoker_chaos_meteor.vpcf_c')).toBe(false)
    expect(plan.files.some((f) => f.target === 'particles/units/heroes/hero_lion/lion_spell_finger_of_death.vpcf_c' && /rubick/i.test(f.source))).toBe(false)
    // И вообще ни один файл пака не подменяет частицы в папке чужого героя от имени Rubick.
    const rubickForeign = plan.files.filter((f) => f.configTitle === 'Rubick'
      && /^particles\/units\/heroes\/hero_(?!rubick\/)/i.test(f.target))
    expect(rubickForeign).toEqual([])

    // Rubick предупреждён о пропуске украденных эффектов, но его модель и свои эффекты на месте.
    const rubickPlan = byTitle.get('Rubick')!
    expect(rubickPlan.warnings.some((w) => w.includes('украденных способностей других героев'))).toBe(true)
    expect(rubickPlan.operations.length).toBeGreaterThan(10)
    expect(plan.files.some((f) => f.target === 'models/heroes/rubick/rubick.vmdl_c')).toBe(true)
    expect(plan.files.some((f) => f.kind === 'particle' && f.configTitle === 'Rubick')).toBe(true)
    expect(plan.files.some((f) => f.target === 'models/heroes/lion/lion_demonarm.vmdl_c')).toBe(true)
    expect(plan.warnings.some((w) => w.startsWith('Rubick:') && w.includes('украденных способностей других героев'))).toBe(true)
  }, 180000)
})
