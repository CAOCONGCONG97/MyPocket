import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Rect = { x: number; y: number; width: number; height: number }

const displays = [
  { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  { id: 2, bounds: { x: -1707, y: 0, width: 1707, height: 960 } }
]
let cursor = { x: 100, y: 100 }
const created: FakeWindow[] = []
let nextHwnd = 100

class FakeWebContents extends EventEmitter {
  sent: unknown[] = []
  focused = 0
  send(_channel: string, payload: unknown): void {
    this.sent.push(payload)
  }
  focus(): void {
    this.focused += 1
  }
  reload(): void {}
}

class FakeWindow extends EventEmitter {
  webContents = new FakeWebContents()
  options: Record<string, unknown>
  bounds: Rect
  visible = false
  fullScreen = false
  focused = false
  destroyed = false
  level: string | null = null
  shownActive = 0
  shownInactive = 0
  hwnd = nextHwnd++

  constructor(options: Record<string, unknown>) {
    super()
    this.options = options
    // Windows 构造时会裁到工作区
    this.bounds = { x: options.x as number, y: options.y as number, width: options.width as number, height: (options.height as number) - 48 }
    created.push(this)
  }
  loadURL(): Promise<void> {
    return Promise.resolve()
  }
  setMenuBarVisibility(): void {}
  setVisibleOnAllWorkspaces(): void {}
  setAlwaysOnTop(_flag: boolean, level: string): void {
    this.level = level
  }
  getBounds(): Rect {
    return this.bounds
  }
  setBounds(bounds: Rect): void {
    this.bounds = { ...bounds }
  }
  isFullScreen(): boolean {
    return this.fullScreen
  }
  setFullScreen(flag: boolean): void {
    this.fullScreen = flag
  }
  show(): void {
    this.visible = true
    this.shownActive += 1
  }
  showInactive(): void {
    this.visible = true
    this.shownInactive += 1
  }
  hide(): void {
    this.visible = false
  }
  isVisible(): boolean {
    return this.visible
  }
  moveTop(): void {}
  focus(): void {
    this.focused = true
  }
  isFocused(): boolean {
    return this.focused
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  destroy(): void {
    this.destroyed = true
  }
  getNativeWindowHandle(): Buffer {
    const buffer = Buffer.alloc(8)
    buffer.writeBigUInt64LE(BigInt(this.hwnd))
    return buffer
  }
  tryClose(): boolean {
    let prevented = false
    this.emit('close', { preventDefault: () => (prevented = true) })
    return !prevented
  }
}

vi.mock('electron', () => ({
  BrowserWindow: FakeWindow,
  screen: Object.assign(new EventEmitter(), {
    getAllDisplays: () => displays,
    getPrimaryDisplay: () => displays[0],
    getCursorScreenPoint: () => cursor
  })
}))

const { OverlayManager } = await import('../src/main/overlay-manager')

const snapshot = { phase: 'resting', restRemainingMs: 300_000 } as never

function makeForeground() {
  let current = 0
  return {
    forced: [] as number[],
    setForeground(hwnd: number) {
      current = hwnd
    },
    helper: {
      isForeground: (hwnds: number[]) => hwnds.includes(current),
      force(hwnd: number) {
        this.owner.forced.push(hwnd)
        current = hwnd
        return true
      },
      owner: null as unknown as { forced: number[] }
    }
  }
}

describe('OverlayManager', () => {
  let fg: ReturnType<typeof makeForeground>
  let manager: InstanceType<typeof OverlayManager>

  beforeEach(() => {
    vi.useFakeTimers()
    created.length = 0
    cursor = { x: 100, y: 100 }
    fg = makeForeground()
    fg.helper.owner = fg
    manager = new OverlayManager('preload.js', fg.helper)
  })

  afterEach(() => {
    manager.destroy()
    vi.useRealTimers()
  })

  const load = (win: FakeWindow) => win.webContents.emit('did-finish-load')

  it('waits for the page before showing, then sends the latest state', () => {
    manager.show(snapshot)
    expect(created).toHaveLength(2)
    expect(created.every((win) => !win.visible)).toBe(true)
    expect(created.every((win) => win.webContents.sent.length === 0)).toBe(true)

    created.forEach(load)
    expect(created.every((win) => win.visible)).toBe(true)
    expect(created.every((win) => win.webContents.sent.length === 1)).toBe(true)
  })

  it('covers every display completely, including the taskbar area', () => {
    manager.show(snapshot)
    created.forEach(load)
    created.forEach((win, index) => {
      expect(win.bounds).toEqual(displays[index].bounds)
      expect(win.fullScreen).toBe(true)
      expect(win.level).toBe('screen-saver')
    })
  })

  it('focuses only the overlay under the cursor and forces it to the foreground', () => {
    cursor = { x: -500, y: 200 }
    manager.show(snapshot)
    created.forEach(load)
    const [onPrimary, onLeft] = created
    expect(onLeft.shownActive).toBe(1)
    expect(onPrimary.shownActive).toBe(0)
    expect(onPrimary.shownInactive).toBe(1)
    expect(fg.forced).toEqual([onLeft.hwnd])
    expect(onLeft.webContents.focused).toBe(1)
  })

  it('takes the foreground back when another app steals it', () => {
    manager.show(snapshot)
    created.forEach(load)
    fg.forced.length = 0
    fg.setForeground(999)
    vi.advanceTimersByTime(1000)
    expect(fg.forced).toEqual([created[0].hwnd])
  })

  it('leaves focus alone while the shutdown toast sits above the overlay', () => {
    manager.show(snapshot)
    created.forEach(load)
    manager.setBelowShutdownToast(true)
    expect(created.every((win) => win.level === 'pop-up-menu')).toBe(true)
    fg.forced.length = 0
    fg.setForeground(999)
    vi.advanceTimersByTime(3000)
    expect(fg.forced).toEqual([])
  })

  it('re-shows and re-fits overlays that were hidden or shrunk during rest', () => {
    manager.show(snapshot)
    created.forEach(load)
    const [win] = created
    win.visible = false
    created[1].bounds = { ...displays[1].bounds, height: 900 }
    created[1].fullScreen = false
    vi.advanceTimersByTime(1000)
    expect(win.visible).toBe(true)
    expect(created[1].bounds).toEqual(displays[1].bounds)
    expect(created[1].fullScreen).toBe(true)
  })

  it('cannot be closed with Alt+F4 during rest, and stops guarding after hide', () => {
    manager.show(snapshot)
    created.forEach(load)
    expect(created[0].tryClose()).toBe(false)
    manager.hide()
    expect(created.every((win) => !win.visible)).toBe(true)
    expect(created[0].tryClose()).toBe(true)
    fg.forced.length = 0
    vi.advanceTimersByTime(5000)
    expect(fg.forced).toEqual([])
    expect(created.every((win) => !win.visible)).toBe(true)
  })

  it('reuses loaded windows on the next rest and shows them immediately', () => {
    manager.show(snapshot)
    created.forEach(load)
    manager.hide()
    manager.show(snapshot)
    expect(created).toHaveLength(2)
    expect(created.every((win) => win.visible)).toBe(true)
  })
})
