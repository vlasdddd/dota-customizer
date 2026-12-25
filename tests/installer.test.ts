import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Db } from '../src/main/db'
import { PackInstaller } from '../src/main/pack/installer'
import type { CatalogService } from '../src/main/catalog/service'
import type { CatalogData, CatalogItem, CatalogSlot } from '../src/main/catalog/types'
import type { CatalogHero } from '../src/main/catalog/types'
import { buildVpk, VpkArchive, verifyVpkBuffer, parseVpkIndex } from '../src/main/game/vpk'
import { listModPaks } from '../src/main/game/detect'
import type { PackConfigDraft } from '../src/shared/types'

const cleanup: string[] = []
afterEach(() => {
  for (const dir of cleanup.splice(0)) {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* Windows может держать файл */ }
  }
})

function slot(overrides: Partial<CatalogSlot> & { id: string; defaultModel: string }): CatalogSlot {
  return { label: overrides.id, icon: overrides.id, isPersona: false, defaultItemId: '1', defaultItemName: 'Default', defaultUnitModel: null, itemIds: [], ...overrides }
}
function applyBase(over: Partial<CatalogItem['apply']> = {}): CatalogItem['apply'] {
  return {
    model: null, summon: null, entitySwaps: [], pathSwaps: [], formSwaps: [], snapshots: [], particles: [], particleCombined: [], particleCreate: [], skin: 0, bodygroups: [], additionalModels: [], attackEffects: [], sounds: [], responseCriteria: [], pictures: [], activities: [],
    courierGround: null, courierFlying: null, weatherParticle: null, persona: false, terrainWord: null, heroModelOverride: null,
    unsupportedTypes: [], modifierTypes: [], ...over
  }
}
function item(overrides: Partial<CatalogItem> & { id: string }): CatalogItem {
  return {
    name: `Item ${overrides.id}`, description: '', itemType: 'Косметика', slot: 'head', prefab: 'wearable', rarity: 'rare', rarityLabel: 'Редкий',
    imageInventory: null, baseItem: false, heroIds: ['invoker'],
    apply: applyBase(),
    ...overrides
  }
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-inst-'))
  cleanup.push(root)
  const dataDir = path.join(root, 'data')
  const installDir = path.join(root, 'dota')
  const gameDir = path.join(installDir, 'game', 'dota')
  const modFolder = path.join(installDir, 'game', 'dota_russian')
  fs.mkdirSync(gameDir, { recursive: true })
  fs.mkdirSync(modFolder, { recursive: true })
  fs.mkdirSync(path.join(gameDir, 'cfg'), { recursive: true })
  const bootFile = path.join(gameDir, 'cfg', 'boot.vcfg')
  fs.writeFileSync(bootFile, '"boot"\n{\n\t"UILanguage"\t\t"russian"\n\t"AudioLanguage"\t\t"english"\n}\n', 'utf8')

  const vpk = buildVpk([
    { path: 'models/heroes/invoker/invoker_hair.vmdl_c', data: Buffer.from('stock-head') },
    { path: 'models/heroes/invoker/invoker_shoulder.vmdl_c', data: Buffer.from('stock-shoulder') },
    { path: 'models/items/invoker/new_hair.vmdl_c', data: Buffer.from('new-head') },
    { path: 'models/items/invoker/new_shoulder_a.vmdl_c', data: Buffer.from('new-shoulder-a') },
    { path: 'models/items/invoker/new_shoulder_b.vmdl_c', data: Buffer.from('new-shoulder-b') },
    { path: 'particles/units/heroes/hero_x/attack.vpcf_c', data: Buffer.from('stock-particle') },
    { path: 'particles/econ/new_attack.vpcf_c', data: Buffer.from('new-particle') }
  ])
  const archivePath = path.join(gameDir, 'pak01_dir.vpk')
  fs.writeFileSync(archivePath, vpk)
  fs.writeFileSync(path.join(gameDir, 'pak01_000.vpk'), Buffer.from('placeholder-volume'))
  const archive = new VpkArchive(archivePath)

  // Мини-архив ландшафта: maps/dota_test.vmap_c + общие файлы maps/dota/... и один собственный путь.
  fs.mkdirSync(path.join(gameDir, 'maps'), { recursive: true })
  const baseMapVpk = buildVpk([
    { path: 'maps/dota.vmap_c', data: Buffer.from('stock-vmap-bytes') },
    { path: 'maps/dota/shared_base.bin', data: Buffer.from('base-shared') },
    { path: 'maps/dota.gnv', data: Buffer.from('base-gnv') },
    { path: 'maps/dota/worldnodes/stock_base.vmdl_c', data: Buffer.from('base-worldnode') }
  ])
  fs.writeFileSync(path.join(gameDir, 'maps', 'dota.vpk'), baseMapVpk)
  const mapVpk = buildVpk([
    { path: 'maps/dota_test.vmap_c', data: Buffer.from('vmap-bytes') },
    { path: 'maps/dota/world.vwrld_c', data: Buffer.from('world-bytes') },
    { path: 'maps/dota_test/extra.bin', data: Buffer.from('terrain-extra') }
  ])
  fs.writeFileSync(path.join(gameDir, 'maps', 'dota_test.vpk'), mapVpk)

  const headSlot = slot({ id: 'head', defaultModel: 'models/heroes/invoker/invoker_hair.vmdl', defaultItemId: '99', defaultItemName: "Invoker's Hair", itemIds: ['1000'] })
  const shoulderSlot = slot({ id: 'shoulder', defaultModel: 'models/heroes/invoker/invoker_shoulder.vmdl', defaultItemId: '89', defaultItemName: "Invoker's Shoulder", itemIds: ['1100', '1101'] })
  const invoker: CatalogHero = { id: 'invoker', key: 'npc_dota_hero_invoker', heroId: 74, name: 'Invoker', model: 'models/heroes/invoker/invoker.vmdl', personaModel: null, roles: [], complexity: 3, attr: 'int', order: 1, slots: [headSlot, shoulderSlot] }
  const rubickHead = slot({ id: 'head', defaultModel: 'models/heroes/invoker/invoker_hair.vmdl', defaultItemId: '98', defaultItemName: 'Rubick Head', itemIds: ['1200'] })
  const rubick: CatalogHero = { id: 'rubick', key: 'npc_dota_hero_rubick', heroId: 86, name: 'Rubick', model: 'models/heroes/rubick/rubick.vmdl', personaModel: null, roles: [], complexity: 3, attr: 'int', order: 2, slots: [rubickHead] }

  const items: Record<string, CatalogItem> = {
    '1000': item({ id: '1000', name: 'New Hair', apply: applyBase({ model: 'models/items/invoker/new_hair.vmdl' }) }),
    '1100': item({ id: '1100', name: 'Shoulder A', slot: 'shoulder', apply: applyBase({ model: 'models/items/invoker/new_shoulder_a.vmdl' }) }),
    '1101': item({ id: '1101', name: 'Shoulder B', slot: 'shoulder', apply: applyBase({ model: 'models/items/invoker/new_shoulder_b.vmdl' }) }),
    '1200': item({ id: '1200', name: 'Rubick Replacement', heroIds: ['rubick'], apply: applyBase({ model: 'models/items/invoker/new_shoulder_b.vmdl' }) }),
    '5412': item({
      id: '5412', name: 'Attack Effect', slot: '', heroIds: [],
      apply: applyBase({ particles: [{ from: 'particles/units/heroes/hero_x/attack.vpcf', to: 'particles/econ/new_attack.vpcf' }], modifierTypes: ['particle'] })
    }),
    '3000': item({ id: '3000', name: 'Courier', slot: '', heroIds: [] }),
    '7000': item({ id: '7000', name: 'Test Terrain', slot: '', prefab: 'terrain', heroIds: [], apply: applyBase({ terrainWord: 'test' }) })
  }
  const data = {
    schemaVersion: 5, builtAt: 1, gameVersion: '7034', stamp: 'stamp-1', indexHash: archive.indexHash,
    heroes: { invoker, rubick }, heroOrder: ['invoker', 'rubick'], items, unitModels: {}, categories: {}
  } as unknown as CatalogData

  const info = {
    found: true, installDir, gameDir, version: '7034', versionDate: 'today', build: '1', indexHash: archive.indexHash, indexEntries: archive.size,
    audioLanguage: 'english', uiLanguage: 'russian', modFolder: 'dota_russian', modFolderPath: modFolder, modFolderReason: 'test', dotaRunning: false, modFolderFiles: [] as string[]
  }
  const catalog = {
    data, archive, detect: { info, installDir, steam: null }, lastUpdateReport: null,
    refreshDetection: () => { info.modFolderFiles = listModPaks(modFolder); return { info, installDir, steam: null } },
    requireData: () => ({ data, archive }),
    getBootstrap: () => ({}),
    initialize: async () => {},
    closeArchive: () => archive.close()
  } as unknown as CatalogService

  const db = new Db(path.join(dataDir, 'test.db'))
  const events: string[] = []
  const installer = new PackInstaller({ dataDir, db, catalog, emit: (e) => { if (e.type === 'install:step') events.push(`${e.step.id}:${e.step.status}`) }, isDotaRunning: () => false })
  const heroDraft = (selections: PackConfigDraft['selections'], targetId = 'invoker', title = targetId === 'invoker' ? 'Invoker' : 'Rubick'): PackConfigDraft => ({
    category: 'heroes', targetId, title, subtitle: '', imageUrl: '', selections
  })
  return { root, dataDir, installDir, modFolder, db, catalog, installer, archive, gameDir, events, heroDraft }
}

