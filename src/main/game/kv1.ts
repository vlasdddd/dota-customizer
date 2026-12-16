export type KVValue = string | KVObject | KVValue[]
export interface KVObject {
  [key: string]: KVValue
}

export interface KVParseOptions {
  /**
   * Сохранять повторяющиеся ключи как массив значений. В items_game.txt внутри
   * visuals многократно повторяется ключ "asset_modifier" (например, у эмблем:
   * particle_create + diretide_effect + particle_create); обычный объект оставил бы
   * только последний блок.
   */
  preserveDuplicates?: boolean
}

/**
 * Текстовый KeyValues v1 (формат items_game.txt, npc_heroes.txt).
 * Файлы Dota 2 могут содержать байты не в UTF-8, поэтому вызывающий код
 * передаёт latin1-строку; для имён и путей этого достаточно.
 */
export function parseKV1(text: string, options: KVParseOptions = {}): KVObject {
  let i = 0
  const n = text.length
  const preserve = options.preserveDuplicates === true

  const put = (obj: KVObject, key: string, value: KVValue): void => {
    if (!preserve || !(key in obj)) {
      obj[key] = value
      return
    }
    const prev = obj[key]
    if (Array.isArray(prev)) prev.push(value)
    else obj[key] = [prev, value]
  }

  const skip = (): void => {
    while (i < n) {
      const c = text.charCodeAt(i)
      if (c <= 32 || c === 0xfeff) {
        i++
        continue
      }
      if (c === 47 && text.charCodeAt(i + 1) === 47) {
        while (i < n && text.charCodeAt(i) !== 10) i++
        continue
      }
      if (c === 47 && text.charCodeAt(i + 1) === 42) {
        i += 2
        while (i < n && !(text.charCodeAt(i) === 42 && text.charCodeAt(i + 1) === 47)) i++
        i += 2
        continue
      }
      break
    }
  }

  const readQuoted = (): string => {
    i++ // открывающая кавычка
    let out = ''
    while (i < n) {
      const ch = text[i++]
      if (ch === '"') break
      if (ch === '\\' && i < n) {
        const esc = text[i++]
        if (esc === 'n') out += '\n'
        else if (esc === 't') out += '\t'
        else if (esc === 'r') out += '\r'
        else if (esc === '\\') out += '\\'
        else if (esc === '"') out += '"'
        else out += esc
      } else {
        out += ch
      }
    }
    return out
  }

  const readBare = (): string => {
    let out = ''
    while (i < n) {
      const ch = text[i]
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '{' || ch === '}' || ch === '"') break
      out += ch
      i++
    }
    return out
  }

  const readKey = (): string => {
    skip()
    return text[i] === '"' ? readQuoted() : readBare()
  }

  const readValue = (depth: number): KVValue => {
    skip()
    if (i >= n) throw new Error('KV1: неожиданный конец файла')
    if (text[i] === '{') {
      i++
      const obj: KVObject = {}
      while (true) {
        skip()
        if (i >= n) throw new Error('KV1: не закрыта фигурная скобка')
        if (text[i] === '}') {
          i++
          break
        }
        const key = readKey()
        if (key === '') throw new Error('KV1: пустой ключ')
        put(obj, key, readValue(depth + 1))
      }
      return obj
    }
    if (text[i] === '"') return readQuoted()
    return readBare()
  }

  const root: KVObject = {}
  skip()
  if (i < n && text[i] === '{') {
    const inner = readValue(0) as KVObject
    Object.assign(root, inner)
  } else {
    while (i < n) {
      skip()
      if (i >= n) break
      const key = readKey()
      if (!key) break
      put(root, key, readValue(0))
    }
  }
  return root
}

/** Безопасно достаёт вложенный объект по цепочке ключей. */
export function kvObject(value: KVValue | undefined): KVObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

export function kvString(value: KVValue | undefined, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function kvPath(obj: KVObject | null, ...keys: string[]): KVValue | undefined {
  let cur: KVValue | undefined = obj ?? undefined
  for (const key of keys) {
    const o = kvObject(cur)
    if (!o) return undefined
    cur = o[key]
  }
  return cur
}
