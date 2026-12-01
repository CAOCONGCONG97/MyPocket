import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { phaseLabel } from '../src/shared/haxun-autofill'
import {
  defaultClientTarget,
  encodeSaveInput,
  workerArgs,
  workerScriptText
} from '../src/main/haxun/worker-protocol'

const worker = readFileSync(join(__dirname, '../src/main/haxun/worker.ps1'), 'utf8')

describe('haxun worker protocol', () => {
  const client = defaultClientTarget('C:\\Program Files\\')

  it('targets only the installed client window', () => {
    expect(client).toEqual({
      clientPath: 'C:\\Program Files\\HaxunVPN\\haxun-ui.exe',
      windowClass: 'WailsWebviewWindow',
      windowTitle: '超拼iOA零信任'
    })
  })

  it('never puts the account or password on the command line', () => {
    for (const op of ['query', 'save', 'forget', 'watch'] as const) {
      const args = workerArgs('C:\\data\\w.ps1', op, { target: 'HaxunVPN/login', parentPid: 4321, client })
      expect(args.join(' ')).not.toMatch(/example\.com|secret/i)
      expect(args).toContain('-ParentPid')
      expect(args[args.indexOf('-ParentPid') + 1]).toBe('4321')
      expect(args.slice(0, 6)).toEqual(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\data\\w.ps1'])
    }
    const watch = workerArgs('w.ps1', 'watch', { target: 't', parentPid: 1, client, intervalMs: 900 })
    expect(watch).toEqual(expect.arrayContaining(['-ClientPath', client.clientPath, '-WindowTitle', '超拼iOA零信任', '-IntervalMs', '900']))
  })

  it('sends the password over stdin as base64, or a blank line to keep the saved one', () => {
    const payload = encodeSaveInput('user@example.com', 'p@ss 密码\n')
    const [account, encoded, rest] = payload.split('\n')
    expect(account).toBe('user@example.com')
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe('p@ss 密码\n')
    expect(rest).toBe('')
    expect(encodeSaveInput('user@example.com', null)).toBe('user@example.com\n\n')
  })

  it('writes the worker with a UTF-8 BOM so Windows PowerShell reads the Chinese labels', () => {
    expect(workerScriptText('abc')).toBe('\uFEFFabc')
    expect(workerScriptText('\uFEFFabc')).toBe('\uFEFFabc')
  })

  it('labels a saved but disabled login', () => {
    expect(phaseLabel('filled', false, true)).toContain('凭据管理器')
    expect(phaseLabel('no-client', true)).toContain('还没打开')
  })
})

describe('haxun worker script', () => {
  it('checks the executable path and window title before touching a window', () => {
    expect(worker).toContain('MainModule.FileName')
    expect(worker).toMatch(/\[string\]::Equals\(\$path, \$expected, \[StringComparison\]::OrdinalIgnoreCase\)/)
    expect(worker).toContain('GetWindowText')
    expect(worker).not.toMatch(/Get-Process -Name/)
  })

  it('only types the password into a real password field', () => {
    expect(worker).toMatch(/"账号密码" \{ if \(\$edit\.Current\.IsPassword\)/)
  })

  it('reads the credential only after a login form with empty fields is found', () => {
    const fill = worker.slice(worker.indexOf('function Invoke-FillOnce'), worker.indexOf('function Test-ParentAlive'))
    expect(fill.indexOf("return 'present'")).toBeGreaterThan(-1)
    expect(fill.indexOf('Read-SecretBytes')).toBeGreaterThan(fill.indexOf("return 'present'"))
    expect(fill).toContain('[Array]::Clear($login.Bytes')
  })

  it('keeps the password away from cmdlets and logs', () => {
    expect(worker).not.toContain('ConvertFrom-Json')
    expect(worker).not.toMatch(/Write-(Host|Output|Verbose|Debug|Information)/)
    expect(worker).not.toMatch(/Secret\b(?!Bytes)/)
  })

  it('exits when Private Pocket is gone instead of polling forever', () => {
    expect(worker).toContain('while (Test-ParentAlive)')
  })
})

type Spawned = EventEmitter & {
  args: string[]
  stdin: PassThrough
  stdout: PassThrough
  stderr: PassThrough
  stdinText: string
  killed: boolean
  kill: () => void
}

const spawned: Spawned[] = []
const handlers = new Map<string, (...args: unknown[]) => unknown>()
let userData = ''
let replies: Record<string, string> = {}

vi.mock('node:child_process', () => ({
  spawn: (_cmd: string, args: string[]) => {
    const child = new EventEmitter() as Spawned
    child.args = args
    child.stdin = new PassThrough()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.stdinText = ''
    child.killed = false
    child.kill = () => {
      child.killed = true
    }
    child.stdin.on('data', (chunk) => (child.stdinText += String(chunk)))
    const op = args[args.indexOf('-Op') + 1]
    spawned.push(child)
    if (op !== 'watch') {
      child.stdin.on('finish', () => {
        child.stdout.end(replies[op] ?? '{"ok":true}\n')
        setTimeout(() => child.emit('exit', 0), 0)
      })
    }
    return child
  }
}))

vi.mock('electron', () => ({
  app: { getPath: () => userData },
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) }
}))

