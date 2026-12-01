import { Menu, Tray, app, nativeImage } from 'electron'
import { APP_DISPLAY_NAME } from '../shared/app-name'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { formatDurationZh, type EngineSnapshot, type TriggerMode } from '../core/types'

export type TrayActions = {
  openSettings: () => void
  openAuthenticator: () => void
  openVault: () => void
  openNotes: () => void
  openClipboard: () => void
  openDevbox: () => void
  startRestNow: () => void
  extendWork: (minutes: number) => void
  listTotpAccounts: () => Array<{ id: string; name: string; isDefault: boolean }>
  copyTotp: (accountId?: string) => { ok: true; name: string; remainingSec: number } | { ok: false; message: string }
  showAbout: () => void
  quit: () => void
}

export type TrayStatus = {
  snapshot: EngineSnapshot
  triggerMode: TriggerMode
}

function loadTrayPng(fileName: string): Electron.NativeImage | null {
  const candidates = [
    join(process.resourcesPath, fileName),
    join(app.getAppPath(), 'resources', fileName),
    join(__dirname, '../../resources', fileName),
    join(__dirname, '../../../resources', fileName)
  ]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue
    }
    const image = nativeImage.createFromPath(candidate)
    if (!image.isEmpty()) {
      return image
    }
  }
  return null
}

function createTrayIcon(): Electron.NativeImage {
  const source32 = loadTrayPng('tray.png')
  const source16 = loadTrayPng('tray-16.png')
  if (!source32 && !source16) {
    return nativeImage.createEmpty()
  }
  const sized = nativeImage.createEmpty()
  const image16 = source16 ?? source32?.resize({ width: 16, height: 16 })
  const image32 = source32 ?? source16?.resize({ width: 32, height: 32 })
  if (image16 && !image16.isEmpty()) {
    sized.addRepresentation({ scaleFactor: 1, width: 16, height: 16, buffer: image16.toPNG() })
  }
  if (image32 && !image32.isEmpty()) {
    sized.addRepresentation({
      scaleFactor: 1.5,
      width: 24,
      height: 24,
      buffer: image32.resize({ width: 24, height: 24 }).toPNG()
    })
    sized.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: image32.resize({ width: 32, height: 32 }).toPNG() })
  }
  return sized.isEmpty() ? (source32 ?? source16 ?? nativeImage.createEmpty()) : sized
}

function statusLabel(status: TrayStatus): string {
  const { snapshot, triggerMode } = status
  const modeText = triggerMode === 'cumulative' ? '累计时长' : '固定间隔'
  if (snapshot.phase === 'resting') {
    return `休息中 · 剩余 ${formatDurationZh(snapshot.restRemainingMs)}`
  }
  if (snapshot.phase === 'awaitContinue') {
    return '休息结束 · 等待继续工作'
  }
  if (snapshot.sessionPaused) {
    return `${modeText} · 已暂停（锁屏/睡眠）`
  }
  return `${modeText} · 距休息 ${formatDurationZh(snapshot.workRemainingMs)}`
}

export class AppTrayController {
  private readonly tray: Tray
  private lastStatus: TrayStatus | null = null

  constructor(private readonly actions: TrayActions) {
    this.tray = new Tray(createTrayIcon())
    this.tray.setToolTip(APP_DISPLAY_NAME)
    this.rebuildMenu()
    this.tray.on('double-click', () => this.actions.openSettings())
  }

  updateStatus(status: TrayStatus): void {
    this.lastStatus = status
    this.tray.setToolTip(`${APP_DISPLAY_NAME}\n${statusLabel(status)}`)
    // 菜单里的状态行需要重建才刷新
    this.rebuildMenu()
  }

  destroy(): void {
    this.tray.destroy()
  }

  private notify(body: string): void {
    this.tray.displayBalloon({
      title: APP_DISPLAY_NAME,
      content: body,
      iconType: 'info'
    })
  }

  private copyAndNotify(accountId?: string): void {
    const result = this.actions.copyTotp(accountId)
    if (!result.ok) {
      this.notify(result.message)
      return
    }
    this.notify(`已复制 ${result.name} 的验证码，剩余 ${result.remainingSec} 秒`)
  }

  private totpMenuItem(): Electron.MenuItemConstructorOptions {
    const accounts = this.actions.listTotpAccounts()
    if (accounts.length === 0) {
      return { label: '复制验证码', enabled: false }
    }
    const marked = accounts.find((account) => account.isDefault)
    if (marked || accounts.length === 1) {
      const target = marked ?? accounts[0]
      return {
        label: '复制验证码',
        click: () => this.copyAndNotify(target?.id)
      }
    }
    return {
      label: '复制验证码',
      submenu: accounts.map((account) => ({
        label: account.name,
        click: () => this.copyAndNotify(account.id)
      }))
    }
  }

  private rebuildMenu(): void {
    const statusText = this.lastStatus ? statusLabel(this.lastStatus) : '状态加载中…'
    const canExtend = this.lastStatus?.snapshot.phase === 'working'

    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: statusText,
          enabled: false
        },
        { type: 'separator' },
        this.totpMenuItem(),
        { type: 'separator' },
        {
          label: `${APP_DISPLAY_NAME}…`,
          click: () => this.actions.openSettings()
        },
        {
          label: '认证器…',
          click: () => this.actions.openAuthenticator()
        },
        {
          label: '密码工具箱…',
          click: () => this.actions.openVault()
        },
        {
          label: '备忘录…',
          click: () => this.actions.openNotes()
        },
        {
          label: '剪贴板…',
          click: () => this.actions.openClipboard()
        },
        {
          label: '开发工具箱…',
          click: () => this.actions.openDevbox()
        },
        {
          label: '立即休息',
          click: () => this.actions.startRestNow()
        },
        {
          label: '本段再延长',
          enabled: canExtend,
          submenu: [
            {
              label: '延长 15 分钟',
              click: () => this.actions.extendWork(15)
            },
            {
              label: '延长 30 分钟',
              click: () => this.actions.extendWork(30)
            }
          ]
        },
        { type: 'separator' },
        {
          label: '关于',
          click: () => this.actions.showAbout()
        },
        {
          label: '退出',
          click: () => this.actions.quit()
        }
      ])
    )
  }
}

export function aboutMessage(): string {
  return `${APP_DISPLAY_NAME}\n版本 ${app.getVersion()}\n纯本地离线 · Win11\n含休息提醒、认证器、密码工具箱与备忘录`
}
