import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const VPK_SIGNATURE = 0x55aa1234
export const VPK_INLINE = 0x7fff
const HEADER_V2 = 28

export interface VpkEntry {
  path: string
  ext: string
  folder: string
  name: string
  crc: number
  preloadBytes: number
  archiveIndex: number
  offset: number
  length: number
  preloadOffset: number
}

export interface VpkHeader {
  version: number
  headerSize: number
  treeSize: number
  fileDataSize: number
  archiveMd5Size: number
  otherMd5Size: number
  signatureSize: number
}

export function readVpkHeader(buf: Buffer): VpkHeader {
  if (buf.length < 12 || buf.readUInt32LE(0) !== VPK_SIGNATURE) {
    throw new Error('Файл не является VPK-архивом (неверная сигнатура)')
  }
  const version = buf.readUInt32LE(4)
  if (version !== 1 && version !== 2) throw new Error(`Неподдерживаемая версия VPK: ${version}`)
  const treeSize = buf.readUInt32LE(8)
  const headerSize = version === 2 ? HEADER_V2 : 12
  if (headerSize + treeSize > buf.length) throw new Error('Индекс VPK обрезан или повреждён')
  return {
    version,
    headerSize,
    treeSize,
    fileDataSize: version === 2 ? buf.readUInt32LE(12) : 0,
    archiveMd5Size: version === 2 ? buf.readUInt32LE(16) : 0,
    otherMd5Size: version === 2 ? buf.readUInt32LE(20) : 0,
    signatureSize: version === 2 ? buf.readUInt32LE(24) : 0
  }
}

function readCString(buf: Buffer, pos: number, limit: number): { value: string; next: number } {
  const end = buf.indexOf(0, pos)
  if (end < 0 || end >= limit) throw new Error('Повреждённое дерево имён VPK')
  return { value: buf.toString('utf8', pos, end), next: end + 1 }
}

/** Читает только индекс (дерево) VPK — без загрузки томов с данными. */
export function parseVpkIndex(buf: Buffer): { header: VpkHeader; entries: VpkEntry[] } {
  const header = readVpkHeader(buf)
  const limit = header.headerSize + header.treeSize
  let pos = header.headerSize
  const entries: VpkEntry[] = []
  let guard = 0
  while (pos < limit) {
    const extRes = readCString(buf, pos, limit)
    pos = extRes.next
    if (extRes.value === '') break
    const ext = extRes.value
    while (pos < limit) {
      const folderRes = readCString(buf, pos, limit)
      pos = folderRes.next
      if (folderRes.value === '') break
      // Корневая папка в дереве VPK записывается одним пробелом.
      const folder = folderRes.value === ' ' ? '' : folderRes.value
      while (pos < limit) {
        const nameRes = readCString(buf, pos, limit)
        pos = nameRes.next
        if (nameRes.value === '') break
        const name = nameRes.value
        if (pos + 18 > limit) throw new Error('Повреждённая запись в дереве VPK')
        const crc = buf.readUInt32LE(pos)
        const preloadBytes = buf.readUInt16LE(pos + 4)
        const archiveIndex = buf.readUInt16LE(pos + 6)
        const offset = buf.readUInt32LE(pos + 8)
        const length = buf.readUInt32LE(pos + 12)
        const terminator = buf.readUInt16LE(pos + 16)
        if (terminator !== 0xffff) throw new Error('Повреждённый терминатор записи VPK')
        if (++guard > 2_000_000) throw new Error('Слишком много записей VPK')
        const preloadOffset = pos + 18
        if (preloadOffset + preloadBytes > limit) throw new Error('Повреждённый preload-блок VPK')
        pos = preloadOffset + preloadBytes
        const full = `${folder ? `${folder}/` : ''}${name}${ext !== ' ' ? `.${ext}` : ''}`
        entries.push({ path: full, ext, folder, name, crc, preloadBytes, archiveIndex, offset, length, preloadOffset })
      }
    }
  }
  return { header, entries }
}

function volumePathFor(dirPath: string, index: number): string {
  const dir = path.dirname(dirPath)
  const base = path.basename(dirPath).replace(/_dir\.vpk$/i, '')
  return path.join(dir, `${base}_${String(index).padStart(3, '0')}.vpk`)
}

