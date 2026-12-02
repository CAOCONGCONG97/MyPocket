import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  HOME_TOOL_DEFS,
  normalizeHomeToolsState,
  visibleHomeTools
} from '../src/shared/home-tools'

const manageController = readFileSync(
  join(__dirname, '../src/renderer/settings/controllers/home-tools.ts'),
  'utf8'
)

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
      'openRestSettings',
      'openFood',
      'openKinship',
      'openMortgage',
      'openDecide'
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

  it('renders tools manage controls on a single compact row', () => {
    expect(manageController).toContain("row.className = 'tools-manage-row'")
    expect(manageController).toContain("actions.className = 'tools-manage-actions'")
    expect(manageController).toContain('row.append(label, hotkey, actions)')
    expect(manageController).toContain("pin.textContent = item.pinned ? '取消顶' : '置顶'")
  })
})
