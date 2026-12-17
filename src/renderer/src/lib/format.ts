import type { SupportLevel } from '@shared/types'

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export function plural(n: number, forms: [string, string, string]): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return forms[2]
  if (last > 1 && last < 5) return forms[1]
  if (last === 1) return forms[0]
  return forms[2]
}

export function countLabel(n: number, forms: [string, string, string]): string {
  return `${n.toLocaleString('ru-RU')} ${plural(n, forms)}`
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 Б'
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return '—'
  try {
    return new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
  } catch {
    return new Date(ts).toLocaleString()
  }
}

export function formatFullDate(ts: number | null | undefined): string {
  if (!ts) return '—'
  try {
    return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
  } catch {
    return new Date(ts).toLocaleString()
  }
}

export interface SupportMeta {
  label: string
  short: string
  tone: 'ok' | 'warn' | 'muted'
  dot: string
  text: string
  bg: string
  border: string
}

export function supportMeta(level: SupportLevel | undefined): SupportMeta {
  if (level === 'full') {
    return { label: 'Установка поддерживается', short: 'Поддерживается', tone: 'ok', dot: '#4fe0a3', text: '#8ff0c8', bg: 'rgba(79,224,163,0.09)', border: 'rgba(79,224,163,0.22)' }
  }
  if (level === 'partial') {
    return { label: 'Частичная установка', short: 'Частично', tone: 'warn', dot: '#ffb547', text: '#ffd08a', bg: 'rgba(255,181,71,0.09)', border: 'rgba(255,181,71,0.24)' }
  }
  return { label: 'Установка скоро', short: 'Скоро', tone: 'muted', dot: '#7d879b', text: '#aab2c2', bg: 'rgba(255,255,255,0.045)', border: 'rgba(255,255,255,0.08)' }
}

/** Порядок редкости для сортировки: Immortal всегда выше остальных. */
export const RARITY_RANK: Record<string, number> = {
  immortal: 100,
  arcana: 95,
  exalted: 90,
  legendary: 65,
  genuine: 60,
  ancient: 58,
  collector: 56,
  seasonal: 55,
  mythical: 50,
  rare: 40,
  unusual: 35,
  cursed: 32,
  auspicious: 31,
  frozen: 30,
  corrupted: 29,
  uncommon: 25,
  common: 20,
  valentine: 45,
  legacy: 85,
  base: 10,
  standard: 10
}

export function rarityRank(rarity: string): number {
  return RARITY_RANK[rarity] ?? 0
}

export function compareByRarity(a: { rarity: string; name: string }, b: { rarity: string; name: string }): number {
  return rarityRank(b.rarity) - rarityRank(a.rarity) || a.name.localeCompare(b.name, 'ru')
}

export function categoryLabel(category: string): string {
  const map: Record<string, string> = {
    heroes: 'Герои',
    'attack-effects': 'Эффекты атак',
    'other-effects': 'Другие эффекты',
    weather: 'Погода',
    structures: 'Постройки',
    couriers: 'Курьеры',
    wards: 'Варды',
    terrains: 'Ландшафты'
  }
  return map[category] || category
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  return String(error)
}
