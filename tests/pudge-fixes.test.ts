import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { staticWearableForHost } from '../src/main/game/model-static-wearable'
import { breakParticleCycles } from '../src/main/pack/installer'
import { references, resourceBlock, resourceBlocks } from '../src/main/game/resource'
import { modelBoneNames } from '../src/main/game/model-attachments'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

describe.skipIf(!fs.existsSync(STOCK))('Pudge fixes', () => {
  const archive = new VpkArchive(STOCK)
  const read = (p: string) => archive.read(p)!

  it('Golden Ripper hook is rebound to the arm weapon bone instead of the arcana hh_base hook motion', () => {
    const host = read('models/items/pudge/arcana/pudge_arcana_base.vmdl_c')
    const hook = read('models/items/pudge/harpoon_hook/mesh/harpoon_hook.vmdl_c')
    const out = staticWearableForHost(hook, host)
    expect(out).not.toBe(hook)
    expect(resourceBlocks(out).some((b) => b.name === 'AGRP' || b.name === 'ANIM')).toBe(false)
    const names = [...modelBoneNames(out)]
    expect(names).toContain('weapon_rt_1')
    expect(names).not.toContain('hh_base')
    expect(names).not.toContain('hh_base_bot')
    expect(names).not.toContain('hh_pronga_01')
  })

  it('Pudge arcana Dismember breaks the indirect recursion through its stock parent particles', () => {
    const target = 'particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf_c'
    const source = read('particles/econ/items/pudge/pudge_arcana/pudge_arcana_dismember_default.vpcf_c')
    const extra = new Map<string, { path: string; data: Buffer }>()
    const out = breakParticleCycles(target, source, archive as any, extra)

    expect(references(out)).not.toContain('particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf')
    const frozen = [...extra.values()].find((e) => e.path.includes('/dc_frozen/'))
    expect(frozen).toBeTruthy()
    expect(resourceBlock(frozen!.data, 'DATA').data.equals(resourceBlock(read(target), 'DATA').data)).toBe(true)
    const parents = [...extra.values()].filter((e) => /pudge_arcana_dismember_parent_[ab]_default\.vpcf_c$/i.test(e.path))
    expect(parents).toHaveLength(2)
    for (const parent of parents) {
      const refs = references(parent.data)
      expect(refs.some((r) => r.includes('/dc_frozen/'))).toBe(true)
      expect(refs).not.toContain('particles/units/heroes/hero_pudge/pudge_dismember_null.vpcf')
    }
    archive.close()
  })
})
