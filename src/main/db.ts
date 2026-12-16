import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  AppSettings,
  CategoryId,
  FavoriteKind,
  InstalledInfo,
  ModFolderChoice,
  PackConfig,
  PackConfigDraft,
  PackSelection
} from '../shared/types'

interface ConfigRow {
  id: string
  category: string
  target_id: string
  title: string
  subtitle: string
  image_url: string
  selections: string
  created_at: number
  updated_at: number
}

function rowToConfig(row: ConfigRow): PackConfig {
  let selections: PackSelection[] = []
  try {
    const parsed = JSON.parse(row.selections)
    if (Array.isArray(parsed)) selections = parsed as PackSelection[]
  } catch { /* повреждённую строку покажем как пустую */ }
  return {
    id: row.id,
    category: row.category as CategoryId,
    targetId: row.target_id,
    title: row.title,
    subtitle: row.subtitle,
    imageUrl: row.image_url,
    selections,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** SQLite-хранилище конфигураций, избранного, настроек и сведений об установленном паке. */
export class Db {
  readonly filePath: string
  private readonly db: DatabaseSync

  constructor(filePath: string) {
    this.filePath = filePath
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    this.db = new DatabaseSync(filePath)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    this.migrate()
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS favorites (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (kind, id)
      );
      CREATE TABLE IF NOT EXISTS configs (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        target_id TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        image_url TEXT NOT NULL,
        selections TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (category, target_id)
      );
      CREATE TABLE IF NOT EXISTS installed (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `)
    // Столбец image_url появился до заморозки схемы; на всякий случай проверяем старые базы.
    const cols = this.db.prepare('PRAGMA table_info(configs)').all() as Array<{ name: string }>
    const names = new Set(cols.map((c) => c.name))
    if (!names.has('image_url')) this.db.exec("ALTER TABLE configs ADD COLUMN image_url TEXT NOT NULL DEFAULT ''")
  }

  close(): void {
    try { this.db.close() } catch { /* уже закрыта */ }
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>
    const map = new Map(rows.map((r) => [r.key, r.value]))
    const folder = map.get('modFolder')
    const modFolder: ModFolderChoice = folder === 'russian' || folder === 'koreana' || folder === 'schinese' ? folder : 'auto'
    return { modFolder }
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    if (patch.modFolder && ['auto', 'russian', 'koreana', 'schinese'].includes(patch.modFolder)) {
      this.db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('modFolder', patch.modFolder)
    }
    return this.getSettings()
  }

  favoriteIds(): { heroIds: string[]; itemIds: string[] } {
    const rows = this.db.prepare('SELECT kind, id FROM favorites ORDER BY created_at DESC').all() as Array<{ kind: string; id: string }>
    return {
      heroIds: rows.filter((r) => r.kind === 'hero').map((r) => r.id),
      itemIds: rows.filter((r) => r.kind === 'item').map((r) => r.id)
    }
  }

  toggleFavorite(kind: FavoriteKind, id: string): boolean {
    const existing = this.db.prepare('SELECT 1 AS x FROM favorites WHERE kind = ? AND id = ?').get(kind, id)
    if (existing) {
      this.db.prepare('DELETE FROM favorites WHERE kind = ? AND id = ?').run(kind, id)
      return false
    }
    this.db.prepare('INSERT INTO favorites(kind, id, created_at) VALUES (?, ?, ?)').run(kind, id, Date.now())
    return true
  }

  listConfigs(): PackConfig[] {
    const rows = this.db.prepare('SELECT * FROM configs ORDER BY updated_at DESC').all() as unknown as ConfigRow[]
    return rows.map(rowToConfig)
  }

  getConfig(id: string): PackConfig | null {
    const row = this.db.prepare('SELECT * FROM configs WHERE id = ?').get(id) as unknown as ConfigRow | undefined
    return row ? rowToConfig(row) : null
  }

  /**
   * Добавляет конфигурацию или обновляет существующую с той же категорией и объектом.
   * Уникальность (category, target_id) гарантирует отсутствие дубликатов.
   */
  saveConfig(draft: PackConfigDraft): PackConfig {
    const now = Date.now()
    const existing = this.db.prepare('SELECT * FROM configs WHERE category = ? AND target_id = ?').get(draft.category, draft.targetId) as unknown as ConfigRow | undefined
    const selections = JSON.stringify(draft.selections)
    if (existing) {
      this.db.prepare(`
        UPDATE configs SET title = ?, subtitle = ?, image_url = ?, selections = ?, updated_at = ? WHERE id = ?
      `).run(draft.title, draft.subtitle, draft.imageUrl, selections, now, existing.id)
      return this.getConfig(existing.id)!
    }
    const id = `cfg:${draft.category}:${draft.targetId}`
    this.db.prepare(`
      INSERT INTO configs(id, category, target_id, title, subtitle, image_url, selections, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(category, target_id) DO UPDATE SET
        title = excluded.title, subtitle = excluded.subtitle, image_url = excluded.image_url,
        selections = excluded.selections, updated_at = excluded.updated_at
    `).run(id, draft.category, draft.targetId, draft.title, draft.subtitle, draft.imageUrl, selections, now, now)
    const saved = this.db.prepare('SELECT * FROM configs WHERE category = ? AND target_id = ?').get(draft.category, draft.targetId) as unknown as ConfigRow
    return rowToConfig(saved)
  }

  deleteConfig(id: string): boolean {
    const res = this.db.prepare('DELETE FROM configs WHERE id = ?').run(id)
    return Number(res.changes) > 0
  }

  getInstalled(): InstalledInfo | null {
    const row = this.db.prepare('SELECT data FROM installed WHERE id = 1').get() as { data: string } | undefined
    if (!row) return null
    try {
      return JSON.parse(row.data) as InstalledInfo
    } catch {
      return null
    }
  }

  setInstalled(info: InstalledInfo | null): void {
    if (!info) {
      this.db.prepare('DELETE FROM installed WHERE id = 1').run()
      return
    }
    this.db.prepare('INSERT INTO installed(id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(JSON.stringify(info))
  }

  addHistory(action: string, status: string, summary: string): void {
    this.db.prepare('INSERT INTO history(action, status, summary, created_at) VALUES (?, ?, ?, ?)').run(action, status, summary, Date.now())
  }

  listHistory(limit = 12): Array<{ id: number; action: string; status: string; summary: string; createdAt: number }> {
    const rows = this.db.prepare('SELECT id, action, status, summary, created_at FROM history ORDER BY id DESC LIMIT ?').all(limit) as Array<{
      id: number; action: string; status: string; summary: string; created_at: number
    }>
    return rows.map((r) => ({ id: r.id, action: r.action, status: r.status, summary: r.summary, createdAt: r.created_at }))
  }
}
