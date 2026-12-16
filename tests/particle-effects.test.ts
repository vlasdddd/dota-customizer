import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { VpkArchive } from '../src/main/game/vpk'
import { particleFacts } from '../src/main/game/particle-classify'
import { modelAttachmentBones, modelBoneNames, withAttachments } from '../src/main/game/model-attachments'
import { mergedModel } from '../src/main/game/model-merge'
import { numberedAs } from '../src/main/game/model-sequences'
import { withBodygroups, withoutMeshes } from '../src/main/game/model-bodygroups'
import { modelSkinMaterials, withSkin } from '../src/main/game/model-skin'
import { addParticleChildren } from '../src/main/game/model-particles'
import { withoutCloth, hasCloth } from '../src/main/game/model-cloth'
import { numberOf, readKv3 } from '../src/main/game/kv3'
import { references, resourceBlock } from '../src/main/game/resource'

const STOCK = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\pak01_dir.vpk'

describe.skipIf(!fs.existsSync(STOCK))('эффекты предметов на реальных ресурсах Dota 2', () => {
  const archive = fs.existsSync(STOCK) ? new VpkArchive(STOCK) : null
  const read = (p: string) => archive!.read(p)!

  it('Magus Accord: ambient рук привязан к кистям и не требует тела героя', () => {
    const facts = particleFacts(archive!, 'particles/econ/items/invoker/invoker_ti7/invoker_ti7_bracer_ambient.vpcf')
    expect(facts.snapshot).toBe(false)
    expect(facts.attachments.has('attach_hand_l')).toBe(true)
    expect(facts.attachments.has('attach_hand_r')).toBe(true)
    const bracer = read('models/items/invoker/immortal_arms_ti7/immortal_arms_ti7.vmdl_c')
    const bracerAtts = modelAttachmentBones(bracer)
    expect(bracerAtts.get('attach_hand_l')).toContain('wrist_l')
    expect(bracerAtts.get('attach_hand_r')).toContain('wrist_r')
    const body = read('models/heroes/invoker/invoker.vmdl_c')
    expect(modelAttachmentBones(body).has('attach_hand_l')).toBe(false)
    expect(modelBoneNames(body).has('wrist_l')).toBe(true)
  })

  it('Dark Artistry Cape: snapshot привязан к костям плаща, attach_spine копируется на тело героя', () => {
    const facts = particleFacts(archive!, 'particles/econ/items/invoker/invoker_ti6/invoker_ti6_cape_ambient.vpcf')
    expect(facts.snapshot).toBe(true)
    expect(facts.snapshotBones.has('invoker_cape_r3c0')).toBe(true)
    expect(facts.attachments.has('attach_spine')).toBe(true)
    const body = read('models/heroes/invoker/invoker.vmdl_c')
    const cape = read('models/items/invoker/dark_artistry/dark_artistry_cape_model.vmdl_c')
    expect(modelAttachmentBones(body).has('attach_spine')).toBe(false)
    expect(modelAttachmentBones(cape).has('attach_spine')).toBe(true)
    const copied = withAttachments(body, [{ model: cape, names: ['attach_spine'] }])
    expect(modelAttachmentBones(copied).get('attach_spine')).toContain('spine_1')
    expect(modelBoneNames(copied).has('spine_1')).toBe(true)
    // Копирование идемпотентно и не дублирует точку.
    expect(modelAttachmentBones(withAttachments(copied, [{ model: cape, names: ['attach_spine'] }])).has('attach_spine')).toBe(true)
  })

  it('копирование attach_hand_l/attach_hand_r с модели рук на тело героя сохраняет кости кистей', () => {
    const body = read('models/heroes/invoker/invoker.vmdl_c')
    const arms = read('models/items/invoker/immortal_arms_ti7/immortal_arms_ti7.vmdl_c')
    const copied = withAttachments(body, [{ model: arms, names: ['attach_hand_l', 'attach_hand_r'] }])
    const atts = modelAttachmentBones(copied)
    expect(atts.get('attach_hand_l')).toContain('wrist_l')
    expect(atts.get('attach_hand_r')).toContain('wrist_r')
  })

  it('Io: модель арканы ставится телом и получает нумерацию последовательностей как у wisp', () => {
    const wisp = read('models/heroes/wisp/wisp.vmdl_c')
    const arcana = read('models/items/io/io_ti7/io_ti7.vmdl_c')
    const numbered = numberedAs(arcana, wisp)
    expect(numbered).not.toBeNull()
    const kv = readKv3(resourceBlock(numbered!, 'ASEQ').data)
    const root = kv.root.kind === 'object' ? kv.root : null
    const list = root?.members.get('m_localSequenceNameArray')
    expect(list?.kind).toBe('array')
    const names = list?.kind === 'array' ? list.items.map((x) => (x.kind === 'string' ? x.value : '')) : []
    expect(names.length).toBe(15)
    expect(names[1]).toBe('ti7_io_idle')
    expect(names[4]).toBe('attack')
    // У арканы есть собственный меш и материал — она ставится под путь тела wisp целиком.
    expect(references(arcana).some((r) => r.includes('io_ti7.vmat'))).toBe(true)
    const ctrl = readKv3(resourceBlock(arcana, 'CTRL').data).root
    const em = ctrl.kind === 'object' ? ctrl.members.get('embedded_meshes') : undefined
    const meshNames = em?.kind === 'array' ? em.items.map((x) => {
      if (x.kind !== 'object') return ''
      const name = x.members.get('name')
      return name?.kind === 'string' ? name.value : ''
    }) : []
    expect(meshNames).toContain('io_immortal_model')
  })

  it('Dark Artistry Cape: меш плаща с материалом вливается в тело Invoker, кости плаща остаются на скелете героя', () => {
    const body = read('models/heroes/invoker/invoker.vmdl_c')
    const cape = read('models/items/invoker/dark_artistry/dark_artistry_cape_model.vmdl_c')
    const merged = mergedModel(body, cape)
    expect(merged).not.toBeNull()
    expect(references(merged!).some((r) => r.includes('dark_artistry_cape_color.vmat'))).toBe(true)
    expect(modelBoneNames(merged!).size).toBe(modelBoneNames(body).size)
    const hidden = withoutMeshes(read('models/heroes/invoker/invoker_cape.vmdl_c'))
    expect(hidden).not.toBeNull()
    const kv = readKv3(resourceBlock(hidden!, 'DATA').data)
    expect(kv.root.kind).toBe('object')
    if (kv.root.kind === 'object') {
      const held = kv.root.members.get('m_nDefaultMeshGroupMask')
      expect(held?.kind).toBe('number')
      if (held?.kind === 'number') expect(Number(numberOf(kv, held))).toBe(0)
      const masks = kv.root.members.get('m_refMeshGroupMasks')
      if (masks?.kind === 'array') {
        for (const m of masks.items) {
          expect(m.kind).toBe('number')
          if (m.kind === 'number') expect(Number(numberOf(kv, m))).toBe(0)
        }
      }
    }
  })

  it('model_skin: Prismatic Zinogre Mail получает радужный набор материалов (skin 3)', () => {
    const model = read('models/items/windrunner/mh_windrunner_zinogre/mh_windrunner_zinogre_shoulder_rainbow.vmdl_c')
    const swaps = modelSkinMaterials(model, 3)
    expect([...swaps.values()].some((v) => v.includes('rainbow'))).toBe(true)
    const skinned = withSkin(model, 3)
    expect(skinned).not.toBeNull()
    expect(skinned!.length).toBeGreaterThan(0)
  })

  it('bodygroup_visibility: Sniper прячет стоковую голову (группа head → 1)', () => {
    const sniper = read('models/heroes/sniper/sniper.vmdl_c')
    const mask = (b: Buffer): number => {
      const kv = readKv3(resourceBlock(b, 'DATA').data)
      const root = kv.root.kind === 'object' ? kv.root : null
      const held = root?.members.get('m_nDefaultMeshGroupMask')
      return held?.kind === 'number' ? Number(numberOf(kv, held)) : -1
    }
    const before = mask(sniper)
    const hidden = withBodygroups(sniper, new Map([['head', 1]]))
    expect(hidden).not.toBeNull()
    expect(mask(hidden!)).not.toBe(before)
    expect(mask(hidden!)).toBe(6)
  })

  it('additional_wearable: вторая модель предмета вливается в первую', () => {
    const belt = read('models/items/axe/demon_blood/demon_blood_belt.vmdl_c')
    const undie = read('models/items/axe/ti9_jungle_axe/axe_ti9__undie.vmdl_c')
    const merged = mergedModel(belt, undie)
    expect(merged).not.toBeNull()
    expect(modelBoneNames(merged!).size).toBeGreaterThan(modelBoneNames(belt).size)
  })

  it('particle_snapshot: снимки частиц оружия существуют под стоковыми путями', () => {
    expect(archive!.has('particles/models/heroes/kunkka/kunkka_sword_default.vsnap_c')).toBe(true)
    expect(archive!.has('particles/models/items/kunkka/sword_admirableadmiral/sword_admirableadmiral.vsnap_c')).toBe(true)
  })

  it('Heaven-Piercing Pauldrons: ambient не требует surface-хитбоксов, кости воротника не трогаем', () => {
    const facts = particleFacts(archive!, 'particles/econ/items/invoker/immortal_armor/invoker_armor_ambient.vpcf')
    expect(facts.surface).toBe(false)
    expect(facts.snapshot).toBe(false)
    // Флаг 0x100 (surface hitboxes) на костях HeavenPiercingPauldronsCollar/Cape ломал ткань при беге.
    const item = read('models/items/invoker/immortal_armor/immortal_armor.vmdl_c')
    const kv = readKv3(resourceBlock(item, 'DATA').data)
    const sk = kv.root.kind === 'object' ? kv.root.members.get('m_modelSkeleton') : undefined
    const names = sk?.kind === 'object' ? sk.members.get('m_boneName') : undefined
    const flags = sk?.kind === 'object' ? sk.members.get('m_nFlag') : undefined
    if (names?.kind === 'array' && flags?.kind === 'array') {
      names.items.forEach((n, i) => {
        if (n.kind === 'string' && /heavenpiercingpauldrons/i.test(n.value)) {
          const f = flags.items[i]
          if (f?.kind === 'number') expect(Number(numberOf(kv, f)) & 0x100).toBe(0)
        }
      })
    }
  })

  it('Heaven-Piercing Pauldrons: симуляция ткани снимается (m_pFeModel → null), PHYS остаётся читаемым', () => {
    const armor = read('models/items/invoker/immortal_armor/immortal_armor.vmdl_c')
    expect(hasCloth(armor)).toBe(true)
    const clean = withoutCloth(armor)
    expect(hasCloth(clean)).toBe(false)
    const kv = readKv3(resourceBlock(clean, 'PHYS').data)
    const root = kv.root.kind === 'object' ? kv.root : null
    expect(root?.members.get('m_pFeModel')?.kind).toBe('other')
    expect(hasCloth(withoutCloth(clean))).toBe(false)
  })

  it('эмблема атаки добавляется к Windranger чистой дочерней строкой без чужого m_bEndCap', () => {
    const root = read('particles/units/heroes/hero_windrunner/windrunner_base_attack.vpcf_c')
    const modifier = 'particles/econ/events/diretide_2020/attack_modifier/attack_modifier_fall20.vpcf'
    const withChild = addParticleChildren(root, [modifier])
    expect(withChild).not.toBeNull()
    expect(references(withChild!).some((r) => r.toLowerCase().includes('attack_modifier_fall20'))).toBe(true)
    const kv = readKv3(resourceBlock(withChild!, 'DATA').data)
    const children = kv.root.kind === 'object' ? kv.root.members.get('m_Children') : undefined
    expect(children?.kind).toBe('array')
    if (children?.kind === 'array') {
      const added = children.items.filter((c) => c.kind === 'object' && c.members.get('m_ChildRef')?.kind === 'string' && (c.members.get('m_ChildRef') as { value: string }).value.toLowerCase().includes('attack_modifier_fall20'))
      expect(added.length).toBe(1)
      expect(added[0].kind === 'object' ? [...added[0].members.keys()] : []).toEqual(['m_ChildRef'])
    }
  })
})
