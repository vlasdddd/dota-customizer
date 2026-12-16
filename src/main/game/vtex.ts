import zlib from 'node:zlib'
import { crc32 } from './vpk'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const IEND = Buffer.from('IEND', 'ascii')
const DXT1 = 1
const DXT5 = 2
const BGRA8888 = 28
const FILL_TO_POWER_OF_TWO = 3

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typed), 0)
  return Buffer.concat([len, typed, crc])
}

/** Минимальный PNG-энкодер: RGBA8, фильтр None. Без внешних зависимостей. */
export function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

function pngFromVtex(buf: Buffer): Buffer | null {
  if (buf.length < 16) return null
  const headerBytes = buf.readUInt32LE(0)
  if (!headerBytes || headerBytes + 8 >= buf.length) return null
  if (buf.compare(PNG_SIGNATURE, 0, 8, headerBytes, headerBytes + 8) !== 0) return null
  const end = buf.lastIndexOf(IEND)
  if (end < 0 || end + 8 !== buf.length) return null
  return buf.subarray(headerBytes)
}

function dataAt(buf: Buffer): number {
  if (buf.length < 16) return -1
  const blocksAt = 8 + buf.readUInt32LE(8)
  const count = buf.readUInt32LE(12)
  let data = -1
  for (let i = 0; i < count && blocksAt + i * 12 + 12 <= buf.length; i++) {
    const at = blocksAt + i * 12
    if (buf.toString('latin1', at, at + 4) === 'DATA') data = at + 4 + buf.readUInt32LE(at + 4)
  }
  return data
}

function decodeColourBlock(b: Buffer, at: number, out: Uint8Array, dxt1: boolean): void {
  const c0 = b.readUInt16LE(at)
  const c1 = b.readUInt16LE(at + 2)
  const expand = (c: number): [number, number, number] => [
    ((c >> 11) & 31) * 255 / 31,
    ((c >> 5) & 63) * 255 / 63,
    (c & 31) * 255 / 31
  ]
  const p0 = expand(c0)
  const p1 = expand(c1)
  const fourColours = !dxt1 || c0 > c1
  const mix = (a: number[], bb: number[], t: number): number[] => a.map((v, i) => v * (1 - t) + bb[i] * t)
  const pal: number[][] = [
    p0,
    p1,
    fourColours ? mix(p0, p1, 1 / 3) : mix(p0, p1, 1 / 2),
    fourColours ? mix(p0, p1, 2 / 3) : [0, 0, 0]
  ]
  const bits = b.readUInt32LE(at + 4)
  for (let i = 0; i < 16; i++) {
    const k = (bits >>> (2 * i)) & 3
    out[i * 4] = Math.round(pal[k][0])
    out[i * 4 + 1] = Math.round(pal[k][1])
    out[i * 4 + 2] = Math.round(pal[k][2])
    out[i * 4 + 3] = dxt1 && !fourColours && k === 3 ? 0 : 255
  }
}

function decodeAlphaBlock(b: Buffer, at: number, out: Uint8Array): void {
  const a0 = b[at]
  const a1 = b[at + 1]
  const pal: number[] = [a0, a1]
  if (a0 > a1) {
    for (let i = 1; i < 7; i++) pal.push(((7 - i) * a0 + i * a1) / 7)
  } else {
    for (let i = 1; i < 5; i++) pal.push(((5 - i) * a0 + i * a1) / 5)
    pal.push(0, 255)
  }
  const lo = b.readUIntLE(at + 2, 3)
  const hi = b.readUIntLE(at + 5, 3)
  for (let i = 0; i < 16; i++) {
    const index = i < 8 ? (lo >>> (3 * i)) & 7 : (hi >>> (3 * (i - 8))) & 7
    out[i * 4 + 3] = Math.round(pal[index])
  }
}

