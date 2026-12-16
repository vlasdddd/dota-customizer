/** Разбор valve-локализации: "ключ" "значение" с экранированием. */
export function parseLocalization(text: string): Map<string, string> {
  const out = new Map<string, string>()
  const re = /^\s*"((?:[^"\\]|\\.)*)"\s+"((?:[^"\\]|\\.)*)"/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const key = m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    const value = m[2]
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
    if (!out.has(key)) out.set(key, value)
  }
  return out
}

export function cleanLocalized(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Собирает словарь: английская база, поверх — русские строки. */
export class Localization {
  private readonly map = new Map<string, string>()

  constructor(layers: Array<Map<string, string>>) {
    for (const layer of layers) {
      for (const [key, value] of layer) this.map.set(key.toLowerCase(), value)
    }
  }

  raw(token: string | undefined | null): string | null {
    if (!token) return null
    let key = token.trim()
    for (let depth = 0; depth < 3; depth++) {
      if (!key) return null
      const lookup = this.map.get(key.replace(/^#/, '').toLowerCase())
      if (!lookup) return null
      if (!lookup.startsWith('#')) return cleanLocalized(lookup) || null
      key = lookup
    }
    return null
  }

  resolve(token: string | undefined | null, fallback = ''): string {
    return this.raw(token) ?? fallback
  }
}
