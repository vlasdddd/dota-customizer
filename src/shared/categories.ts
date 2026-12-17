import type { CategoryId, Attr } from './types'

export interface CategoryDef {
  id: CategoryId
  title: string
  tagline: string
  description: string
  icon: string
  accent: string
  installable: boolean
  supportNote: string
}

export const CATEGORY_DEFS: CategoryDef[] = [
  {
    id: 'heroes',
    title: 'Герои',
    tagline: 'Сеты, предметы и уникальные слоты',
    description: 'Реальные слоты каждого героя из ресурсов Dota 2: голова, плечи, оружие, призывы и другие элементы.',
    icon: 'shield',
    accent: '#ff6b3d',
    installable: true,
    supportNote: 'Модели предметов и частицы заменяются в языковом VPK'
  },
  {
    id: 'attack-effects',
    title: 'Эффекты атак',
    tagline: 'Только эмблемы и их эффекты атаки',
    description: 'Эмблемы Dota 2 с собственным эффектом атаки: «Загадочные эмблемы Диртайда» (жёлтая, зелёная, красная и синяя). Других предметов здесь нет.',
    icon: 'zap',
    accent: '#ffb547',
    installable: true,
    supportNote: 'Эффект атаки эмблемы заменяет attack_modifier_empty в VPK'
  },
  {
    id: 'other-effects',
    title: 'Другие эффекты',
    tagline: 'Телепортация, прыжок и серии убийств',
    description: 'Дополнительные визуальные эффекты: телепорт, Blink и эффекты серий убийств.',
    icon: 'sparkles',
    accent: '#7c8cff',
    installable: true,
    supportNote: 'Замена частиц через VPK'
  },
  {
    id: 'weather',
    title: 'Погода',
    tagline: 'Дождь, снег и другие эффекты погоды',
    description: 'Погодные эффекты из установленной Dota 2. Частица и настройки света/тумана карты записываются в VPK.',
    icon: 'cloud-rain',
    accent: '#72c7e8',
    installable: true,
    supportNote: 'Погодная частица и световые профили карты записываются в VPK; soundscape игры не меняется'
  },
  {
    id: 'structures',
    title: 'Постройки',
    tagline: 'Башни, крипы, Рошан и древние',
    description: 'Косметика объектов карты: башни Света и Тьмы, крипы и катапульты, Рошан, Терзатель и древние.',
    icon: 'castle',
    accent: '#d4a373',
    installable: true,
    supportNote: 'Модели башен, крипов, Рошана и других объектов заменяются в VPK'
  },
  {
    id: 'couriers',
    title: 'Курьеры',
    tagline: 'Курьеры и их облик',
    description: 'Курьеры Dota 2 из таблицы предметов установленной игры.',
    icon: 'package',
    accent: '#4cc9f0',
    installable: true,
    supportNote: 'Модели обычного и летающего курьера заменяются в VPK'
  },
  {
    id: 'wards',
    title: 'Варды',
    tagline: 'Обзорные и охранные варды',
    description: 'Модели вардов из ресурсов игры.',
    icon: 'eye',
    accent: '#5ed6a0',
    installable: true,
    supportNote: 'Модели обзорного и охранного вардов заменяются в VPK'
  },
  {
    id: 'terrains',
    title: 'Ландшафты',
    tagline: 'Карты и окружение',
    description: 'Ландшафты Dota 2 из ресурсов установленной игры: карта выбранного ландшафта подменяет maps/dota.vpk в языковой папке.',
    icon: 'mountain',
    accent: '#c084fc',
    installable: true,
    supportNote: 'Карта ландшафта собирается в maps/dota.vpk языковой папки'
  }
]

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORY_DEFS.map((c) => [c.id, c])) as Record<CategoryId, CategoryDef>

export const ATTR_LABELS: Record<Attr, string> = {
  str: 'Сила',
  agi: 'Ловкость',
  int: 'Интеллект',
  all: 'Универсальный'
}

export const ATTR_COLORS: Record<Attr, string> = {
  str: '#e85d4a',
  agi: '#4fbf7a',
  int: '#4aa8ff',
  all: '#b78cff'
}

export const ROLE_LABELS: Record<string, string> = {
  Carry: 'Керри',
  Support: 'Поддержка',
  Nuker: 'Нюкер',
  Disabler: 'Дизейблер',
  Jungler: 'Лесник',
  Durable: 'Стойкий',
  Escape: 'Побег',
  Pusher: 'Пущер',
  Initiator: 'Инициатор'
}

export const COMPLEXITY_LABELS: Record<number, string> = {
  1: 'Простой',
  2: 'Средний',
  3: 'Сложный'
}

export const RARITY_LABELS: Record<string, string> = {
  common: 'Обычный',
  uncommon: 'Необычный',
  rare: 'Редкий',
  mythical: 'Мифический',
  legendary: 'Легендарный',
  immortal: 'Immortal',
  arcana: 'Arcana',
  ancient: 'Ancient',
  seasonal: 'Сезонный',
  unusual: 'Необычный',
  collector: 'Коллекционный',
  standard: 'Стандартный',
  base: 'Базовый',
  valentine: 'Валентиновский',
  exalted: 'Exalted',
  genuine: 'Genuine',
  cursed: 'Проклятый',
  auspicious: 'Благоприятный',
  frozen: 'Ледяной',
  corrupted: 'Испорченный',
  legacy: 'Legacy'
}

export const RARITY_COLORS: Record<string, string> = {
  common: '#9aa3b5',
  uncommon: '#5ed6a0',
  rare: '#4aa8ff',
  mythical: '#b678ff',
  legendary: '#ffb547',
  immortal: '#ffcf5c',
  arcana: '#ff8a3d',
  ancient: '#ff6b6b',
  seasonal: '#f472b6'
}

export function heroImageUrl(heroId: string): string {
  return `dota-asset://hero/${heroId}/selection`
}

export function heroIconUrl(heroId: string): string {
  return `dota-asset://hero/${heroId}/icon`
}

export function itemImageUrl(itemId: string): string {
  return `dota-asset://item/${itemId}`
}
