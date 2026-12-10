import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { phaseLabel } from '../src/shared/haxun-autofill'
import { findHaxunVaultEntry, HAXUN_VAULT_NOTE, HAXUN_VAULT_SITE_NAME } from '../src/shared/haxun-vault'
import type { HaxunVaultPort } from '../src/shared/haxun-vault'
import {
  defaultClientTarget,
  encodeSaveInput,
  encodeTickInput,
  helperArgs
} from '../src/main/haxun/helper-protocol'

const helperSource = readFileSync(join(__dirname, '../native/haxun-fill/Program.cs'), 'utf8')
const helperExe = join(__dirname, '../resources/haxun-fill/haxun-fill.exe')

describe('haxun helper protocol', () => {
  const client = defaultClientTarget('C:\\Program Files\\')

  it('targets only the installed client window', () => {
    expect(client).toEqual({
      clientPath: 'C:\\Program Files\\HaxunVPN\\haxun-ui.exe',
      windowClass: 'WailsWebviewWindow',
      windowTitle: '超拼iOA零信任'
    })
  })

  it('never puts the account, password or totp on the command line', () => {
    for (const op of ['query', 'save', 'forget', 'tick', 'watch'] as const) {
      const { command, args } = helperArgs('C:\\Program Files\\mypocket\\resources\\haxun-fill\\haxun-fill.exe', op, {
        target: 'HaxunVPN/login',
        parentPid: 4321,
        client
      })
      expect(command).toContain('haxun-fill.exe')
      expect(args.join(' ')).not.toMatch(/example\.com|secret|Bypass|powershell/i)
      expect(args).not.toContain('-ExecutionPolicy')
      expect(args[0]).toBe('-Op')
    }
    const tick = helperArgs('helper.exe', 'tick', { target: 't', client })
    expect(tick.args).toEqual(
      expect.arrayContaining(['-ClientPath', client.clientPath, '-WindowTitle', '超拼iOA零信任'])
    )
  })

  it('sends the password over stdin as base64, or a blank line to keep the saved one', () => {
    const payload = encodeSaveInput('user@example.com', 'p@ss 密码\n')
    const [account, encoded, rest] = payload.split('\n')
    expect(account).toBe('user@example.com')
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe('p@ss 密码\n')
    expect(rest).toBe('')
    expect(encodeSaveInput('user@example.com', null)).toBe('user@example.com\n\n')
    expect(encodeTickInput('123456')).toBe('123456\n')
    expect(encodeTickInput(null)).toBe('\n')
  })

  it('labels saved-disabled and code-filled states', () => {
    expect(phaseLabel('filled', false, true)).toContain('密码库')
    expect(phaseLabel('no-login', true, true, { vaultLocked: true })).toContain('密码库还锁着')
    expect(phaseLabel('no-client', true, true, { scanning: true })).toContain('限时扫描中')
    expect(phaseLabel('code-filled', true, true, { scanning: true })).toContain('动态验证码')
  })
})

describe('haxun helper source', () => {
  it('checks the executable path and window title before touching a window', () => {
    expect(helperSource).toContain('MainModule.FileName')
    expect(helperSource).toContain('OrdinalIgnoreCase')
    expect(helperSource).toContain('GetWindowText')
    expect(helperSource).toContain('IsPassword')
    expect(helperSource).toContain('动态验证码')
  })

  it('reads the credential only after empty login fields are found', () => {
    expect(helperSource).toMatch(/var login = providedLogin \?\? ReadSecretBytes\(\);/)
    expect(helperSource).toContain('Array.Clear(login.Bytes')
  })

  it('ships a prebuilt helper next to resources instead of a userData script', () => {
    expect(existsSync(helperExe)).toBe(true)
    expect(helperSource).not.toContain('ExecutionPolicy')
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
      queueMicrotask(() => {
        const body = replies[op] ?? '{"ok":true}\n'
        child.stdout.emit('data', body)
        child.emit('exit', 0)
      })
    }
    return child
  }
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => userData,
    getAppPath: () => userData
  },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler)
    }
  },
  globalShortcut: {
    register: () => true,
    unregister: () => undefined
  },
  Notification: class {
    static isSupported() {
      return false
    }
    show() {}
  }
}))

