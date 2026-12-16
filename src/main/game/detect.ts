import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import type { GameInfo, ModFolderChoice } from '../../shared/types'

export const MOD_FOLDERS = ['russian', 'koreana', 'schinese'] as const
export type ModFolderSuffix = (typeof MOD_FOLDERS)[number]

export interface SteamInfo {
  clientVersion: string
  serverVersion: string
  versionDate: string
  versionTime: string
  sourceRevision: string
  appId: string
  productName: string
}

function unescapeVdf(value: string): string {
  return value.replace(/\\\\/g, '\\').replace(/\\"/g, '"')
}

function readSteamLibraries(): string[] {
  const libraries: string[] = []
  const candidates: string[] = []
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
        encoding: 'latin1',
        windowsHide: true,
        timeout: 4000
      })
      const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(out)
      if (m) candidates.push(m[1].trim())
    } catch { /* Steam не установлен или ключ недоступен */ }
    try {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', '/v', 'InstallPath'], {
        encoding: 'latin1',
        windowsHide: true,
        timeout: 4000
      })
      const m = /InstallPath\s+REG_SZ\s+(.+)/i.exec(out)
      if (m) candidates.push(m[1].trim())
    } catch { /* нет ключа */ }
  }
  candidates.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam', '/usr/local/share/Steam', path.join(os.homedir(), '.steam', 'steam'))
  for (const raw of candidates) {
    const root = path.resolve(raw.replace(/\//g, path.sep))
    if (!libraries.includes(root) && fs.existsSync(root)) libraries.push(root)
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf')
    try {
      const text = fs.readFileSync(vdf, 'utf8')
      const re = /"path"\s+"((?:[^"\\]|\\.)*)"/g
      let m: RegExpExecArray | null
      while ((m = re.exec(text))) {
        const lib = path.resolve(unescapeVdf(m[1]))
        if (!libraries.includes(lib)) libraries.push(lib)
      }
    } catch { /* библиотека не настроена */ }
  }
  return libraries
}

export function findDotaInstall(overrideDir?: string | null): string | null {
  const candidates: string[] = []
  const envDir = overrideDir || process.env.DOTA_CUSTOMIZER_GAME_DIR
  if (envDir) {
    const resolved = path.resolve(envDir)
    // Разрешаем указать как папку установки, так и game/dota или game
    candidates.push(resolved, path.dirname(resolved), path.dirname(path.dirname(resolved)), path.dirname(path.dirname(path.dirname(resolved))))
  }
  for (const lib of readSteamLibraries()) {
    candidates.push(path.join(lib, 'steamapps', 'common', 'dota 2 beta'))
  }
  try {
    const libText = fs.readFileSync(path.join('C:\\Program Files (x86)\\Steam', 'steamapps', 'libraryfolders.vdf'), 'utf8')
    const re = /"path"\s+"((?:[^"\\]|\\.)*)"/g
    let m: RegExpExecArray | null
    while ((m = re.exec(libText))) candidates.push(path.join(unescapeVdf(m[1]), 'steamapps', 'common', 'dota 2 beta'))
  } catch { /* уже проверено выше */ }

  const seen = new Set<string>()
  for (const candidate of candidates) {
    const dir = path.resolve(candidate)
    const key = dir.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (fs.existsSync(path.join(dir, 'game', 'dota', 'pak01_dir.vpk'))) return dir
  }
  return null
}

export function readSteamInfo(installDir: string): SteamInfo | null {
  const file = path.join(installDir, 'game', 'dota', 'steam.inf')
  try {
    const text = fs.readFileSync(file, 'utf8')
    const kv = new Map<string, string>()
    for (const line of text.split(/\r?\n/)) {
      const m = /^([^=]+)=(.*)$/.exec(line.trim())
      if (m) kv.set(m[1].trim(), m[2].trim())
    }
    return {
      clientVersion: kv.get('ClientVersion') ?? '',
      serverVersion: kv.get('ServerVersion') ?? '',
      versionDate: kv.get('VersionDate') ?? '',
      versionTime: kv.get('VersionTime') ?? '',
      sourceRevision: kv.get('SourceRevision') ?? '',
      appId: kv.get('appID') ?? '570',
      productName: kv.get('ProductName') ?? 'dota2'
    }
  } catch {
    return null
  }
}