vi.mock('../src/main/haxun/worker.ps1?raw', () => ({ default: '# worker' }))

describe('HaxunAutofillController', () => {
  beforeEach(() => {
    spawned.length = 0
    handlers.clear()
    userData = mkdtempSync(join(tmpdir(), 'haxun-test-'))
    replies = { query: '{"saved":true,"account":"user@example.com"}\n' }
    Object.defineProperty(process, 'platform', { value: 'win32' })
  })

  async function controller() {
    const { HaxunAutofillController } = await import('../src/main/haxun/controller')
    const instance = new HaxunAutofillController()
    instance.init()
    return instance
  }

  it('does not switch itself on just because a credential already exists', async () => {
    const instance = await controller()
    instance.startIfEnabled()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(spawned).toHaveLength(0)
    instance.stop()
  })

  it('starts watching on launch only after the user enabled it', async () => {
    writeFileSync(join(userData, 'haxun-autofill.json'), '{"enabled":true}')
    const instance = await controller()
    instance.startIfEnabled()
    await new Promise((resolve) => setTimeout(resolve, 20))
    const ops = spawned.map((child) => child.args[child.args.indexOf('-Op') + 1])
    expect(ops).toEqual(['query', 'watch'])
    instance.stop()
    expect(spawned[1].killed).toBe(true)
  })

  it('saves through stdin, keeps the pref file free of secrets, and writes the worker with a BOM', async () => {
    replies.query = '{"saved":false,"account":""}\n'
    const instance = await controller()
    const state = await handlers.get('haxun:save')?.(
      {},
      { account: ' user@example.com ', password: 'Top-Secret-1', confirm: 'Top-Secret-1' }
    )
    expect(state).toMatchObject({ enabled: true, saved: true, account: 'user@example.com' })
    const save = spawned.find((child) => child.args.includes('save'))!
    expect(save.args.join(' ')).not.toContain('Top-Secret-1')
    expect(save.args.join(' ')).not.toContain('user@example.com')
    expect(save.stdinText).toBe(`user@example.com\n${Buffer.from('Top-Secret-1').toString('base64')}\n`)
    expect(readFileSync(join(userData, 'haxun-autofill.json'), 'utf8')).toBe('{"enabled":true}')
    expect(readFileSync(join(userData, 'haxun-autofill-worker.ps1'), 'utf8').startsWith('\uFEFF')).toBe(true)
    instance.stop()
  })

  it('rejects mismatched passwords before starting PowerShell for the save', async () => {
    const instance = await controller()
    await expect(
      handlers.get('haxun:save')?.({}, { account: 'user@example.com', password: 'a', confirm: 'b' })
    ).rejects.toThrow('两次密码不一致')
    expect(spawned.some((child) => child.args.includes('save'))).toBe(false)
    instance.stop()
  })
})
