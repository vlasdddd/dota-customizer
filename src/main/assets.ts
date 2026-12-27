import type { CatalogService } from './catalog/service'
import { pictureFromVtex } from './game/vtex'

const MAX_CACHE_BYTES = 64 * 1024 * 1024

/** Отдаёт изображения из ресурсов Dota 2 по мере необходимости (dota-asset://…), с ограниченным LRU-кэшем. */
export class AssetService {
  private readonly catalog: CatalogService
  private readonly cache = new Map<string, Buffer>()
  private cacheBytes = 0
  private misses = new Set<string>()

  constructor(catalog: CatalogService) {
    this.catalog = catalog
  }

  clear(): void {
    this.cache.clear()
    this.cacheBytes = 0
    this.misses.clear()
  }

  cacheStats(): { entries: number; bytes: number } {
    return { entries: this.cache.size, bytes: this.cacheBytes }
  }

  private candidates(host: string, pathname: string): string[] {
    const parts = pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p))
    if (host === 'hero' && parts.length >= 2) {
      const heroId = parts[0].replace(/[^a-z0-9_]/gi, '').toLowerCase()
      const kind = parts[1]
      if (!heroId) return []
      if (kind === 'icon') {
        return [
          `panorama/images/heroes/icons/npc_dota_hero_${heroId}_png.vtex_c`,
          `panorama/images/heroes/npc_dota_hero_${heroId}_png.vtex_c`
        ]
      }
      return [
        `panorama/images/heroes/selection/npc_dota_hero_${heroId}_png.vtex_c`,
        `panorama/images/heroes/npc_dota_hero_${heroId}_png.vtex_c`,
        `panorama/images/heroes/icons/npc_dota_hero_${heroId}_png.vtex_c`
      ]
    }
    if (host === 'item' && parts.length >= 1) {
      const rawId = parts[0]
      const itemId = rawId.replace(/[^0-9]/g, '')
      const catalog = this.catalog.data?.items
      const item = catalog?.[rawId] ?? catalog?.[itemId]
      const inv = item?.imageInventory
      if (!inv) return []
      const clean = inv.replace(/^\/+/, '').replace(/\.(png|vtex)$/i, '')
      return [`panorama/images/${clean}_png.vtex_c`]
    }
    return []
  }

  private remember(key: string, png: Buffer): void {
    const existing = this.cache.get(key)
    if (existing) {
      this.cacheBytes -= existing.length
      this.cache.delete(key)
    }
    this.cache.set(key, png)
    this.cacheBytes += png.length
    while (this.cacheBytes > MAX_CACHE_BYTES && this.cache.size > 0) {
      const oldest = this.cache.keys().next().value as string | undefined
      if (oldest === undefined) break
      const buf = this.cache.get(oldest)!
      this.cache.delete(oldest)
      this.cacheBytes -= buf.length
    }
  }

  resolveImage(host: string, pathname: string): Buffer | null {
    const candidates = this.candidates(host, pathname)
    const archive = this.catalog.archive
    if (!archive || candidates.length === 0) return null
    for (const key of candidates) {
      const cached = this.cache.get(key)
      if (cached) {
        // Обновляем позицию в LRU
        this.cache.delete(key)
        this.cache.set(key, cached)
        return cached
      }
      if (this.misses.has(key)) continue
      if (!archive.has(key)) {
        this.misses.add(key)
        continue
      }
      try {
        const raw = archive.read(key)
        if (!raw) {
          this.misses.add(key)
          continue
        }
        const png = pictureFromVtex(raw)
        if (!png) {
          this.misses.add(key)
          continue
        }
        this.remember(key, png)
        return png
      } catch {
        this.misses.add(key)
      }
    }
    return null
  }

  async handle(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url)
      const png = this.resolveImage(url.hostname, url.pathname)
      if (!png) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          'Content-Length': String(png.length)
        }
      })
    } catch {
      return new Response('Bad request', { status: 400 })
    }
  }
}
