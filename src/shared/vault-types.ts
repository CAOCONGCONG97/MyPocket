/** 密码工具箱一条记录。密码只在解锁后的内存里出现，磁盘上没有明文。 */
export type VaultEntry = {
  id: string
  siteName: string
  url: string
  account: string
  password: string
  note: string
  createdAt: number
  updatedAt: number
}

export type VaultEntryInput = {
  id?: string
  siteName: string
  url?: string
  account?: string
  password?: string
  note?: string
}

export type VaultCopyField = 'siteName' | 'url' | 'account' | 'password'

/** 紧急密码解不开时抛出。不要把底层解密错误原文带出去。 */
export class VaultDecryptError extends Error {
  constructor() {
    super('无法用该密码解密')
    this.name = 'VaultDecryptError'
  }
}

/** 备份或本地文件格式不对。 */
export class VaultFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VaultFormatError'
  }
}

export type VaultStatus = {
  unlocked: boolean
  hasVault: boolean
  hasEmergencyPassword: boolean
  encryptionAvailable: boolean
  warningSeen: boolean
  idleLockMinutes: number
  entryCount: number
  /** 锁定时永远是空数组，避免把密码送到界面 */
  entries: VaultEntry[]
  storagePath: string
  loadError: string | null
}
