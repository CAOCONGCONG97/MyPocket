import { describe, expect, it, vi } from 'vitest'
import { notifyIfWindowOpen } from '../src/shared/window-refresh'

describe('notifyIfWindowOpen', () => {
  it('sends one refresh notice when the window is open', () => {
    const send = vi.fn()
    expect(notifyIfWindowOpen(true, send)).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('does not send when the window is closed', () => {
    const send = vi.fn()
    expect(notifyIfWindowOpen(false, send)).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })
})