describe('haxun autofill controller', () => {
  beforeEach(() => {
    spawned.length = 0
    handlers.clear()
    replies = {
      query: '{"saved":false,"account":""}\n',
      save: '{"ok":true}\n',
      forget: '{"ok":true}\n',
      tick: '{"phase":"no-client"}\n'
    }
    userData = mkdtempSync(join(tmpdir(), 'mypocket-haxun-'))
    writeFileSync(join(userData, 'dummy'), '')
    vi.resetModules()
  })

  it('does not scan on startup even when enabled', async () => {
    writeFileSync(
      join(userData, 'haxun-autofill.json'),
      JSON.stringify({ enabled: true, totpAccountId: '', hotkey: 'CommandOrControl+Shift+I' })
    )
    replies.query = '{"saved":true,"account":"user@example.com"}\n'
    const { HaxunAutofillController } = await import('../src/main/haxun/controller')
    const helper = join(userData, 'haxun-fill.exe')
    writeFileSync(helper, 'fake')
    const controller = new HaxunAutofillController({
      helperPath: helper,
      intervalMs: 50,
      registerHotkeys: false,
      notify: () => undefined
    })
    controller.init()
    controller.startIfEnabled()
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(spawned.some((child) => child.args.includes('tick'))).toBe(false)
    expect(controller.isScanning()).toBe(false)
    controller.stop()
  })

  it('saves over stdin without starting a scan window', async () => {
    const { HaxunAutofillController } = await import('../src/main/haxun/controller')
    const helper = join(userData, 'haxun-fill.exe')
    writeFileSync(helper, 'fake')
    const controller = new HaxunAutofillController({
      helperPath: helper,
      intervalMs: 10_000,
      registerHotkeys: false,
      notify: () => undefined
    })
    controller.init()
    const save = handlers.get('haxun:save')
    const state = await save?.(null, {
      account: 'user@example.com',
      password: 'secret',
      confirm: 'secret'
    })
    expect(state).toMatchObject({
      enabled: true,
      saved: true,
      account: 'user@example.com',
      scanning: false,
      hotkeyLabel: 'Ctrl+Shift+I'
    })
    expect(spawned.some((child) => child.args.includes('tick'))).toBe(false)
    expect(JSON.parse(readFileSync(join(userData, 'haxun-autofill.json'), 'utf8'))).toMatchObject({
      enabled: true,
      hotkey: 'CommandOrControl+Shift+I'
    })
    controller.stop()
  })

  it('starts a timed scan that passes totp and then stops', async () => {
    writeFileSync(join(userData, 'haxun-autofill-worker.ps1'), 'legacy')
    writeFileSync(
      join(userData, 'haxun-autofill.json'),
      JSON.stringify({ enabled: true, totpAccountId: 'a1', hotkey: 'CommandOrControl+Shift+I' })
    )
    replies.query = '{"saved":true,"account":"user@example.com"}\n'
    replies.tick = '{"phase":"code-filled"}\n'
    const { HaxunAutofillController } = await import('../src/main/haxun/controller')
    const helper = join(userData, 'haxun-fill.exe')
    writeFileSync(helper, 'fake')
    const notes: string[] = []
    const controller = new HaxunAutofillController({
      helperPath: helper,
      intervalMs: 40,
      scanWindowMs: 180,
      registerHotkeys: false,
      notify: (_title, body) => notes.push(body),
      totpProvider: () => ({ code: '654321', accountId: 'a1', name: 'demo' })
    })
    controller.init()
    expect(existsSync(join(userData, 'haxun-autofill-worker.ps1'))).toBe(false)
    await handlers.get('haxun:refresh')?.(null)
    const armed = controller.triggerScan()
    expect(armed.scanning).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 90))
    const tickChild = spawned.find((child) => child.args.includes('tick'))
    expect(tickChild?.stdinText).toContain('654321')
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(controller.isScanning()).toBe(false)
    expect(notes.some((item) => item.includes('开始填写安全助手'))).toBe(true)
    expect(notes.some((item) => item.includes('安全助手限时填写已结束'))).toBe(true)
    const ticksAfterStop = spawned.filter((child) => child.args.includes('tick')).length
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(spawned.filter((child) => child.args.includes('tick')).length).toBe(ticksAfterStop)
    controller.stop()
  })

  it('keeps the login in the vault and reloads it after the session credential is gone', async () => {
    const vault = memoryVault()
    const { HaxunAutofillController } = await import('../src/main/haxun/controller')
    const helper = join(userData, 'haxun-fill.exe')
    writeFileSync(helper, 'fake')
    const first = new HaxunAutofillController({
      helperPath: helper,
      registerHotkeys: false,
      notify: () => undefined,
      vault
    })
    first.init()
    const save = handlers.get('haxun:save')
    await save?.(null, {
      account: 'user@example.com',
      password: 'session-secret',
      confirm: 'session-secret'
    })
    const prefText = readFileSync(join(userData, 'haxun-autofill.json'), 'utf8')
    expect(prefText).not.toContain('session-secret')
    expect(prefText).toContain('vault-haxun-1')
    expect(vault.password).toBe('session-secret')
    first.stop()

    handlers.clear()
    spawned.length = 0
    replies.query = '{"saved":false,"account":""}\n'
    const reopened = new HaxunAutofillController({
      helperPath: helper,
      registerHotkeys: false,
      notify: () => undefined,
      vault
    })
    reopened.init()
    const state = await handlers.get('haxun:refresh')?.(null)
    expect(state).toMatchObject({
      saved: true,
      account: 'user@example.com',
      vaultLocked: false
    })
    expect(spawned.some((child) => child.args.includes('save'))).toBe(false)
    expect(spawned.some((child) => child.args.includes('query'))).toBe(false)
    reopened.triggerScan()
    await new Promise((resolve) => setTimeout(resolve, 40))
    const tickChild = spawned.find((child) => child.args.includes('tick'))
    const encoded = tickChild?.stdinText.split('\n')[1] ?? ''
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe('session-secret')
    reopened.stop()
  })
})