function fillSize(buf: Buffer, data: number): { width: number; height: number } | null {
  if (data < 0 || data + 40 > buf.length) return null
  const first = data + 32 + buf.readUInt32LE(data + 32)
  const count = Math.min(buf.readUInt32LE(data + 36), 24)
  for (let i = 0; i < count; i++) {
    const at = first + i * 12
    if (at + 12 > buf.length) return null
    if (buf.readUInt32LE(at) !== FILL_TO_POWER_OF_TWO) continue
    const valueAt = at + 4 + buf.readUInt32LE(at + 4)
    if (valueAt + 6 > buf.length) return null
    const width = buf.readUInt16LE(valueAt + 2)
    const height = buf.readUInt16LE(valueAt + 4)
    return width && height ? { width, height } : null
  }
  return null
}

function decodeCompressed(buf: Buffer, header: number, data: number): { width: number; height: number; rgba: Buffer } | null {
  const width = buf.readUInt16LE(data + 20)
  const height = buf.readUInt16LE(data + 22)
  const depth = buf.readUInt16LE(data + 24)
  const format = buf[data + 26]
  const mips = buf[data + 27]
  if ((format !== DXT1 && format !== DXT5 && format !== BGRA8888) || mips !== 1 || depth > 1 || !width || !height) return null
  if (format === BGRA8888) {
    if (buf.length - header !== width * height * 4) return null
    const rgba = Buffer.from(buf.subarray(header))
    for (let i = 0; i < rgba.length; i += 4) {
      const b = rgba[i]
      rgba[i] = rgba[i + 2]
      rgba[i + 2] = b
    }
    return { width, height, rgba }
  }
  const blockSize = format === DXT1 ? 8 : 16
  const across = Math.ceil(width / 4)
  const down = Math.ceil(height / 4)
  if (header + across * down * blockSize !== buf.length) return null
  const rgba = Buffer.alloc(width * height * 4)
  const block = new Uint8Array(64)
  for (let by = 0; by < down; by++) {
    for (let bx = 0; bx < across; bx++) {
      const at = header + (by * across + bx) * blockSize
      decodeColourBlock(buf, format === DXT1 ? at : at + 8, block, format === DXT1)
      if (format === DXT5) decodeAlphaBlock(buf, at, block)
      for (let y = 0; y < 4 && by * 4 + y < height; y++) {
        for (let x = 0; x < 4 && bx * 4 + x < width; x++) {
          const to = ((by * 4 + y) * width + bx * 4 + x) * 4
          rgba[to] = block[(y * 4 + x) * 4]
          rgba[to + 1] = block[(y * 4 + x) * 4 + 1]
          rgba[to + 2] = block[(y * 4 + x) * 4 + 2]
          rgba[to + 3] = block[(y * 4 + x) * 4 + 3]
        }
      }
    }
  }
  if (buf.subarray(0, header).includes('YCoCg Conv', 0, 'latin1')) {
    const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))
    for (let i = 0; i < rgba.length; i += 4) {
      const scale = (rgba[i + 2] >> 3) + 1
      const co = (rgba[i] - 128) / scale
      const cg = (rgba[i + 1] - 128) / scale
      const y = rgba[i + 3]
      rgba[i] = clamp(y + co - cg)
      rgba[i + 1] = clamp(y + cg)
      rgba[i + 2] = clamp(y - co - cg)
      rgba[i + 3] = 255
    }
  }
  return { width, height, rgba }
}

/**
 * Достаёт картинку из .vtex_c: готовый PNG внутри ресурса либо DXT1/DXT5/BGRA8888.
 * Возвращает null для неподдерживаемых форматов — вызывающий код покажет заглушку.
 */
export function pictureFromVtex(buf: Buffer): Buffer | null {
  const embedded = pngFromVtex(buf)
  if (embedded) return embedded
  const header = buf.readUInt32LE(0)
  const data = dataAt(buf)
  if (header <= 0 || header > buf.length || data < 0) return null
  const image = decodeCompressed(buf, header, data)
  if (!image) return null
  const fill = fillSize(buf, data)
  if (!fill || fill.width > image.width || fill.height > image.height) {
    return encodePng(image.width, image.height, image.rgba)
  }
  const cut = Buffer.alloc(fill.width * fill.height * 4)
  for (let y = 0; y < fill.height; y++) {
    image.rgba.copy(cut, y * fill.width * 4, y * image.width * 4, (y * image.width + fill.width) * 4)
  }
  return encodePng(fill.width, fill.height, cut)
}
