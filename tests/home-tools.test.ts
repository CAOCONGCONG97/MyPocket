import { describe, expect, it } from 'vitest'
import {
  HOME_TOOL_DEFS,
  normalizeHomeToolsState,
  visibleHomeTools
} from '../src/shared/home-tools'

describe('home tools prefs', () => {
  it('covers every home entry card', () => {
    expect(HOME_TOOL_DEFS.map((item) => item.elementId)).toEqual([
      'openAuthenticator',
      'openHaxun',
      'openVault',
      'openNotes',
      'openClipboard',
      'openDevbox',
      'openBackup',
      'openRestSettings'
    ])
  })

  it('pins first and hides from visible list', () => {
    const state = normalizeHomeToolsState({
      tools: [
        { id: 'notes', pinned: true, hidden: false },
        { id: 'vault', pinned: false, hidden: true },
        { id: 'authenticator', pinned: false, hidden: false }
      ]
    })
    expect(state.tools[0]?.id).toBe('notes')
    expect(visibleHomeTools(state).map((item) => item.id)).not.toContain('vault')
    expect(visibleHomeTools(state).map((item) => item.id)).toContain('authenticator')
  })
})
