import { describe, expect, it } from 'vitest'
import {
  coversDisplay,
  overlayLevel,
  overlayWindowOptions,
  pickFocusDisplayId,
  planOverlays
} from '../src/main/overlay-layout'
import { createForegroundHelper, hwndOf, type Win32Foreground } from '../src/main/foreground'

const primary = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }
const left = { id: 2, bounds: { x: -1707, y: 0, width: 1707, height: 960 } }

describe('overlay layout', () => {
  it('plans one overlay per display and drops unplugged ones', () => {
    expect(planOverlays([1, 2], [])).toEqual({ create: [1, 2], keep: [], remove: [] })
    expect(planOverlays([1, 3], [1, 2])).toEqual({ create: [3], keep: [1], remove: [2] })
  })

  it('treats a window clipped to the work area as not covering the display', () => {
    expect(coversDisplay({ x: 0, y: 0, width: 1920, height: 1032 }, primary.bounds)).toBe(false)
    expect(coversDisplay(primary.bounds, primary.bounds)).toBe(true)
    expect(coversDisplay({ x: -1707, y: 0, width: 1709, height: 960 }, left.bounds)).toBe(true)
  })

  it('gives keyboard focus to the display under the cursor, else the primary', () => {
    expect(pickFocusDisplayId([primary, left], { x: -100, y: 300 }, 1)).toBe(2)
    expect(pickFocusDisplayId([primary, left], { x: 5000, y: 5000 }, 1)).toBe(1)
    expect(pickFocusDisplayId([primary, left], null, 1)).toBe(1)
    expect(pickFocusDisplayId([left], null, 1)).toBe(2)
    expect(pickFocusDisplayId([], null, 1)).toBeNull()
  })

  it('creates hidden, frameless, non-resizable windows that can go fullscreen', () => {
    const options = overlayWindowOptions(left.bounds)
    expect(options).toMatchObject({
      ...left.bounds,
      show: false,
      frame: false,
      thickFrame: false,
      resizable: false,
      fullscreenable: true,
      alwaysOnTop: true,
      skipTaskbar: true
    })
  })

  it('stays above everything except the shutdown toast', () => {
    expect(overlayLevel(false)).toBe('screen-saver')
    expect(overlayLevel(true)).toBe('pop-up-menu')
  })
})

function fakeWin32(options: { allowAfterAttach?: boolean; allowAfterAlt?: boolean } = {}) {
  const calls: string[] = []
  let foreground = 500
  let attached = false
  let altTapped = false
  const api: Win32Foreground = {
    getForegroundWindow: () => foreground,
    getWindowThreadId: (hwnd) => (hwnd === 500 ? 77 : 11),
    getCurrentThreadId: () => 11,
    attachThreadInput: (from, to, attach) => {
      calls.push(`${attach ? 'attach' : 'detach'}:${from}->${to}`)
      attached = attach
      return true
    },
    setForegroundWindow: (hwnd) => {
      calls.push(`set:${hwnd}`)
      if ((attached && options.allowAfterAttach) || (altTapped && options.allowAfterAlt)) {
        foreground = hwnd
        return true
      }
      return false
    },
    bringWindowToTop: (hwnd) => {
      calls.push(`top:${hwnd}`)
      return true
    },
    tapAltKey: () => {
      calls.push('alt')
      altTapped = true
    }
  }
  return { api, calls }
}

describe('foreground helper', () => {
  it('attaches to the foreground thread, switches, then detaches', () => {
    const { api, calls } = fakeWin32({ allowAfterAttach: true })
    const helper = createForegroundHelper(api)
    expect(helper.isForeground([42])).toBe(false)
    expect(helper.force(42)).toBe(true)
    expect(calls).toEqual(['attach:11->77', 'top:42', 'set:42', 'detach:11->77'])
    expect(helper.isForeground([41, 42])).toBe(true)
  })

  it('falls back to an Alt tap when Windows still refuses', () => {
    const { api, calls } = fakeWin32({ allowAfterAlt: true })
    expect(createForegroundHelper(api).force(42)).toBe(true)
    expect(calls).toContain('alt')
    expect(calls.filter((call) => call.startsWith('detach'))).toHaveLength(2)
  })

  it('reports failure instead of pretending to have focus', () => {
    const { api } = fakeWin32()
    expect(createForegroundHelper(api).force(42)).toBe(false)
  })

  it('does nothing when already in front or when user32 is unavailable', () => {
    const { api, calls } = fakeWin32()
    expect(createForegroundHelper(api).force(500)).toBe(true)
    expect(calls).toEqual([])
    const none = createForegroundHelper(null)
    expect(none.force(42)).toBe(false)
    expect(none.isForeground([42])).toBeNull()
  })

  it('reads HWNDs from native window handle buffers', () => {
    const wide = Buffer.alloc(8)
    wide.writeBigUInt64LE(0x1234_5678n)
    expect(hwndOf(wide)).toBe(0x1234_5678)
    const narrow = Buffer.alloc(4)
    narrow.writeUInt32LE(99)
    expect(hwndOf(narrow)).toBe(99)
  })
})
