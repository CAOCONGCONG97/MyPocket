/**
 * Windows 前台窗口辅助。
 * Win10/11 会拒绝后台进程（托盘常驻）的 SetForegroundWindow，只让任务栏闪烁；
 * Electron 的 focus() 在这种情况下仍然报告 isFocused() 为 true。
 * 这里按系统允许的方式把输入线程临时挂到当前前台线程上再切前台，失败时再用一次 Alt 键放行。
 */

export interface Win32Foreground {
  getForegroundWindow(): number
  getWindowThreadId(hwnd: number): number
  getCurrentThreadId(): number
  attachThreadInput(from: number, to: number, attach: boolean): boolean
  setForegroundWindow(hwnd: number): boolean
  bringWindowToTop(hwnd: number): boolean
  tapAltKey(): void
}

export interface ForegroundHelper {
  isForeground(hwnds: number[]): boolean | null
  force(hwnd: number): boolean
}

export function createForegroundHelper(api: Win32Foreground | null): ForegroundHelper {
  return {
    isForeground(hwnds) {
      if (!api) {
        return null
      }
      return hwnds.includes(api.getForegroundWindow())
    },
    force(hwnd) {
      if (!api || !hwnd) {
        return false
      }
      if (api.getForegroundWindow() === hwnd) {
        return true
      }
      const attempt = (): boolean => {
        const foreground = api.getForegroundWindow()
        const target = foreground ? api.getWindowThreadId(foreground) : 0
        const self = api.getCurrentThreadId()
        const attached = target !== 0 && target !== self && api.attachThreadInput(self, target, true)
        try {
          api.bringWindowToTop(hwnd)
          api.setForegroundWindow(hwnd)
        } finally {
          if (attached) {
            api.attachThreadInput(self, target, false)
          }
        }
        return api.getForegroundWindow() === hwnd
      }
      if (attempt()) {
        return true
      }
      api.tapAltKey()
      return attempt()
    }
  }
}

export function hwndOf(handle: Buffer): number {
  return handle.length >= 8 ? Number(handle.readBigUInt64LE(0)) : handle.readUInt32LE(0)
}

let cached: Win32Foreground | null | undefined

/** 只在 Windows 上加载 user32；加载失败时返回 null，遮罩退回 Electron 自带的 focus() */
export function loadWin32Foreground(): Win32Foreground | null {
  if (cached !== undefined) {
    return cached
  }
  cached = null
  if (process.platform !== 'win32') {
    return cached
  }
  try {
    const koffi = require('koffi')
    const user32 = koffi.load('user32.dll')
    const kernel32 = koffi.load('kernel32.dll')
    const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()')
    const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, void *pid)')
    const AttachThreadInput = user32.func('bool __stdcall AttachThreadInput(uint32_t from, uint32_t to, bool attach)')
    const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)')
    const BringWindowToTop = user32.func('bool __stdcall BringWindowToTop(intptr_t hwnd)')
    const keybd_event = user32.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)')
    const GetCurrentThreadId = kernel32.func('uint32_t __stdcall GetCurrentThreadId()')
    const VK_MENU = 0x12
    const KEYEVENTF_KEYUP = 0x0002
    cached = {
      getForegroundWindow: () => Number(GetForegroundWindow()),
      getWindowThreadId: (hwnd) => GetWindowThreadProcessId(hwnd, null),
      getCurrentThreadId: () => GetCurrentThreadId(),
      attachThreadInput: (from, to, attach) => AttachThreadInput(from, to, attach),
      setForegroundWindow: (hwnd) => SetForegroundWindow(hwnd),
      bringWindowToTop: (hwnd) => BringWindowToTop(hwnd),
      tapAltKey: () => {
        keybd_event(VK_MENU, 0, 0, 0)
        keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
      }
    }
  } catch (error) {
    console.warn('[overlay] foreground helper unavailable:', error instanceof Error ? error.message : error)
  }
  return cached
}
