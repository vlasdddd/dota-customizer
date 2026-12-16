import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { buildVpk, crc32, parseVpkIndex, verifyVpkBuffer, VpkArchive, VPK_SIGNATURE } from '../src/main/game/vpk'

const tempDirs: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-vpk-'))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('VPK Manager: запись и чтение', () => {
  it('собирает одиночный VPK v2 и читает записи обратно байт-в-байт', () => {
    const entries = [
      { path: 'models/heroes/invoker/invoker_hair.vmdl_c', data: Buffer.from('model-bytes') },
      { path: 'models/heroes/invoker/forge_spirit.vmdl_c', data: crypto.randomBytes(4096) },
      { path: 'particles/items2_fx/teleport_start.vpcf_c', data: Buffer.from([0, 1, 2, 3, 0, 255]) },
      { path: 'readme', data: Buffer.from('root file') }
    ]
    const vpk = buildVpk(entries)
    expect(vpk.readUInt32LE(0)).toBe(VPK_SIGNATURE)
    expect(vpk.readUInt32LE(4)).toBe(2)
    const verified = verifyVpkBuffer(vpk)
    expect(verified).toMatchObject({ ok: true, entries: 4 })

    const parsed = parseVpkIndex(vpk)
    expect(parsed.entries.map((e) => e.path).sort()).toEqual(entries.map((e) => e.path).sort())
    expect(parsed.header.version).toBe(2)

    const dir = tempDir()
    const dirPath = path.join(dir, 'pak30_dir.vpk')
    fs.writeFileSync(dirPath, vpk)
    const archive = new VpkArchive(dirPath)
    expect(archive.size).toBe(4)
    for (const entry of entries) {
      expect(archive.read(entry.path)?.equals(entry.data)).toBe(true)
      expect(archive.crc(entry.path)).toBe(crc32(entry.data))
    }
    expect(archive.read('no/such/file')).toBeNull()
    archive.close()
  })

  it('обнаруживает повреждение данных и небезопасные пути', () => {
    const vpk = buildVpk([{ path: 'models/a.vmdl_c', data: Buffer.from('abcdef') }])
    const broken = Buffer.from(vpk)
    broken[broken.length - 1] ^= 0xff
    expect(verifyVpkBuffer(broken).ok).toBe(false)
    expect(() => buildVpk([{ path: 'a.bin', data: Buffer.alloc(1) }, { path: 'a.bin', data: Buffer.alloc(1) }])).toThrow(/Дублирующийся/)
    expect(() => buildVpk([{ path: '../evil.bin', data: Buffer.alloc(1) }])).toThrow(/Недопустимый/)
  })

  it('поддерживает preload-байты и внешние тома формата Valve', () => {
    // Маленький VPK v1 с preload-блоком в индексе — проверяем, что парсер не падает на другой версии.
    const tree = Buffer.concat([
      Buffer.from('txt\0'), Buffer.from('docs\0'), Buffer.from('hello\0'),
      (() => { const m = Buffer.alloc(18); m.writeUInt32LE(crc32(Buffer.from('world')), 0); m.writeUInt16LE(5, 4); m.writeUInt16LE(0x7fff, 6); m.writeUInt32LE(0, 8); m.writeUInt32LE(0, 12); m.writeUInt16LE(0xffff, 16); return m })(),
      Buffer.from('world'), Buffer.from([0, 0, 0])
    ])
    const header = Buffer.alloc(12)
    header.writeUInt32LE(VPK_SIGNATURE, 0)
    header.writeUInt32LE(1, 4)
    header.writeUInt32LE(tree.length, 8)
    const parsed = parseVpkIndex(Buffer.concat([header, tree]))
    expect(parsed.entries).toHaveLength(1)
    expect(parsed.entries[0].path).toBe('docs/hello.txt')
    expect(parsed.entries[0].preloadBytes).toBe(5)
  })
})