/** Открытый игровой VPK: индекс в памяти, данные читаются с диска по требованию. */
export class VpkArchive {
  readonly dirPath: string
  readonly header: VpkHeader
  readonly indexHash: string
  readonly indexSize: number
  readonly dirMtimeMs: number
  readonly dirFileSize: number
  private readonly entries = new Map<string, VpkEntry>()
  private readonly fds = new Map<string, number>()
  private readonly dirFd: number
  private readonly dataBase: number
  private readonly crcCache = new Map<string, number>()

  constructor(dirPath: string) {
    this.dirPath = dirPath
    const stat = fs.statSync(dirPath)
    this.dirMtimeMs = stat.mtimeMs
    this.dirFileSize = stat.size
    const buf = fs.readFileSync(dirPath)
    this.indexSize = buf.length
    const parsed = parseVpkIndex(buf)
    this.header = parsed.header
    for (const entry of parsed.entries) this.entries.set(entry.path, entry)
    this.indexHash = crypto.createHash('sha256').update(buf).digest('hex')
    this.dirFd = fs.openSync(dirPath, 'r')
    // Данные идут сразу после дерева; секции MD5/подписи VPK v2 расположены после данных.
    this.dataBase = parsed.header.headerSize + parsed.header.treeSize
  }

  get size(): number {
    return this.entries.size
  }

  has(filePath: string): boolean {
    return this.entries.has(filePath)
  }

  get(filePath: string): VpkEntry | undefined {
    return this.entries.get(filePath)
  }

  paths(): IterableIterator<string> {
    return this.entries.keys()
  }

  list(): VpkEntry[] {
    return [...this.entries.values()]
  }

  crc(filePath: string): number | null {
    return this.entries.get(filePath)?.crc ?? null
  }

  private fdFor(entry: VpkEntry): { fd: number; base: number } {
    if (entry.archiveIndex === VPK_INLINE) return { fd: this.dirFd, base: this.dataBase }
    let fd = this.fds.get(`a${entry.archiveIndex}`)
    if (fd === undefined) {
      const file = volumePathFor(this.dirPath, entry.archiveIndex)
      fd = fs.openSync(file, 'r')
      this.fds.set(`a${entry.archiveIndex}`, fd)
    }
    return { fd, base: 0 }
  }

  read(filePath: string): Buffer | null {
    const entry = this.entries.get(filePath)
    if (!entry) return null
    const total = entry.preloadBytes + entry.length
    const out = Buffer.allocUnsafe(total)
    if (entry.preloadBytes > 0) {
      fs.readSync(this.dirFd, out, 0, entry.preloadBytes, entry.preloadOffset)
    }
    if (entry.length > 0) {
      const { fd, base } = this.fdFor(entry)
      let read = 0
      while (read < entry.length) {
        const n = fs.readSync(fd, out, entry.preloadBytes + read, entry.length - read, base + entry.offset + read)
        if (n <= 0) throw new Error(`Не удалось дочитать ресурс ${filePath} из тома VPK`)
        read += n
      }
    }
    if (entry.preloadBytes + entry.length > 0 && total !== entry.length + entry.preloadBytes) {
      throw new Error(`Размер ресурса ${filePath} не совпал с индексом`)
    }
    return out
  }

  readText(filePath: string, encoding: BufferEncoding = 'utf8'): string | null {
    const data = this.read(filePath)
    return data ? data.toString(encoding) : null
  }

  close(): void {
    for (const fd of this.fds.values()) {
      try { fs.closeSync(fd) } catch { /* уже закрыт */ }
    }
    this.fds.clear()
    try { fs.closeSync(this.dirFd) } catch { /* уже закрыт */ }
  }
}

