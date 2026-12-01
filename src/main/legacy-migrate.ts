import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { LEGACY_APP_ID } from '../shared/legacy-names'
import { chooseLegacyUserData, copyUserDataTree, installLocationsDiffer } from '../shared/legacy-user-data'

function regQuery(key: string, value: string): string {
  try {
    const output = execFileSync('reg.exe', ['query', key, '/v', value], {
      windowsHide: true,
      encoding: 'utf8'
    })
    const match = /REG_\w+\s+(.+)$/m.exec(output)
    return match?.[1]?.trim() ?? ''
  } catch {
    return ''
  }
}

function shortcutScript(linkPath: string, targetPath: string): string {
  const escape = (value: string): string => value.replace(/'/g, "''")
  return [
    "$shell = New-Object -ComObject WScript.Shell",
    `$shortcut = $shell.CreateShortcut('${escape(linkPath)}')`,
    `$shortcut.TargetPath = '${escape(targetPath)}'`,
    '$shortcut.Save()'
  ].join('; ')
}

function ensureShortcut(linkPath: string, targetPath: string): void {
  if (existsSync(linkPath) || !existsSync(targetPath)) {
    return
  }
  mkdirSync(dirname(linkPath), { recursive: true })
  spawnSync('powershell.exe', ['-NoProfile', '-Command', shortcutScript(linkPath, targetPath)], {
    windowsHide: true
  })
}

/**
 * 新目录为空时复制旧 userData。旧安装登记若指向另一个目录，静默卸掉，避免「应用」里留下两个私人口袋。
 * 卸掉后若桌面或开始菜单快捷方式被一起删掉，再按当前程序补上。
 */
export function migrateFromLegacyInstall(): void {
  if (process.platform !== 'win32') {
    return
  }
  const newDir = app.getPath('userData')
  const legacyDir = chooseLegacyUserData(app.getPath('appData'), newDir)
  if (legacyDir) {
    try {
      copyUserDataTree(legacyDir, newDir)
      console.info(`[migrate] copied user data from ${legacyDir}`)
    } catch (error) {
      console.warn('[migrate] user data copy failed', error instanceof Error ? error.message : 'unknown')
    }
  }

  const uninstallKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${LEGACY_APP_ID}`
  const location = regQuery(uninstallKey, 'InstallLocation')
  const uninstall = regQuery(uninstallKey, 'UninstallString')
  const currentDir = dirname(process.execPath)
  if (!uninstall || !installLocationsDiffer(location, currentDir)) {
    return
  }
  const command = uninstall.includes('/S') ? uninstall : `${uninstall} /S`
  spawnSync('cmd.exe', ['/d', '/s', '/c', command], { windowsHide: true })
  const desktop = join(app.getPath('desktop'), '私人口袋.lnk')
  const startMenu = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', '私人口袋.lnk')
  ensureShortcut(desktop, process.execPath)
  ensureShortcut(startMenu, process.execPath)
}
