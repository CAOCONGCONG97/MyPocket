import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type CloudConfig = {
  serverUrl: string
  accessToken: string
  backupPassword: string
}

type CloudFile = {
  version: 1
  dpapi: boolean
  payload: string
}

/**
 * 云端地址、访问令牌和备份密码只留在本机。
 * 有 DPAPI 时用 safeStorage 包一层。不会写进上传的备份包。
 */
export class CloudConfigStore {
  private config: CloudConfig = { serverUrl: '', accessToken: '', backupPassword: '' }
  private loadError: string | null = null
  private readonly filePath: string

  constructor() {
    const dir = join(app.getPath('userData'), 'cloud')
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    this.filePath = join(dir, 'config.enc.json')
    this.load()
  }

  getLoadError(): string | null {
    return this.loadError
  }

  view(): { serverUrl: string; hasToken: boolean; hasBackupPassword: boolean } {
    return {
      serverUrl: this.config.serverUrl,
      hasToken: this.config.accessToken.length > 0,
      hasBackupPassword: this.config.backupPassword.length > 0
    }
  }

  requireForTransfer(): CloudConfig {
    if (!this.config.serverUrl || !this.config.accessToken || !this.config.backupPassword) {
      throw new Error('请先保存 HTTPS 服务器地址、访问令牌和备份密码')
    }
    return { ...this.config }
  }

  save(input: { serverUrl: string; accessToken: string; backupPassword: string }): {
    serverUrl: string
    hasToken: boolean
    hasBackupPassword: boolean
  } {
    const serverUrl = input.serverUrl.trim()
    if (!serverUrl) {
      throw new Error('请填写服务器地址')
    }
    const next: CloudConfig = {
      serverUrl,
      accessToken: input.accessToken.trim() || this.config.accessToken,
      backupPassword: input.backupPassword || this.config.backupPassword
    }
    if (!next.accessToken || !next.backupPassword) {
      throw new Error('请填写访问令牌和备份密码')
    }
    this.config = next
    this.persist()
    return this.view()
  }

  private load(): void {
    this.loadError = null
    if (!existsSync(this.filePath)) {
      return
    }
    try {
      const stored = JSON.parse(readFileSync(this.filePath, 'utf8')) as CloudFile
      if (stored.version !== 1) {
        return
      }
      const json = stored.dpapi
        ? safeStorage.decryptString(Buffer.from(stored.payload, 'base64'))
        : stored.payload
      const parsed = JSON.parse(json) as Partial<CloudConfig>
      this.config = {
        serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
        accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : '',
        backupPassword: typeof parsed.backupPassword === 'string' ? parsed.backupPassword : ''
      }
    } catch {
      this.loadError = '云备份连接暂时解不开，原文件已保留。'
      console.warn('[cloud] config load failed')
    }
  }

  private persist(): void {
    if (this.loadError) {
      throw new Error(this.loadError)
    }
    const json = JSON.stringify(this.config)
    let stored: CloudFile
    if (safeStorage.isEncryptionAvailable()) {
      stored = {
        version: 1,
        dpapi: true,
        payload: safeStorage.encryptString(json).toString('base64')
      }
    } else {
      throw new Error('本机加密不可用，无法保存访问令牌和备份密码')
    }
    writeFileSync(this.filePath, JSON.stringify(stored), 'utf8')
  }
}