function memoryVault(): HaxunVaultPort & { password: string } {
  let record: { id: string; account: string; password: string } | null = null
  return {
    get password() {
      return record?.password ?? ''
    },
    read(entryId) {
      if (!record) {
        return { ok: false, locked: false }
      }
      if (entryId && record.id !== entryId) {
        return { ok: false, locked: false }
      }
      return { ok: true, record }
    },
    save(entryId, account, password) {
      const secret = password ?? record?.password ?? ''
      if (!secret) {
        throw new Error('请输入账号密码')
      }
      const nextId = record?.id || entryId || 'vault-haxun-1'
      record = { id: nextId, account, password: secret }
      return { id: record.id, account: record.account }
    },
    forget() {
      record = null
    }
  }
}

describe('haxun vault entry', () => {
  it('finds the haxun login by id or note and leaves other logins alone', () => {
    const entries = [
      { id: 'other', note: '', account: 'a@example.com', password: 'nope', siteName: '别的网站' },
      {
        id: 'hx',
        note: HAXUN_VAULT_NOTE,
        account: 'user@example.com',
        password: 'kept',
        siteName: HAXUN_VAULT_SITE_NAME
      }
    ]
    expect(findHaxunVaultEntry(entries, '')?.id).toBe('hx')
    expect(findHaxunVaultEntry(entries, 'hx')?.account).toBe('user@example.com')
    expect(findHaxunVaultEntry(entries, 'missing')?.id).toBe('hx')
    expect(findHaxunVaultEntry(entries.slice(0, 1), '')).toBeUndefined()
  })
})