export function gameBuildStamp(info: SteamInfo | null): string {
  if (!info) return 'unknown'
  return `${info.clientVersion}|${info.serverVersion}|${info.versionDate}|${info.sourceRevision}`
}

export function readBootLanguages(installDir: string): { audio: string | null; ui: string | null } {
  try {
    const text = fs.readFileSync(path.join(installDir, 'game', 'dota', 'cfg', 'boot.vcfg'), 'utf8')
    const audio = /"AudioLanguage"\s+"([^"]+)"/i.exec(text)?.[1]?.toLowerCase() ?? null
    const ui = /"UILanguage"\s+"([^"]+)"/i.exec(text)?.[1]?.toLowerCase() ?? null
    return { audio, ui }
  } catch {
    return { audio: null, ui: null }
  }
}

export function resolveModFolder(audioLanguage: string | null, choice: ModFolderChoice): { suffix: ModFolderSuffix; reason: string; followed: boolean } {
  if (choice !== 'auto') {
    return { suffix: choice, reason: `Папка dota_${choice} выбрана вручную в настройках`, followed: false }
  }
  if (audioLanguage && (MOD_FOLDERS as readonly string[]).includes(audioLanguage)) {
    return { suffix: audioLanguage as ModFolderSuffix, reason: `Язык озвучки «${audioLanguage}» — игра монтирует dota_${audioLanguage}`, followed: false }
  }
  return {
    suffix: 'russian',
    reason: 'У английской озвучки нет отдельной папки, поэтому моды кладутся в dota_russian. При установке AudioLanguage переключается на russian (иначе Dota не монтирует эту папку), а при восстановлении оригиналов возвращается обратно',
    followed: false
  }
}

export function dotaIsRunning(): boolean {
  if (process.platform !== 'win32') {
    try {
      const out = execFileSync('pgrep', ['-x', 'dota2'], { encoding: 'utf8', timeout: 3000 })
      return out.trim().length > 0
    } catch {
      return false
    }
  }
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq dota2.exe', '/NH'], { encoding: 'latin1', windowsHide: true, timeout: 4000 })
    return /dota2\.exe/i.test(out)
  } catch {
    return false
  }
}

export function listModPaks(modFolderPath: string | null): string[] {
  if (!modFolderPath) return []
  try {
    return fs.readdirSync(modFolderPath).filter((name) => /^pak\d{2}_dir\.vpk$/i.test(name))
  } catch {
    return []
  }
}

export interface DetectResult {
  info: GameInfo
  installDir: string | null
  steam: SteamInfo | null
}

/** Обнаружение установленной Dota 2 и параметров папки модов (без чтения индекса VPK). */
export function detectGame(overrideDir: string | null, choice: ModFolderChoice): DetectResult {
  const installDir = findDotaInstall(overrideDir)
  if (!installDir) {
    return {
      installDir: null,
      steam: null,
      info: {
        found: false,
        installDir: null,
        gameDir: null,
        version: null,
        versionDate: null,
        build: null,
        indexHash: null,
        indexEntries: 0,
        audioLanguage: null,
        uiLanguage: null,
        modFolder: null,
        modFolderPath: null,
        modFolderReason: 'Dota 2 не найдена. Укажите папку установки через переменную DOTA_CUSTOMIZER_GAME_DIR.',
        dotaRunning: false,
        modFolderFiles: []
      }
    }
  }
  const steam = readSteamInfo(installDir)
  const { audio, ui } = readBootLanguages(installDir)
  const mod = resolveModFolder(audio, choice)
  const gameDir = path.join(installDir, 'game', 'dota')
  const modFolderPath = path.join(installDir, 'game', `dota_${mod.suffix}`)
  return {
    installDir,
    steam,
    info: {
      found: true,
      installDir,
      gameDir,
      version: steam?.clientVersion || null,
      versionDate: steam?.versionDate || null,
      build: steam?.sourceRevision || null,
      indexHash: null,
      indexEntries: 0,
      audioLanguage: audio,
      uiLanguage: ui,
      modFolder: `dota_${mod.suffix}`,
      modFolderPath,
      modFolderReason: mod.reason,
      dotaRunning: dotaIsRunning(),
      modFolderFiles: listModPaks(modFolderPath)
    }
  }
}
