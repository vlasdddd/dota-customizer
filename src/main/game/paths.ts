const COMPILED_EXTENSIONS = /\.(vmdl|vpcf|vmat|vtex|vsndevts|vjs|vsmart|vsurf|vdata)$/i

/** Путь ресурса в VPK: items_game ссылается на исходные .vmdl/.vpcf, в архиве лежат .vmdl_c/.vpcf_c. */
export function compiledAssetPath(assetPath: string): string {
  const normalized = assetPath.trim().replace(/\\/g, '/').replace(/^\/+/, '')
  if (/_c$/i.test(normalized)) return normalized
  return COMPILED_EXTENSIONS.test(normalized) ? `${normalized}_c` : normalized
}

export function isUnderFolder(root: string, candidate: string): boolean {
  const rel = relativePath(root, candidate)
  return rel !== null && rel !== '' && !rel.startsWith('..') && !rel.includes(':')
}

export function relativePath(root: string, candidate: string): string | null {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const r = norm(root)
  const c = norm(candidate)
  if (c === r) return ''
  if (!c.startsWith(`${r}/`)) return null
  return candidate.replace(/\\/g, '/').slice(root.replace(/\\/g, '/').replace(/\/+$/, '').length + 1)
}

export function safeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()
}
