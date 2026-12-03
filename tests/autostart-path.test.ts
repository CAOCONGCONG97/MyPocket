import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { isEphemeralTempPath, resolveAutoStartTarget } from '../src/core/autostart-path'
import {
  AUTOSTART_RUN_VALUE,
  buildEnableStartupApprovedScript,
  buildGetRunValueScript,
  buildGetStartupApprovedScript,
  buildSetRunValueScript,
  encodePowerShellCommand,
  escapePowerShellSingleQuoted,
  runCommandPointsToPath,
  runQueryPointsToPath,
  startupApprovedEnabledFromQuery,
  startupApprovedHexEnabled
} from '../src/core/autostart-registry'

describe('resolveAutoStartTarget', () => {
  it('prefers PORTABLE_EXECUTABLE_FILE over temp execPath', () => {
    const resolved = resolveAutoStartTarget({
      portableExecutableFile: 'C:\\Users\\me\\Desktop\\mypocket-0.1.0-portable.exe',
      execPath: 'C:\\Users\\me\\AppData\\Local\\Temp\\abc123\\强制休息提醒.exe',
      packaged: true,
      appPath: 'C:\\Users\\me\\AppData\\Local\\Temp\\abc123\\resources\\app.asar'
    })
    expect(resolved.source).toBe('portable')
    expect(resolved.path).toContain('portable.exe')
    expect(resolved.args).toEqual([])
  })

  it('uses installed execPath when packaged without portable env', () => {
    const resolved = resolveAutoStartTarget({
      execPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\强制休息提醒\\强制休息提醒.exe',
      packaged: true,
      appPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\强制休息提醒\\resources\\app.asar'
    })
    expect(resolved.source).toBe('packaged')
    expect(resolved.path).toBe('C:\\Users\\me\\AppData\\Local\\Programs\\强制休息提醒\\强制休息提醒.exe')
  })

  it('dev mode points electron with app path args', () => {
    const resolved = resolveAutoStartTarget({
      execPath: 'C:\\Users\\me\\dev\\mypocket\\node_modules\\electron\\dist\\electron.exe',
      packaged: false,
      appPath: 'C:\\Users\\me\\dev\\mypocket'
    })
    expect(resolved.source).toBe('dev')
    expect(resolved.args[0]).toBe('C:\\Users\\me\\dev\\mypocket')
  })
})

describe('isEphemeralTempPath', () => {
  it('detects temp extract dirs', () => {
    expect(
      isEphemeralTempPath('C:\\Users\\me\\AppData\\Local\\Temp\\3LrSZdIysZ1\\强制休息提醒.exe', [
        'C:\\Users\\me\\AppData\\Local\\Temp'
      ])
    ).toBe(true)
    expect(
      isEphemeralTempPath('C:\\Users\\me\\AppData\\Local\\Programs\\强制休息提醒\\强制休息提醒.exe', [
        'C:\\Users\\me\\AppData\\Local\\Temp'
      ])
    ).toBe(false)
  })
})

describe('autostart registry helpers', () => {
  it('escapes single quotes for PowerShell', () => {
    expect(escapePowerShellSingleQuoted("a'b")).toBe("a''b")
  })

  it('matches run command to expected path', () => {
    expect(runCommandPointsToPath('"D:\\mypocket\\私人口袋.exe"', 'D:\\mypocket\\私人口袋.exe')).toBe(true)
    expect(runCommandPointsToPath('D:\\mypocket\\私人口袋.exe', 'D:\\mypocket\\私人口袋.exe')).toBe(true)
    expect(runCommandPointsToPath('"D:\\other\\app.exe"', 'D:\\mypocket\\私人口袋.exe')).toBe(false)
  })

  it('builds PowerShell scripts with the Chinese value name', () => {
    expect(buildSetRunValueScript(AUTOSTART_RUN_VALUE, '"D:\\mypocket\\私人口袋.exe"')).toContain(AUTOSTART_RUN_VALUE)
    expect(buildGetRunValueScript(AUTOSTART_RUN_VALUE)).toContain(AUTOSTART_RUN_VALUE)
    expect(buildEnableStartupApprovedScript(AUTOSTART_RUN_VALUE)).toContain('0x02')
    expect(buildGetStartupApprovedScript(AUTOSTART_RUN_VALUE)).toContain('ToString')
  })

  it('parses StartupApproved hex / legacy reg query', () => {
    expect(startupApprovedHexEnabled('020000000000000000000000')).toBe(true)
    expect(startupApprovedHexEnabled('03000000DF58F7E8')).toBe(false)
    expect(startupApprovedEnabledFromQuery('x REG_BINARY    02 00 00 00')).toBe(true)
    expect(runQueryPointsToPath('REG_SZ "D:\\mypocket\\app.exe"', 'D:\\mypocket\\app.exe')).toBe(true)
  })
})

describe.runIf(process.platform === 'win32')('autostart registry on this machine', () => {
  it('writes Run + StartupApproved via PowerShell and reads Unicode path back', () => {
    const probePath = 'D:\\mypocket\\私人口袋.exe'
    const command = `"${probePath}"`

    const runPs = (script: string) =>
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-EncodedCommand',
          encodePowerShellCommand(script)
        ],
        { windowsHide: true, encoding: 'utf8' }
      ).trim()

    runPs(buildSetRunValueScript(AUTOSTART_RUN_VALUE, command))
    runPs(buildEnableStartupApprovedScript(AUTOSTART_RUN_VALUE))

    const runValue = Buffer.from(runPs(buildGetRunValueScript(AUTOSTART_RUN_VALUE)), 'base64').toString(
      'utf8'
    )
    expect(runCommandPointsToPath(runValue, probePath)).toBe(true)

    const approvedHex = runPs(buildGetStartupApprovedScript(AUTOSTART_RUN_VALUE))
    expect(startupApprovedHexEnabled(approvedHex)).toBe(true)
  })
})
