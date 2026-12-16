import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Db } from '../src/main/db'
import type { PackConfigDraft } from '../src/shared/types'

const dirs: string[] = []
function openDb(): Db {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-db-'))
  dirs.push(dir)
  return new Db(path.join(dir, 'test.db'))
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

const draft = (overrides: Partial<PackConfigDraft> = {}): PackConfigDraft => ({
  category: 'heroes',
  targetId: 'invoker',
  title: 'Invoker',
  subtitle: '1 слот · Голова',
  imageUrl: 'dota-asset://hero/invoker/selection',
  selections: [{ slot: 'head', slotLabel: 'Голова', itemId: '5493', itemName: 'Arcane Sight', imageUrl: 'dota-asset://item/5493', support: 'full' }],
  ...overrides
})

describe('SQLite-хранилище', () => {
  it('сохраняет конфигурации и обновляет существующую по (category, targetId) без дубликата', () => {
    const db = openDb()
    const first = db.saveConfig(draft())
    expect(db.listConfigs()).toHaveLength(1)
    const updated = db.saveConfig(draft({ subtitle: '2 слота · Голова, Плечи', selections: [...draft().selections, { slot: 'shoulder', itemId: '5156', itemName: 'Heaven-Piercing Pauldrons', imageUrl: '', support: 'partial' }] }))
    expect(updated.id).toBe(first.id)
    expect(updated.createdAt).toBe(first.createdAt)
    expect(db.listConfigs()).toHaveLength(1)
    expect(db.listConfigs()[0].selections).toHaveLength(2)
    expect(db.listConfigs()[0].subtitle).toBe('2 слота · Голова, Плечи')

    // Та же категория, другой объект — отдельная запись
    db.saveConfig(draft({ targetId: 'juggernaut', title: 'Juggernaut' }))
    // Другая категория с тем же id — тоже отдельная запись
    db.saveConfig(draft({ category: 'attack-effects', targetId: '5412', title: 'Righteous Thunderbolt' }))
    expect(db.listConfigs()).toHaveLength(3)
    db.close()
  })

  it('хранит избранное, настройки, установленный пак и журнал', () => {
    const db = openDb()
    expect(db.toggleFavorite('hero', 'invoker')).toBe(true)
    expect(db.toggleFavorite('item', '5493')).toBe(true)
    expect(db.favoriteIds()).toEqual({ heroIds: ['invoker'], itemIds: ['5493'] })
    expect(db.toggleFavorite('hero', 'invoker')).toBe(false)
    expect(db.favoriteIds().heroIds).toEqual([])

    expect(db.getSettings().modFolder).toBe('auto')
    db.updateSettings({ modFolder: 'russian' })
    expect(db.getSettings().modFolder).toBe('russian')
    db.updateSettings({ modFolder: 'invalid' as never })
    expect(db.getSettings().modFolder).toBe('russian')

    db.setInstalled({ pakName: 'pak30_dir.vpk', pakPath: 'X:/pak30_dir.vpk', slot: 30, fileCount: 1, sizeBytes: 10, entries: [], backupId: 'bak-1', gameVersion: '7034', buildStamp: 'hash', installedAt: 1, configOutcomes: [] })
    expect(db.getInstalled()?.pakName).toBe('pak30_dir.vpk')
    db.setInstalled(null)
    expect(db.getInstalled()).toBeNull()

    db.addHistory('install', 'ok', 'Пак загружен')
    expect(db.listHistory()[0].summary).toBe('Пак загружен')
    db.close()
  })

  it('переживает повторное открытие файла базы', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-db-'))
    dirs.push(dir)
    const file = path.join(dir, 'persist.db')
    const db1 = new Db(file)
    db1.saveConfig(draft())
    db1.close()
    const db2 = new Db(file)
    expect(db2.listConfigs()).toHaveLength(1)
    db2.close()
  })
})
