import { describe, expect, it } from 'vitest'
import { defaultHomeWindowHeight, fitWindowHeight } from '../src/shared/window-fit'

describe('window fit', () => {
  it('grows a short window to fit home content within the work area', () => {
    expect(
      fitWindowHeight({
        currentHeight: 680,
        contentHeight: 820,
        chromeHeight: 32,
        workAreaHeight: 1040
      })
    ).toBe(852)
  })

  it('keeps a taller user-sized window and caps against the screen', () => {
    expect(
      fitWindowHeight({
        currentHeight: 980,
        contentHeight: 820,
        chromeHeight: 32,
        workAreaHeight: 1040
      })
    ).toBe(980)

    expect(
      fitWindowHeight({
        currentHeight: 680,
        contentHeight: 980,
        chromeHeight: 32,
        workAreaHeight: 760,
        workMargin: 24
      })
    ).toBe(736)
  })

  it('exposes a taller default than the old 680 home window', () => {
    expect(defaultHomeWindowHeight()).toBeGreaterThan(680)
  })
})
