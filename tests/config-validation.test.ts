import { describe, expect, it } from 'vitest'
import { validateDraft } from '../src/main/pack/config-validation'
import { UNUSUAL_NORTHERN_BLIGHT_ID, UNUSUAL_POWDERSLED_CANNON_ID, FROSTBLOOM_PARTICLE } from '../src/main/catalog/build'

describe('Проверка сохраняемой конфигурации пака', () => {
  it('принимает локальный Unusual-вариант предмета с нечисловым id', () => {
    const draft = validateDraft({
      category: 'heroes',
      targetId: 'invoker',
      title: 'Invoker',
      subtitle: '',
      imageUrl: '',
      selections: [{
        slot: 'head',
        slotLabel: 'Голова',
        itemId: UNUSUAL_NORTHERN_BLIGHT_ID,
        itemName: 'Unusual Northern Blight Style — Frostbloom',
        imageUrl: `dota-asset://item/${UNUSUAL_NORTHERN_BLIGHT_ID}`,
        support: 'full'
      }]
    })
    expect(draft.selections[0].itemId).toBe(UNUSUAL_NORTHERN_BLIGHT_ID)
    expect(FROSTBLOOM_PARTICLE).toContain('seasonal_ambient_silver')
  })

  it('принимает Unusual-вариант пушки Techies с Frostbloom', () => {
    const draft = validateDraft({
      category: 'heroes',
      targetId: 'techies',
      title: 'Techies',
      subtitle: '',
      imageUrl: '',
      selections: [{
        slot: 'weapon',
        slotLabel: 'Оружие',
        itemId: UNUSUAL_POWDERSLED_CANNON_ID,
        itemName: 'Unusual Powdersled Rookery Cannon — Frostbloom',
        imageUrl: `dota-asset://item/${UNUSUAL_POWDERSLED_CANNON_ID}`,
        support: 'full'
      }]
    })
    expect(draft.selections[0].itemId).toBe(UNUSUAL_POWDERSLED_CANNON_ID)
    expect(draft.selections[0].slot).toBe('weapon')
  })

  it('по-прежнему принимает обычные числовые id и отклоняет мусорные', () => {
    const base = {
      category: 'heroes',
      targetId: 'invoker',
      title: 'Invoker',
      selections: [{ itemId: '12762', itemName: 'Northern Blight Style' }]
    }
    expect(validateDraft(base).selections[0].itemId).toBe('12762')
    for (const itemId of ['', '../evil', 'id with space', 'x/y']) {
      expect(() => validateDraft({ ...base, selections: [{ itemId, itemName: 'Bad' }] })).toThrow(/Некорректный идентификатор предмета/)
    }
  })
})
