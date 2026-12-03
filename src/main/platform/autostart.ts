import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { app } from 'electron'
import { isEphemeralTempPath, resolveAutoStartTarget, type AutoStartTarget } from '../../core/autostart-path'
import {
  AUTOSTART_RUN_VALUE,
  buildEnableStartupApprovedScript,
  buildGetRunValueScript,
  buildGetStartupApprovedScript,
  buildRemoveRunValueScript,
  buildRemoveStartupApprovedScript,
  buildSetRunValueScript,
  encodePowerShellCommand,
  runCommandPointsToPath,
  startupApprovedHexEnabled
} from '../../core/autostart-registry'
import { LEGACY_RUN_VALUES } from '../../shared/legacy-names'

export { AUTOSTART_RUN_VALUE }

export type AutoStartResult = {
  ok: boolean
  enabled: boolean
  path?: string
  message?: string
}

function currentTarget(): AutoStartTarget {
  return resolveAutoStartTarget({
    portableExecutableFile: process.env.PORTABLE_EXECUTABLE_FILE,
    execPath: process.execPath,
    packaged: app.isPackaged,
    appPath: app.getAppPath()
  })
}

function quoteForCommandLine(value: string): string {
  if (!/[ \t"]/g.test(value)) {
    return value
  }
  return `"${value.replace(/"/g, '\\"')}"`
}

function buildCommand(target: AutoStartTarget): string {
  const parts = [quoteForCommandLine(target.path), ...target.args.map(quoteForCommandLine)]
  return parts.join(' ')
}

function runPowerShell(script: string): string {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShellCommand(script)],
    { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim()
}

function tryRunPowerShell(script: string): string | null {
  try {
    return runPowerShell(script)
  } catch {
    return null
  }
}

function setRunValue(command: string): void {
  runPowerShell(buildSetRunValueScript(AUTOSTART_RUN_VALUE, command))
}

function deleteRunValue(valueName: string): void {
  tryRunPowerShell(buildRemoveRunValueScript(valueName))
}

function deleteStartupApproved(valueName: string): void {
  tryRunPowerShell(buildRemoveStartupApprovedScript(valueName))
}

function enableStartupApproved(valueName: string): void {
  runPowerShell(buildEnableStartupApprovedScript(valueName))
}

function readRunValue(): string | null {
  const encoded = tryRunPowerShell(buildGetRunValueScript(AUTOSTART_RUN_VALUE))
  if (encoded == null || encoded.length === 0) return null
  try {
    return Buffer.from(encoded, 'base64').toString('utf8')
  } catch {
    return null
  }
}

function readStartupApprovedEnabled(valueName: string): boolean | null {
  const hex = tryRunPowerShell(buildGetStartupApprovedScript(valueName))
  if (hex == null) return null
  return startupApprovedHexEnabled(hex)
}

function cleanupLegacyRunValues(): void {
  for (const valueName of LEGACY_RUN_VALUES) {
    deleteRunValue(valueName)
    deleteStartupApproved(valueName)
  }
}

/** Run 键是否存在。 */
export function hasAutoStartRunKey(): boolean {
  return readRunValue() != null
}

/** Run 命令是否指向期望可执行文件。 */
export function runKeyPointsTo(expectedPath: string): boolean {
  const value = readRunValue()
  if (value == null) return false
  return runCommandPointsToPath(value, expectedPath)
}

/**
 * 开机自启：Electron loginItemSettings + PowerShell 写 HKCU Run / StartupApproved。
 * 不用 reg.exe：中文值名与中文路径经 Node 传给 reg 会被代码页弄坏。
 */
export function setAutoStartEnabled(enabled: boolean): AutoStartResult {
  if (process.platform !== 'win32') {
    return { ok: false, enabled: false, message: '仅 Windows 支持开机自启' }
  }

  try {
    const target = currentTarget()
    if (enabled) {
      if (!existsSync(target.path)) {
        return {
          ok: false,
          enabled: false,
          path: target.path,
          message: `自启目标不存在：${target.path}`
        }
      }
      const tempRoots = [process.env.TEMP || '', process.env.TMP || ''].filter(Boolean)
      if (isEphemeralTempPath(target.path, tempRoots)) {
        return {
          ok: false,
          enabled: false,
          path: target.path,
          message:
            '当前运行在临时目录（常见于便携版解压），无法可靠开机自启。请先安装私人口袋后再开启。'
        }
      }
    }

    const command = buildCommand(target)

    app.setLoginItemSettings({
      openAtLogin: enabled,
      enabled,
      path: target.path,
      args: target.args,
      name: AUTOSTART_RUN_VALUE
    })

    cleanupLegacyRunValues()
    if (enabled) {
      setRunValue(command)
      try {
        enableStartupApproved(AUTOSTART_RUN_VALUE)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn('[autostart] StartupApproved write failed', message)
      }
    } else {
      deleteRunValue(AUTOSTART_RUN_VALUE)
      deleteStartupApproved(AUTOSTART_RUN_VALUE)
    }

    const verified = isAutoStartEnabled()
    if (enabled && !verified) {
      if (hasAutoStartRunKey() && runKeyPointsTo(target.path)) {
        const approved = readStartupApprovedEnabled(AUTOSTART_RUN_VALUE)
        if (approved === false) {
          return {
            ok: false,
            enabled: false,
            path: target.path,
            message:
              '启动项已写入，但在「Windows 设置 → 应用 → 启动」中被关闭。请手动打开「私人口袋」。'
          }
        }
        return { ok: true, enabled: true, path: target.path }
      }
      return {
        ok: false,
        enabled: false,
        path: target.path,
        message:
          '写入启动项后读取仍为关闭。请到「Windows 设置 → 应用 → 启动」中允许「私人口袋」。'
      }
    }

    return { ok: true, enabled: verified, path: target.path }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn('[autostart] failed', message)
    return { ok: false, enabled: false, message }
  }
}

export function isAutoStartEnabled(): boolean {
  try {
    const target = currentTarget()
    const fromElectron = app.getLoginItemSettings({
      path: target.path,
      args: target.args
    })
    if (fromElectron.openAtLogin || fromElectron.executableWillLaunchAtLogin) {
      return true
    }
  } catch {
    // fall through
  }

  const runValue = readRunValue()
  if (runValue == null) {
    return false
  }
  const approved = readStartupApprovedEnabled(AUTOSTART_RUN_VALUE)
  if (approved === false) {
    return false
  }
  return true
}
