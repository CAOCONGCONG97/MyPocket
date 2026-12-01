import { describe, expect, it } from 'vitest'
import { resolveCopyAccount, withSingleDefault } from '../src/shared/authenticator-default'
import { codeForClipboard, generateTotp } from '../src/shared/totp'

const secret = 'JBSWY3DPEHPK3PXP'

describe('tray verification code', () => {
  it('keeps the current code when more than 5 seconds remain', () => {
    const nowMs = 1_700_000_000_000
    const current = generateTotp(secret, { nowMs })
    const aligned = nowMs - (5 - Math.min(current.remainingSec, 5)) * 1000
    const stable = generateTotp(secret, { nowMs: aligned })
    expect(stable.remainingSec).toBeGreaterThanOrEqual(5)
    const picked = codeForClipboard(secret, { nowMs: aligned })
    expect(picked.rolledForward).toBe(false)
    expect(picked.code).toBe(stable.code)
    expect(picked.remainingSec).toBe(stable.remainingSec)
  })

  it('copies the next period when fewer than 5 seconds remain', () => {
    const nowMs = 1_700_000_010_000
    const current = generateTotp(secret, { nowMs })
    const aligned = nowMs + (current.remainingSec - 3) * 1000
    const soon = generateTotp(secret, { nowMs: aligned })
    expect(soon.remainingSec).toBeLessThan(5)
    const picked = codeForClipboard(secret, { nowMs: aligned })
    const upcoming = generateTotp(secret, { nowMs: aligned + soon.remainingSec * 1000 })
    expect(picked.rolledForward).toBe(true)
    expect(picked.code).toBe(upcoming.code)
    expect(picked.code).not.toBe(soon.code)
    expect(picked.remainingSec).toBe(soon.remainingSec + upcoming.remainingSec)
  })

  it('uses the only account, otherwise the default, otherwise asks', () => {
    const accounts = [
      { id: 'a', isDefault: false },
      { id: 'b', isDefault: false }
    ]
    expect(resolveCopyAccount([{ id: 'only' }])?.id).toBe('only')
    expect(resolveCopyAccount(accounts)).toBeNull()
    expect(resolveCopyAccount(withSingleDefault(accounts, 'b'))?.id).toBe('b')
    expect(withSingleDefault(accounts, 'a').filter((item) => item.isDefault)).toHaveLength(1)
  })
})