/* ---------- CRC32 и запись VPK ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export interface VpkWriteEntry {
  path: string
  data: Buffer
}

function splitVpkPath(fullPath: string): { ext: string; folder: string; name: string } {
  const normalized = fullPath.replace(/\\/g, '/').replace(/^\/+/, '')
  const slash = normalized.lastIndexOf('/')
  // VPK не допускает пустую строку папки: файлы в корне лежат в папке « ».
  const folder = slash >= 0 ? normalized.slice(0, slash) : ' '
  const file = slash >= 0 ? normalized.slice(slash + 1) : normalized
  const dot = file.lastIndexOf('.')
  if (dot <= 0) return { ext: ' ', folder, name: file }
  return { ext: file.slice(dot + 1), folder, name: file.slice(0, dot) }
}

/** Собирает одиночный VPK v2 (все данные внутри _dir.vpk). */
export function buildVpk(entries: VpkWriteEntry[]): Buffer {
  const seen = new Set<string>()
  const clean = entries.map((entry) => {
    const normalized = entry.path.replace(/\\/g, '/').replace(/^\/+/, '')
    if (!normalized || normalized.includes('..')) throw new Error(`Недопустимый путь в VPK: ${entry.path}`)
    if (seen.has(normalized)) throw new Error(`Дублирующийся путь в VPK: ${normalized}`)
    seen.add(normalized)
    return { path: normalized, data: entry.data, ...splitVpkPath(normalized) }
  })
  clean.sort((a, b) => a.ext.localeCompare(b.ext) || a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name))

  const parts: Buffer[] = []
  let cursor = 0
  const offsets = new Map<string, number>()
  for (const entry of clean) {
    offsets.set(entry.path, cursor)
    cursor += entry.data.length
  }

  let ext = ''
  let folder = ''
  const nul = Buffer.from([0])
  for (const entry of clean) {
    if (entry.ext !== ext) {
      if (ext !== '') parts.push(nul, nul)
      parts.push(Buffer.from(entry.ext, 'utf8'), nul)
      ext = entry.ext
      folder = ''
    }
    if (entry.folder !== folder) {
      if (folder !== '') parts.push(nul)
      parts.push(Buffer.from(entry.folder, 'utf8'), nul)
      folder = entry.folder
    }
    parts.push(Buffer.from(entry.name, 'utf8'), nul)
    const meta = Buffer.alloc(18)
    meta.writeUInt32LE(crc32(entry.data), 0)
    meta.writeUInt16LE(0, 4)
    meta.writeUInt16LE(VPK_INLINE, 6)
    meta.writeUInt32LE(offsets.get(entry.path)!, 8)
    meta.writeUInt32LE(entry.data.length, 12)
    meta.writeUInt16LE(0xffff, 16)
    parts.push(meta)
  }
  // конец списка файлов папки, конец расширения и конец дерева
  parts.push(nul, nul, nul)
  const tree = Buffer.concat(parts)
  const dataSize = cursor
  const header = Buffer.alloc(HEADER_V2)
  header.writeUInt32LE(VPK_SIGNATURE, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(tree.length, 8)
  header.writeUInt32LE(dataSize, 12)
  header.writeUInt32LE(0, 16)
  header.writeUInt32LE(0, 20)
  header.writeUInt32LE(0, 24)
  return Buffer.concat([header, tree, ...clean.map((e) => e.data)])
}

/** Проверяет записанный VPK: читает индекс и сверяет CRC каждой записи. */
export function verifyVpkBuffer(buf: Buffer): { ok: boolean; entries: number; error?: string } {
  try {
    const parsed = parseVpkIndex(buf)
    const dataBase = parsed.header.headerSize + parsed.header.treeSize
    const totalSize = dataBase + parsed.header.fileDataSize + parsed.header.archiveMd5Size + parsed.header.otherMd5Size + parsed.header.signatureSize
    if (totalSize !== buf.length) return { ok: false, entries: parsed.entries.length, error: 'Размер файла не совпадает с заголовком VPK' }
    for (const entry of parsed.entries) {
      if (entry.archiveIndex !== VPK_INLINE) return { ok: false, entries: parsed.entries.length, error: 'Ожидался одиночный VPK' }
      const start = dataBase + entry.offset
      const end = start + entry.length
      if (end > buf.length) return { ok: false, entries: parsed.entries.length, error: 'Запись выходит за границы VPK' }
      if (crc32(buf.subarray(start, end)) !== entry.crc) return { ok: false, entries: parsed.entries.length, error: `CRC не совпал: ${entry.path}` }
    }
    return { ok: true, entries: parsed.entries.length }
  } catch (error) {
    return { ok: false, entries: 0, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Список VPK-файлов в папке (только имена, без рекурсии). */
export function listVpkFiles(folder: string): string[] {
  try {
    return fs.readdirSync(folder).filter((name) => /\.vpk$/i.test(name))
  } catch {
    return []
  }
}
