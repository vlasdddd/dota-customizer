import { CATEGORY_BY_ID } from '../../shared/categories'
import type { CategoryId, PackConfigDraft, PackSelection } from '../../shared/types'

const CATEGORY_IDS = new Set(Object.keys(CATEGORY_BY_ID))
/** Числовые id предметов Dota 2 и id локальных вариантов вроде 12762-unusual-frostbloom. */
const ITEM_ID_RE = /^[a-z0-9][a-z0-9_-]*$/i

export function validateDraft(raw: unknown): PackConfigDraft {
  if (!raw || typeof raw !== 'object') throw new Error('Некорректная конфигурация')
  const draft = raw as Partial<PackConfigDraft>
  if (typeof draft.category !== 'string' || !CATEGORY_IDS.has(draft.category)) throw new Error('Неизвестная категория конфигурации')
  if (typeof draft.targetId !== 'string' || !/^[a-z0-9_]+$/i.test(draft.targetId)) throw new Error('Некорректный идентификатор объекта')
  if (typeof draft.title !== 'string' || !draft.title.trim()) throw new Error('Не указано название конфигурации')
  if (!Array.isArray(draft.selections) || draft.selections.length === 0) throw new Error('Конфигурация не содержит выбранных предметов')
  if (draft.selections.length > 64) throw new Error('Слишком много выбранных предметов')
  const selections: PackSelection[] = draft.selections.map((rawSel) => {
    const s = rawSel as Partial<PackSelection>
    if (!s || typeof s.itemId !== 'string' || !ITEM_ID_RE.test(s.itemId)) throw new Error('Некорректный идентификатор предмета')
    return {
      slot: typeof s.slot === 'string' ? s.slot : undefined,
      slotLabel: typeof s.slotLabel === 'string' ? s.slotLabel : undefined,
      itemId: s.itemId,
      itemName: typeof s.itemName === 'string' ? s.itemName : `Item ${s.itemId}`,
      imageUrl: typeof s.imageUrl === 'string' ? s.imageUrl : '',
      support: s.support === 'full' || s.support === 'partial' || s.support === 'none' ? s.support : undefined
    }
  })
  return {
    category: draft.category as CategoryId,
    targetId: draft.targetId,
    title: draft.title.trim().slice(0, 120),
    subtitle: typeof draft.subtitle === 'string' ? draft.subtitle.slice(0, 240) : '',
    imageUrl: typeof draft.imageUrl === 'string' ? draft.imageUrl : '',
    selections
  }
}