describe('PackInstaller: применение, резервные копии, восстановление', () => {
  it('устанавливает поддерживаемые конфигурации, пропускает неподдерживаемые и восстанавливает оригиналы', async () => {
    const ctx = setup()
    ctx.db.saveConfig(ctx.heroDraft([
      { slot: 'head', slotLabel: 'Голова', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' },
      { slot: 'shoulder', slotLabel: 'Плечи', itemId: '1100', itemName: 'Shoulder A', imageUrl: '', support: 'full' }
    ]))
    ctx.db.saveConfig({ category: 'attack-effects', targetId: '5412', title: 'Attack Effect', subtitle: '', imageUrl: '', selections: [{ itemId: '5412', itemName: 'Attack Effect', imageUrl: '', support: 'full' }] })
    ctx.db.saveConfig({ category: 'couriers', targetId: '3000', title: 'Courier', subtitle: '', imageUrl: '', selections: [{ itemId: '3000', itemName: 'Courier', imageUrl: '', support: 'none' }] })

    const report = await ctx.installer.install()
    expect(report.ok).toBe(true)
    expect(report.pakName).toBe('pak30_dir.vpk')
    expect(report.slot).toBe(30)
    expect(report.fileCount).toBe(3)
    expect(report.warnings.length).toBeGreaterThan(0)
    expect(report.configs.find((c) => c.title === 'Invoker')?.status).toBe('applied')
    expect(report.configs.find((c) => c.title === 'Attack Effect')?.status).toBe('applied')
    expect(report.configs.find((c) => c.title === 'Courier')?.status).toBe('skipped')

    const finalPath = path.join(ctx.modFolder, 'pak30_dir.vpk')
    expect(fs.existsSync(finalPath)).toBe(true)
    const onDisk = fs.readFileSync(finalPath)
    expect(verifyVpkBuffer(onDisk).ok).toBe(true)
    const paths = parseVpkIndex(onDisk).entries.map((e) => e.path).sort()
    // Две модели героя и одна частица эффекта атаки — каждый целевой путь записан один раз
    expect(paths).toContain('models/heroes/invoker/invoker_hair.vmdl_c')
    expect(paths).toContain('models/heroes/invoker/invoker_shoulder.vmdl_c')
    expect(paths).toContain('particles/units/heroes/hero_x/attack.vpcf_c')
    expect(paths).toHaveLength(3)
    const packageCheck = new VpkArchive(finalPath)
    expect(packageCheck.read('models/heroes/invoker/invoker_hair.vmdl_c')?.toString()).toBe('new-head')
    expect(packageCheck.read('models/heroes/invoker/invoker_shoulder.vmdl_c')?.toString()).toBe('new-shoulder-a')
    expect(packageCheck.read('particles/units/heroes/hero_x/attack.vpcf_c')?.toString()).toBe('new-particle')
    packageCheck.close()

    expect(ctx.db.getInstalled()?.pakName).toBe('pak30_dir.vpk')
    expect(fs.existsSync(path.join(ctx.dataDir, 'backups', report.backupId!, 'manifest.json'))).toBe(true)
    expect(ctx.events).toContain('verify:ok')
    // Без AudioLanguage=russian игра не монтирует dota_russian — установка обязана его переключить.
    const bootFile = path.join(ctx.gameDir, 'cfg', 'boot.vcfg')
    const bootAfterInstall = fs.readFileSync(bootFile, 'utf8')
    expect(bootAfterInstall).toMatch(/"AudioLanguage"\s+"russian"/)
    expect(bootAfterInstall).toMatch(/"UILanguage"\s+"russian"/)

    const restored = await ctx.installer.restore()
    expect(restored.ok).toBe(true)
    expect(fs.existsSync(finalPath)).toBe(false)
    expect(ctx.db.getInstalled()).toBeNull()
    expect(fs.readFileSync(bootFile, 'utf8')).toMatch(/"AudioLanguage"\s+"english"/)
    // В папке не осталось ни одного нашего файла, кроме оригиналов (их тут нет)
    expect(fs.readdirSync(ctx.modFolder).filter((f) => /^pak\d+/.test(f))).toHaveLength(0)
    ctx.archive.close()
    ctx.db.close()
  })

  it('отклоняет установку при запущенной Dota 2 и не пишет файлы', async () => {
    const ctx = setup()
    const events: string[] = []
    const running = new PackInstaller({ dataDir: ctx.dataDir, db: ctx.db, catalog: ctx.catalog, emit: (e) => { if (e.type === 'install:step') events.push(e.step.id) }, isDotaRunning: () => true })
    ctx.db.saveConfig(ctx.heroDraft([{ slot: 'head', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' }]))
    const report = await running.install()
    expect(report.ok).toBe(false)
    expect(report.error).toMatch(/Dota 2 запущена/)
    expect(fs.readdirSync(ctx.modFolder).filter((f) => f.endsWith('.vpk'))).toHaveLength(0)
    expect(report.checks.find((c) => c.id === 'process')?.status).toBe('error')
    expect(ctx.db.getInstalled()).toBeNull()
    ctx.archive.close()
    ctx.db.close()
  })

  it('обнаруживает конфликт: два предмета заменяют один и тот же стоковый файл', async () => {
    const ctx = setup()
    ctx.db.saveConfig(ctx.heroDraft([{ slot: 'head', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' }]))
    ctx.db.saveConfig(ctx.heroDraft([{ slot: 'head', itemId: '1200', itemName: 'Rubick Replacement', imageUrl: '', support: 'full' }], 'rubick', 'Rubick'))
    const report = await ctx.installer.install()
    expect(report.ok).toBe(false)
    expect(report.error).toMatch(/Конфликт ресурсов/)
    expect(report.configs.every((c) => c.status === 'failed')).toBe(true)
    expect(fs.readdirSync(ctx.modFolder).filter((f) => f.endsWith('.vpk'))).toHaveLength(0)
    expect(ctx.db.getInstalled()).toBeNull()
    ctx.archive.close()
    ctx.db.close()
  })

  it('повторная загрузка пересобирает тот же слот, сохраняет резервную копию и не восстанавливает старый мод', async () => {
    const ctx = setup()
    ctx.db.saveConfig(ctx.heroDraft([{ slot: 'head', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' }]))
    const first = await ctx.installer.install()
    expect(first.ok).toBe(true)
    const firstBackup = first.backupId!
    // Меняем конфигурацию: добавляем второй слот
    ctx.db.saveConfig(ctx.heroDraft([
      { slot: 'head', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' },
      { slot: 'shoulder', itemId: '1101', itemName: 'Shoulder B', imageUrl: '', support: 'full' }
    ]))
    const second = await ctx.installer.install()
    expect(second.ok).toBe(true)
    expect(second.slot).toBe(30)
    expect(second.pakName).toBe('pak30_dir.vpk')
    expect(second.backupId).not.toBe(firstBackup)
    // Резервная копия предыдущего нашего VPK сохранена, но помечена как не «чужая»
    const manifest = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'backups', second.backupId!, 'manifest.json'), 'utf8'))
    expect(manifest.main.existedBefore).toBe(true)
    expect(manifest.main.overwroteForeign).toBe(false)
    expect(manifest.main.backupFile).toBeTruthy()
    const finalPath = path.join(ctx.modFolder, 'pak30_dir.vpk')
    const archive = new VpkArchive(finalPath)
    expect(archive.size).toBe(2)
    expect(archive.read('models/heroes/invoker/invoker_shoulder.vmdl_c')?.toString()).toBe('new-shoulder-b')
    archive.close()

    const restored = await ctx.installer.restore()
    expect(restored.ok).toBe(true)
    // restore удаляет наш пак, а не возвращает старую версию мода
    expect(fs.existsSync(finalPath)).toBe(false)
    expect(ctx.db.getInstalled()).toBeNull()
    ctx.archive.close()
    ctx.db.close()
  })

  it('пустой пак и пак только из неподдерживаемых категорий отклоняются без записи', async () => {
    const ctx = setup()
    const empty = await ctx.installer.install()
    expect(empty.ok).toBe(false)
    expect(empty.error).toMatch(/Пак пуст/)

    ctx.db.saveConfig({ category: 'couriers', targetId: '3000', title: 'Courier', subtitle: '', imageUrl: '', selections: [{ itemId: '3000', itemName: 'Courier', imageUrl: '', support: 'none' }] })
    const unsupported = await ctx.installer.install()
    expect(unsupported.ok).toBe(false)
    expect(unsupported.error).toMatch(/нет конфигураций|не поддерживается/i)
    expect(fs.readdirSync(ctx.modFolder)).toHaveLength(0)
    ctx.archive.close()
    ctx.db.close()
  })

  it('устанавливает ландшафт как maps/dota.vpk (в том числе вместе с pakNN) и восстанавливает', async () => {
    const ctx = setup()
    const terrainDraft: PackConfigDraft = {
      category: 'terrains', targetId: '7000', title: 'Test Terrain', subtitle: '', imageUrl: '',
      selections: [{ itemId: '7000', itemName: 'Test Terrain', imageUrl: '', support: 'full' }]
    }
    ctx.db.saveConfig(terrainDraft)
    const onlyTerrain = await ctx.installer.install()
    expect(onlyTerrain.ok).toBe(true)
    expect(onlyTerrain.pakName).toBe('maps/dota.vpk')
    expect(onlyTerrain.slot).toBe(0)
    const mapPath = path.join(ctx.modFolder, 'maps', 'dota.vpk')
    expect(fs.existsSync(mapPath)).toBe(true)
    const mapArchive = new VpkArchive(mapPath)
    expect(mapArchive.has('maps/dota.vmap_c')).toBe(true)
    expect(mapArchive.has('maps/dota/world.vwrld_c')).toBe(true)
    expect(mapArchive.has('maps/dota/extra.bin')).toBe(true)
    // Ландшафт накладывается на базовую карту: её общие файлы (физика, навигация, камера) остаются.
    expect(mapArchive.has('maps/dota/shared_base.bin')).toBe(true)
    expect(mapArchive.has('maps/dota.gnv')).toBe(true)
    expect(mapArchive.has('maps/dota/worldnodes/stock_base.vmdl_c')).toBe(false)
    expect(mapArchive.read('maps/dota.vmap_c')?.toString()).toBe('vmap-bytes')
    expect(mapArchive.read('maps/dota/world.vwrld_c')?.toString()).toBe('world-bytes')
    mapArchive.close()
    expect(ctx.db.getInstalled()?.slot).toBe(0)

    // Добавляем к ландшафту конфигурацию героя — появляется pak30, карта остаётся на месте.
    ctx.db.saveConfig(ctx.heroDraft([{ slot: 'head', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' }]))
    const combined = await ctx.installer.install()
    expect(combined.ok).toBe(true)
    expect(combined.pakName).toBe('pak30_dir.vpk')
    expect(combined.slot).toBe(30)
    expect(fs.existsSync(path.join(ctx.modFolder, 'pak30_dir.vpk'))).toBe(true)
    expect(fs.existsSync(mapPath)).toBe(true)
    expect(ctx.db.getInstalled()?.extraFiles?.[0]?.role).toBe('terrain-map')

    // Убираем героя: pak30 (наш прежний файл) должен удалиться, а карта остаться.
    ctx.db.deleteConfig(ctx.db.listConfigs().find((c) => c.category === 'heroes')!.id)
    const terrainAgain = await ctx.installer.install()
    expect(terrainAgain.ok).toBe(true)
    expect(terrainAgain.pakName).toBe('maps/dota.vpk')
    expect(fs.existsSync(path.join(ctx.modFolder, 'pak30_dir.vpk'))).toBe(false)
    expect(fs.existsSync(mapPath)).toBe(true)

    const restored = await ctx.installer.restore()
    expect(restored.ok, restored.error ?? '').toBe(true)
    expect(fs.existsSync(mapPath)).toBe(false)
    expect(ctx.db.getInstalled()).toBeNull()
    ctx.archive.close()
    ctx.db.close()
  })

  it('очищает лишние паки в языковых папках, оставляя только установленный пак и карту', async () => {
    const ctx = setup()
    ctx.db.saveConfig(ctx.heroDraft([{ slot: 'head', itemId: '1000', itemName: 'New Hair', imageUrl: '', support: 'full' }]))
    ctx.db.saveConfig({ category: 'terrains', targetId: '7000', title: 'Test Terrain', subtitle: '', imageUrl: '', selections: [{ itemId: '7000', itemName: 'Test Terrain', imageUrl: '', support: 'full' }] })
    const installed = await ctx.installer.install()
    expect(installed.ok).toBe(true)
    const keptPak = path.join(ctx.modFolder, 'pak30_dir.vpk')
    const keptMap = path.join(ctx.modFolder, 'maps', 'dota.vpk')
    expect(fs.existsSync(keptPak)).toBe(true)
    expect(fs.existsSync(keptMap)).toBe(true)

    const extraRussian = path.join(ctx.modFolder, 'pak31_dir.vpk')
    const extraRussianVol = path.join(ctx.modFolder, 'pak31_000.vpk')
    const reserved = path.join(ctx.modFolder, 'pak64_dir.vpk')
    const valve = path.join(ctx.modFolder, 'pak01_dir.vpk')
    const oldSlot = path.join(ctx.modFolder, 'pak29_dir.vpk')
    const readme = path.join(ctx.modFolder, 'readme.txt')
    for (const f of [extraRussian, extraRussianVol, reserved, valve, oldSlot, readme]) fs.writeFileSync(f, 'x')

    const koreana = path.join(ctx.installDir, 'game', 'dota_koreana')
    fs.mkdirSync(path.join(koreana, 'maps'), { recursive: true })
    const foreignPak = path.join(koreana, 'pak40_dir.vpk')
    const foreignVol = path.join(koreana, 'pak40_000.vpk')
    const foreignMap = path.join(koreana, 'maps', 'dota.vpk')
    const koreanaValve = path.join(koreana, 'pak01_dir.vpk')
    for (const f of [foreignPak, foreignVol, foreignMap, koreanaValve]) fs.writeFileSync(f, 'y')
    const corePak = path.join(ctx.gameDir, 'pak30_dir.vpk')
    fs.writeFileSync(corePak, 'core')

    const report = await ctx.installer.cleanupPaks()
    expect(report.ok, report.error ?? '').toBe(true)
    const removedNames = report.removed.map((r) => path.basename(r.path)).sort()
    expect(removedNames).toEqual(['dota.vpk', 'pak31_000.vpk', 'pak31_dir.vpk', 'pak40_000.vpk', 'pak40_dir.vpk'].sort())
    expect(report.kept).toEqual(expect.arrayContaining(['dota_russian/pak30_dir.vpk', 'dota_russian/maps/dota.vpk']))
    expect(fs.existsSync(keptPak)).toBe(true)
    expect(fs.existsSync(keptMap)).toBe(true)
    for (const f of [extraRussian, extraRussianVol, foreignPak, foreignVol, foreignMap]) expect(fs.existsSync(f)).toBe(false)
    for (const f of [reserved, valve, oldSlot, readme, koreanaValve, corePak]) expect(fs.existsSync(f)).toBe(true)
    // Установленный пак и журнал не пострадали
    expect(ctx.db.getInstalled()?.pakName).toBe('pak30_dir.vpk')
    expect(ctx.db.listHistory().some((h) => h.action === 'cleanup' && h.status === 'ok')).toBe(true)
    ctx.archive.close()
    ctx.db.close()
  })

  it('без установленного пака очищает все лишние pak30–pak99 и старые maps/dota.vpk, не трогая pak01 и game/dota', async () => {
    const ctx = setup()
    const extras = [
      path.join(ctx.modFolder, 'pak30_dir.vpk'),
      path.join(ctx.modFolder, 'pak99_dir.vpk'),
      path.join(ctx.modFolder, 'pak65_dir.vpk'),
      path.join(ctx.modFolder, 'pak01_dir.vpk'),
      path.join(ctx.gameDir, 'pak30_dir.vpk')
    ]
    for (const f of extras) fs.writeFileSync(f, 'z')
    fs.mkdirSync(path.join(ctx.modFolder, 'maps'), { recursive: true })
    fs.writeFileSync(path.join(ctx.modFolder, 'maps', 'dota.vpk'), 'terrain')
    const report = await ctx.installer.cleanupPaks()
    expect(report.ok, report.error ?? '').toBe(true)
    expect(report.removed.map((r) => r.path)).toEqual(expect.arrayContaining([
      path.join(ctx.modFolder, 'pak30_dir.vpk'),
      path.join(ctx.modFolder, 'pak99_dir.vpk'),
      path.join(ctx.modFolder, 'maps', 'dota.vpk')
    ]))
    expect(fs.existsSync(path.join(ctx.modFolder, 'pak65_dir.vpk'))).toBe(true)
    expect(fs.existsSync(path.join(ctx.modFolder, 'pak01_dir.vpk'))).toBe(true)
    expect(fs.existsSync(path.join(ctx.gameDir, 'pak30_dir.vpk'))).toBe(true)
    expect(fs.existsSync(path.join(ctx.modFolder, 'pak30_dir.vpk'))).toBe(false)
    ctx.archive.close()
    ctx.db.close()
  })

  it('не очищает паки при запущенной Dota 2', async () => {
    const ctx = setup()
    const extra = path.join(ctx.modFolder, 'pak31_dir.vpk')
    fs.writeFileSync(extra, 'x')
    const running = new PackInstaller({ dataDir: ctx.dataDir, db: ctx.db, catalog: ctx.catalog, emit: () => {}, isDotaRunning: () => true })
    const report = await running.cleanupPaks()
    expect(report.ok).toBe(false)
    expect(report.error).toMatch(/Dota 2 запущена/)
    expect(fs.existsSync(extra)).toBe(true)
    ctx.archive.close()
    ctx.db.close()
  })

  it('запрещает два ландшафта в одном паке', async () => {
    const ctx = setup()
    ctx.db.saveConfig({ category: 'terrains', targetId: '7000', title: 'Test Terrain', subtitle: '', imageUrl: '', selections: [{ itemId: '7000', itemName: 'Test Terrain', imageUrl: '', support: 'full' }] })
    // Второй ландшафт с тем же terrainWord, но другим targetId
    const data = ctx.catalog.data!
    ;(data.items as Record<string, (typeof data.items)[string]>)['7001'] = {
      ...data.items['7000'], id: '7001', name: 'Test Terrain 2'
    }
    ctx.db.saveConfig({ category: 'terrains', targetId: '7001', title: 'Test Terrain 2', subtitle: '', imageUrl: '', selections: [{ itemId: '7001', itemName: 'Test Terrain 2', imageUrl: '', support: 'full' }] })
    const report = await ctx.installer.install()
    expect(report.ok).toBe(false)
    expect(report.error).toMatch(/Конфликт ландшафтов/)
    expect(fs.existsSync(path.join(ctx.modFolder, 'maps', 'dota.vpk'))).toBe(false)
    ctx.archive.close()
    ctx.db.close()
  })
})
