import { shell, type BrowserWindow } from 'electron'
import { isSafeLinkHref } from '../shared/rich-note'

function isAppPage(url: string): boolean {
  const devBase = process.env.ELECTRON_RENDERER_URL
  if (devBase && url.startsWith(devBase)) {
    return true
  }
  return url.startsWith('file:')
}

export function openExternalLink(href: unknown): { ok: boolean; message?: string } {
  if (!isSafeLinkHref(href)) {
    return { ok: false, message: '只能用系统浏览器打开 http、https 或邮件链接' }
  }
  void shell.openExternal(new URL(href.trim()).href)
  return { ok: true }
}

/** 窗口只在应用自己的页面之间跳转；页面里的链接交给系统浏览器，不在应用里打开。 */
export function guardNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalLink(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppPage(url)) {
      event.preventDefault()
    }
  })
}
