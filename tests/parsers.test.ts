import { describe, it, expect } from 'vitest'
import { parseKV1, kvObject, kvString } from '../src/main/game/kv1'
import { encodePng, pictureFromVtex } from '../src/main/game/vtex'
import { parseLocalization, Localization } from '../src/main/game/loc'
import { compiledAssetPath } from '../src/main/game/paths'

describe('KeyValues v1', () => {
  it('разбирает вложенность, комментарии и экранирование', () => {
    const text = `// header
"items_game"
{
  "items"
  {
    "48"
    {
      "name" "Invoker's Cape" // комментарий
      "item_slot" "back"
      "quoted" "say \\"hi\\""
      "nested" { "a" "1" "b" "2" }
    }
  }
}`
    const root = parseKV1(text)
    const game = kvObject(root.items_game)!
    const item = kvObject(kvObject(game.items)!['48'])!
    expect(kvString(item.name)).toBe("Invoker's Cape")
    expect(kvString(item.quoted)).toBe('say "hi"')
    expect(kvString(kvObject(item.nested)!.b)).toBe('2')
  })

  it('устойчив к BOM и нечисловым ключам', () => {
    const root = parseKV1('\uFEFF"DOTAHeroes" { "npc_dota_hero_axe" { "HeroID" "2" "Complexity" "1" } }')
    const axe = kvObject(kvObject(root.DOTAHeroes)!.npc_dota_hero_axe)!
    expect(kvString(axe.HeroID)).toBe('2')
  })

  it('сохраняет повторяющиеся ключи как массив (несколько блоков asset_modifier в visuals)', () => {
    const text = `"items_game" { "items" { "13453" { "name" "Emblem" "visuals" {
      "asset_modifier" { "type" "particle_create" "modifier" "particles/a.vpcf" }
      "asset_modifier" { "type" "diretide_effect" "asset" "emblem_attack_effect" "modifier" "particles/attack_modifier_fall20.vpcf" }
      "asset_modifier" { "type" "particle_create" "modifier" "particles/b.vpcf" }
    } } } }`
    const root = parseKV1(text, { preserveDuplicates: true })
    const item = kvObject(kvObject(kvObject(root.items_game)!.items)!['13453'])!
    const visuals = kvObject(item.visuals)!
    const blocks = visuals.asset_modifier
    expect(Array.isArray(blocks)).toBe(true)
    expect((blocks as unknown[]).length).toBe(3)
    const types = (blocks as Array<Record<string, unknown>>).map((b) => b.type)
    expect(types).toEqual(['particle_create', 'diretide_effect', 'particle_create'])
    // Без опции поведение прежнее: остаётся последний блок.
    const plain = parseKV1(text)
    const plainItem = kvObject(kvObject(kvObject(plain.items_game)!.items)!['13453'])!
    const plainVisuals = kvObject(plainItem.visuals)!
    expect(Array.isArray(plainVisuals.asset_modifier)).toBe(false)
    expect(kvString(kvObject(plainVisuals.asset_modifier)!.modifier)).toBe('particles/b.vpcf')
  })
})

describe('VTEX и PNG', () => {
  it('кодирует RGBA в валидный PNG', () => {
    const rgba = Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
    const png = encodePng(2, 2, rgba)
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    expect(png.subarray(-8, -4).toString('ascii')).toBe('IEND')
    expect(png.includes(Buffer.from('IHDR'))).toBe(true)
  })

  it('достаёт готовый PNG, вложенный в ресурс .vtex_c', () => {
    const png = encodePng(1, 1, Buffer.from([255, 255, 255, 255]))
    const resourceHeader = Buffer.alloc(16)
    resourceHeader.writeUInt32LE(16, 0)
    const vtex = Buffer.concat([resourceHeader, png])
    expect(pictureFromVtex(vtex)?.equals(png)).toBe(true)
    expect(pictureFromVtex(Buffer.from('not a texture'))).toBeNull()
  })
})

describe('Локализация и пути ресурсов', () => {
  it('русский слой перекрывает английский, токены и теги очищаются', () => {
    const en = parseLocalization('"DOTA_Item_X" "Default <b>item</b>"\n"Only_En" "Yes"')
    const ru = parseLocalization('"DOTA_Item_X" "Стандартный предмет"')
    const loc = new Localization([en, ru])
    expect(loc.resolve('#DOTA_Item_X')).toBe('Стандартный предмет')
    expect(loc.resolve('Only_En')).toBe('Yes')
    expect(loc.resolve('Missing', 'fallback')).toBe('fallback')
    expect(loc.resolve('DOTA_Item_X')).toBe('Стандартный предмет')
  })

  it('преобразует исходные пути items_game в скомпилированные пути VPK', () => {
    expect(compiledAssetPath('models/items/invoker/exort_hair.vmdl')).toBe('models/items/invoker/exort_hair.vmdl_c')
    expect(compiledAssetPath('particles/econ/items/invoker/a.vpcf')).toBe('particles/econ/items/invoker/a.vpcf_c')
    expect(compiledAssetPath('models/already.vmdl_c')).toBe('models/already.vmdl_c')
  })
})
