import { describe, expect, it } from 'vitest'
import {
  checkAccount,
  checkPassword,
  planFill,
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
  it('stores the enabled switch and optional totp account id', () => {
    const raw = serializeAutofillPref({ enabled: true, totpAccountId: 'acc-1' })
    const parsed = JSON.parse(raw) as Record<string, unknown>
    expect(parsed).toEqual({ enabled: true, totpAccountId: 'acc-1' })
    expect(readAutofillPref(raw)).toEqual({ enabled: true, totpAccountId: 'acc-1' })
    expect(readAutofillPref('{"enabled":true}')).toEqual({ enabled: true, totpAccountId: '' })
    expect(readAutofillPref('')).toEqual({ enabled: false, totpAccountId: '' })
    expect(readAutofillPref('{')).toEqual({ enabled: false, totpAccountId: '' })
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
    expect(planFill({ ...emptyForm, email: 'filled' }, true)).toEqual({
      action: 'fill',
      email: false,
      password: true,
      phase: 'filled'
    })
    expect(planFill({ ...emptyForm, password: 'filled', email: 'filled' }, true)).toEqual({
      action: 'wait',
      phase: 'present'
    })
    expect(
      planFill(
        { window: true, email: 'missing', password: 'missing', code: 'empty', codeVisible: true },
        true,
        true
      )
    ).toEqual({ action: 'fill-code', phase: 'code-filled' })
    expect(
      planFill(
        { window: true, email: 'missing', password: 'missing', code: 'empty', codeVisible: true },
        true,
        false
      )
    ).toEqual({ action: 'wait', phase: 'mfa' })
    expect(
      planFill(
        { window: true, email: 'missing', password: 'missing', code: 'filled', codeVisible: true },
        true,
        true
      )
    ).toEqual({ action: 'wait', phase: 'mfa' })
    expect(
      planFill({ window: false, email: 'missing', password: 'missing', code: 'missing', codeVisible: false }, true)
    ).toEqual({
      action: 'wait',
      phase: 'no-client'
    })
    expect(planFill(emptyForm, false)).toEqual({ action: 'wait', phase: 'no-login' })
  })
})
