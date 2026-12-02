import { describe, expect, it } from 'vitest'
import { findHotkeyConflicts, normalizeHomeHotkeysState } from '../src/shared/home-hotkeys'

describe('home hotkeys', () => {
  it('normalizes tool hotkeys and detects conflicts', () => {
    const state = normalizeHomeHotkeysState({
      hotkeys: {
        notes: 'Ctrl+Shift+N',
        vault: 'ctrl+shift+n',
        clipboard: 'CommandOrControl+Alt+C'
      }
    })
    expect(state.hotkeys.notes).toBe('CommandOrControl+Shift+N')
    expect(state.hotkeys.vault).toBe('CommandOrControl+Shift+N')
    const conflicts = findHotkeyConflicts(state.hotkeys, [
      { id: 'haxun-fill', label: '助手填写', accelerator: 'CommandOrControl+Shift+I' }
    ])
    expect(conflicts.some((item) => item.owners.includes('备忘录') && item.owners.includes('密码'))).toBe(true)
  })
})
