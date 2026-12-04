import { describe, expect, it } from 'vitest'
import {
  HAXUN_DEFAULT_HOTKEY,
  acceleratorFromKeyboardEvent,
  checkAccount,
  checkPassword,
  formatHotkeyLabel,
  normalizeHotkey,
  planFill,
  phaseLabel,
  readAutofillPref,
  serializeAutofillPref,
  type LoginSnapshot
} from '../src/shared/haxun-autofill'

const emptyForm: LoginSnapshot = {
  window: true,
  email: 'empty',
  password: 'empty',
  code: 'missing',
  codeVisible: false
}

describe('haxun autofill', () => {
  it('stores enabled switch, totp account and hotkey', () => {
    const raw = serializeAutofillPref({
      enabled: true,
      totpAccountId: 'acc-1',
      hotkey: 'Control+Shift+I',
      vaultEntryId: ''
    })
    expect(JSON.parse(raw)).toEqual({
      enabled: true,
      totpAccountId: 'acc-1',
      hotkey: 'CommandOrControl+Shift+I',
      vaultEntryId: ''
    })
    expect(readAutofillPref(raw)).toEqual({
      enabled: true,
      totpAccountId: 'acc-1',
      hotkey: 'CommandOrControl+Shift+I',
      vaultEntryId: ''
    })
    expect(readAutofillPref('{"enabled":true}')).toEqual({
      enabled: true,
      totpAccountId: '',
      hotkey: HAXUN_DEFAULT_HOTKEY,
      vaultEntryId: ''
    })
    expect(formatHotkeyLabel(HAXUN_DEFAULT_HOTKEY)).toBe('Ctrl+Shift+I')
    expect(normalizeHotkey('oops')).toBe(HAXUN_DEFAULT_HOTKEY)
  })

  it('recognizes a real key combination from the keyboard', () => {
    expect(
      acceleratorFromKeyboardEvent({
        key: 'p',
        code: 'KeyP',
        ctrlKey: true,
        metaKey: false,
        altKey: true,
        shiftKey: false
      })
    ).toBe('CommandOrControl+Alt+P')
    expect(
      acceleratorFromKeyboardEvent({
        key: 'I',
        code: 'KeyI',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true
      })
    ).toBe('CommandOrControl+Shift+I')
    expect(
      acceleratorFromKeyboardEvent({
        key: 'Control',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false
      })
    ).toBeNull()
    expect(
      acceleratorFromKeyboardEvent({
        key: 'a',
        code: 'KeyA',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false
      })
    ).toBeNull()
  })

  it('accepts a company email and rejects a blank or spaced account', () => {
    expect(checkAccount(' user@example.com ')).toEqual({ ok: true, account: 'user@example.com' })
    expect(checkAccount('not-an-email').ok).toBe(false)
    expect(checkAccount('a b@example.com').ok).toBe(false)
  })

  it('keeps the saved password when the field is left blank', () => {
    expect(checkPassword('', '', true)).toEqual({ ok: true, password: null })
    expect(checkPassword('', '', false).ok).toBe(false)
    expect(checkPassword('secret', 'other', true).ok).toBe(false)
    expect(checkPassword('secret', 'secret', false)).toEqual({ ok: true, password: 'secret' })
  })

  it('fills an empty login form and fills the dynamic code when available', () => {
    expect(planFill(emptyForm, true)).toEqual({
      action: 'fill',
      email: true,
      password: true,
      phase: 'filled'
    })
    expect(
      planFill(
        { window: true, email: 'missing', password: 'missing', code: 'empty', codeVisible: true },
        true,
        true
      )
    ).toEqual({ action: 'fill-code', phase: 'code-filled' })
  })

  it('explains hotkey-armed idle versus timed scanning', () => {
    expect(phaseLabel('armed-idle', true, true, { scanning: false, hotkey: HAXUN_DEFAULT_HOTKEY })).toContain(
      'Ctrl+Shift+I'
    )
    expect(phaseLabel('armed-idle', true, true, { scanning: false })).toContain('平时不扫描')
    expect(phaseLabel('no-client', true, true, { scanning: true })).toContain('限时扫描中')
    expect(phaseLabel('filled', false, true)).toContain('无效')
  })
})
