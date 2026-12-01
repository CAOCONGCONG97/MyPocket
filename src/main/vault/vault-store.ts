import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { openVault, readVaultCipher, sealVault, type VaultCipher } from '../../shared/vault-crypto'
import {
  clampIdleLockMinutes,
  clearDanglingGroupIds,
  DEFAULT_IDLE_LOCK_MINUTES,
  deserializeVaultPayload,
  isVaultCopyField,
  mergeVaultEntries,
  normalizePort,
  mergeVaultGroups,
  releaseEntriesFromGroup,
  serializeVaultPayload
} from '../../shared/vault-entries'
import {
  VaultDecryptError,
  VaultFormatError,
  type VaultCopyField,
  type VaultEntry,
  type VaultEntryInput,
  type VaultGroup,
  type VaultGroupInput,
  type VaultStatus
} from '../../shared/vault-types'

type VaultDiskFile = {
  version: 1
  /** true：payload 是 safeStorage/DPAPI 包过的密文字符串；false：payload 仍是紧急密码密文 JSON */
  dpapi: boolean
  idleLockMinutes: number
  warningSeen: boolean
  entryCount: number
  payload: string | null
}

/**
 * 本地保险库。
 * 内层：紧急密码 → scrypt → AES-GCM，忘记密码无法恢复条目。
 * 外层：有 DPAPI 时再套 Electron safeStorage，与认证器密钥一样绑定当前 Windows 用户。
 * 开发机没有安全存储时只落内层密文，仍然不明文写密码。
 */
export class VaultStore {
  private entries: VaultEntry[] = []
  private groups: VaultGroup[] = []
  private sealed: VaultCipher | null = null
  private sessionPassword: string | null = null
  private unlocked = false
  private idleLockMinutes = DEFAULT_IDLE_LOCK_MINUTES
  private warningSeen = false
  private entryCount = 0
  private loadError: string | null = null
  private vaultFilePresent = false
  private readonly filePath: string

  constructor(filePath?: string) {
    if (filePath) {
      this.filePath = filePath
      const dir = dirname(filePath)
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true })
      }
    } else {
      const dir = join(app.getPath('userData'), 'vault')
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true })
      }
      this.filePath = join(dir, 'vault.enc.json')
    }
    this.load()
  }

  isUnlocked(): boolean {
    return this.unlocked
  }

  getIdleLockMinutes(): number {
    return this.idleLockMinutes
  }

  status(hasEmergencyPassword: boolean): VaultStatus {
    return {
      unlocked: this.unlocked,
      hasVault: this.hasProtectedPayload() || this.entryCount > 0,
      hasEmergencyPassword,
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
      warningSeen: this.warningSeen,
      idleLockMinutes: this.idleLockMinutes,
      entryCount: this.unlocked ? this.entries.length : this.entryCount,
      entries: this.unlocked ? this.sortedEntries() : [],
      groups: this.unlocked ? this.sortedGroups() : [],
      storagePath: this.filePath,
      loadError: this.loadError
    }
  }

  /**
   * 调用方须先用紧急密码哈希校验通过。
   * 这里再用同一口令解开内层；对不上就保持锁定。
   */
  unlock(password: string): void {
    if (this.loadError) {
      throw new VaultFormatError(this.loadError)
    }
    if (this.sealed) {
      const plainJson = openVault(this.sealed, password)
      const payload = deserializeVaultPayload(plainJson)
      this.entries = payload.entries
      this.groups = payload.groups
      this.entryCount = this.entries.length
    } else {
      this.entries = []
      this.groups = []
    }
    this.sessionPassword = password
    this.unlocked = true
  }

  lock(): void {
    if (this.unlocked) {
      this.entryCount = this.entries.length
    }
    this.entries = []
    this.groups = []
    this.sessionPassword = null
    this.unlocked = false
  }

  saveEntry(input: VaultEntryInput): VaultEntry {
    this.assertWritable()
    const siteName = input.siteName?.trim() ?? ''
    if (!siteName) {
      throw new Error('请填写网站名')
    }
    if (siteName.length > 200) {
      throw new Error('网站名过长')
    }
    const url = (input.url ?? '').trim()
    const account = (input.account ?? '').trim()
    const password = input.password ?? ''
    const note = input.note ?? ''
    let port = ''
    try {
      port = normalizePort(input.port)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : '端口号无效')
    }
    if (url.length > 2000) {
      throw new Error('网址过长')
    }
    if (account.length > 500) {
      throw new Error('账号过长')
    }
    if (password.length > 1000) {
      throw new Error('密码过长')
    }
    if (note.length > 4000) {
      throw new Error('说明过长')
    }
    const groupId = this.resolveGroupId(input.groupId)
    const now = Date.now()
    if (input.id) {
      const index = this.entries.findIndex((entry) => entry.id === input.id)
      if (index < 0) {
        throw new Error('条目不存在')
      }
      const existing = this.entries[index]
      const updated: VaultEntry = {
        ...existing,
        siteName,
        url,
        account,
        password,
        note,
        port,
        groupId,
        updatedAt: now
      }
      this.entries[index] = updated
      this.commit()
      return updated
    }
    const created: VaultEntry = {
      id: randomUUID(),
      siteName,
      url,
      account,
      password,
      note,
      port,
      groupId,
      createdAt: now,
      updatedAt: now
    }
    this.entries.push(created)
    this.commit()
    return created
  }

  remove(id: string): void {
    this.assertWritable()
    const before = this.entries.length
    this.entries = this.entries.filter((entry) => entry.id !== id)
    if (this.entries.length === before) {
      throw new Error('条目不存在')
    }
    this.commit()
  }

  saveGroup(input: VaultGroupInput): VaultGroup {
    this.assertWritable()
    const name = input.name?.trim() ?? ''
    if (!name) {
      throw new Error('请填写分组名称')
    }
    if (name.length > 40) {
      throw new Error('分组名称过长')
    }
    const duplicate = this.groups.find((group) => group.name === name && group.id !== input.id)
    if (duplicate) {
      throw new Error('已有同名分组')
    }
    const now = Date.now()
    if (input.id) {
      const index = this.groups.findIndex((group) => group.id === input.id)
      if (index < 0) {
        throw new Error('分组不存在')
      }
      const updated: VaultGroup = { ...this.groups[index], name, updatedAt: now }
      this.groups[index] = updated
      this.commit()
      return updated
    }
    const created: VaultGroup = {
      id: randomUUID(),
      name,
      createdAt: now,
      updatedAt: now
    }
    this.groups.push(created)
    this.commit()
    return created
  }

  /** 只去掉分组，条目保留并改为未分组。 */
  removeGroup(id: string): number {
    this.assertWritable()
    const before = this.groups.length
    this.groups = this.groups.filter((group) => group.id !== id)
    if (this.groups.length === before) {
      throw new Error('分组不存在')
    }
    const detached = this.entries.filter((entry) => entry.groupId === id).length
    this.entries = releaseEntriesFromGroup(this.entries, id)
    this.commit()
    return detached
  }

  copyText(id: string, field: VaultCopyField): string {
    this.assertWritable()
    if (!isVaultCopyField(field)) {
      throw new Error('无法复制该字段')
    }
    const entry = this.entries.find((item) => item.id === id)
    if (!entry) {
      throw new Error('条目不存在')
    }
    const value = entry[field]
    if (!value) {
      throw new Error('没有可复制的内容')
    }
    return value
  }

  /** 给云端包用的内层密文。不含 DPAPI，恢复后会在本机重新套上。不要求已解锁。 */
  portableCipher(): VaultCipher | null {
    return this.sealed ? { ...this.sealed } : null
  }

  installPortableCipher(cipher: VaultCipher | null): void {
    this.lock()
    this.sealed = cipher
    this.groups = []
    this.entries = []
    this.entryCount = 0
    this.loadError = null
    this.persist()
  }

  exportCipher(): VaultCipher {
    this.assertWritable()
    this.commit()
    if (!this.sealed) {
      throw new Error('没有可导出的保险库')
    }
    return this.sealed
  }

  importCipher(cipher: VaultCipher): {
    added: number
    updated: number
    groupsAdded: number
    groupsUpdated: number
  } {
    this.assertWritable()
    if (!this.sessionPassword) {
      throw new Error('请先解锁')
    }
    let plainJson: string
    try {
      plainJson = openVault(cipher, this.sessionPassword)
    } catch (error) {
      if (error instanceof VaultFormatError) {
        throw error
      }
      throw new VaultDecryptError()
    }
    const incoming = deserializeVaultPayload(plainJson)
    const mergedGroups = mergeVaultGroups(this.groups, incoming.groups)
    const mergedEntries = mergeVaultEntries(this.entries, incoming.entries)
    this.groups = mergedGroups.groups
    this.entries = clearDanglingGroupIds(mergedEntries.entries, this.groups)
    this.commit()
    return {
      added: mergedEntries.added,
      updated: mergedEntries.updated,
      groupsAdded: mergedGroups.added,
      groupsUpdated: mergedGroups.updated
    }
  }

  setIdleLockMinutes(value: unknown): number {
    if (this.loadError) {
      throw new Error(this.loadError)
    }
    this.idleLockMinutes = clampIdleLockMinutes(value)
    this.persist()
    return this.idleLockMinutes
  }

  acknowledgeWarning(): void {
    if (this.loadError) {
      throw new Error(this.loadError)
    }
    this.warningSeen = true
    this.persist()
  }

  /** 忘记紧急密码时的唯一出口：删掉本地密文，休息密码才可以重设。数据不可恢复。 */
  abandon(): void {
    this.entries = []
    this.groups = []
    this.sealed = null
    this.sessionPassword = null
    this.unlocked = false
    this.entryCount = 0
    this.loadError = null
    this.warningSeen = false
    this.idleLockMinutes = DEFAULT_IDLE_LOCK_MINUTES
    if (existsSync(this.filePath)) {
      unlinkSync(this.filePath)
    }
    this.vaultFilePresent = false
  }

  /**
   * 设置里改紧急密码时调用。
   * 已解锁则用新密码重封，保证新哈希和密文是同一口令。
   * 锁定且已有密文则拒绝，否则新密码永远打不开旧保险库。
   */
  rekeyWithNewPassword(newPassword: string): void {
    const password = newPassword.trim()
    if (!password) {
      throw new Error('密码不能为空')
    }
    if (this.loadError || (this.hasProtectedPayload() && !this.unlocked)) {
      throw new Error(
        '密码工具箱已锁定，且本机存有条目。请先打开密码工具箱，用当前紧急密码解锁后再修改。若已忘记密码，条目无法恢复；可在锁定页放弃保险库后再重设紧急密码。'
      )
    }
    if (!this.unlocked) {
      return
    }
    const previousPassword = this.sessionPassword
    const previousSealed = this.sealed
    this.sessionPassword = password
    this.sealed = sealVault(serializeVaultPayload({ entries: this.entries, groups: this.groups }), password)
    try {
      this.persist()
    } catch (error) {
      this.sessionPassword = previousPassword
      this.sealed = previousSealed
      throw error
    }
  }

  captureFile(): string | null {
    if (!existsSync(this.filePath)) {
      return null
    }
    return readFileSync(this.filePath, 'utf8')
  }

  /** 紧急密码保存失败时把磁盘密文退回，并锁定内存，避免新口令只存在一半。 */
  restoreFile(raw: string | null): void {
    if (raw == null) {
      if (existsSync(this.filePath)) {
        unlinkSync(this.filePath)
      }
    } else {
      writeFileSync(this.filePath, raw, 'utf8')
    }
    this.unlocked = false
    this.sessionPassword = null
    this.entries = []
    this.groups = []
    this.sealed = null
    this.loadError = null
    this.load()
  }

  private hasProtectedPayload(): boolean {
    return this.sealed != null || this.loadError != null
  }

  private assertWritable(): void {
    if (this.loadError) {
      throw new Error('保险库文件无法读取，已停止写入以免覆盖')
    }
    if (!this.unlocked || !this.sessionPassword) {
      throw new Error('请先解锁')
    }
  }

  private commit(): void {
    this.assertWritable()
    if (!this.sessionPassword) {
      throw new Error('请先解锁')
    }
    this.sealed = sealVault(serializeVaultPayload({ entries: this.entries, groups: this.groups }), this.sessionPassword)
    this.entryCount = this.entries.length
    this.persist()
  }

  private resolveGroupId(groupId: string | undefined): string {
    const normalized = groupId?.trim() ?? ''
    if (!normalized) {
      return ''
    }
    if (!this.groups.some((group) => group.id === normalized)) {
      throw new Error('分组不存在')
    }
    return normalized
  }

  private sortedGroups(): VaultGroup[] {
    return this.groups
      .map((group) => ({ ...group }))
      .sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
  }

  private sortedEntries(): VaultEntry[] {
    return this.entries
      .map((entry) => ({ ...entry }))
      .sort((left, right) => {
        if (right.updatedAt !== left.updatedAt) {
          return right.updatedAt - left.updatedAt
        }
        return left.siteName.localeCompare(right.siteName, 'zh-CN')
      })
  }

  private load(): void {
    this.sealed = null
    this.entries = []
    this.groups = []
    this.unlocked = false
    this.sessionPassword = null
    this.loadError = null
    this.vaultFilePresent = existsSync(this.filePath)
    if (!this.vaultFilePresent) {
      this.entryCount = 0
      this.idleLockMinutes = DEFAULT_IDLE_LOCK_MINUTES
      this.warningSeen = false
      return
    }
    try {
      const disk = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<VaultDiskFile>
      if (disk.version !== 1) {
        throw new VaultFormatError('保险库文件版本不受支持')
      }
      this.idleLockMinutes = clampIdleLockMinutes(disk.idleLockMinutes)
      this.warningSeen = disk.warningSeen === true
      this.entryCount =
        typeof disk.entryCount === 'number' && disk.entryCount >= 0 ? Math.floor(disk.entryCount) : 0
      if (disk.payload == null || disk.payload === '') {
        this.sealed = null
        return
      }
      const json = disk.dpapi ? this.unwrapDpapi(disk.payload) : disk.payload
      this.sealed = readVaultCipher(JSON.parse(json) as unknown)
    } catch {
      this.sealed = null
      this.loadError = '密码库外层暂时解不开，原文件已保留。'
      console.warn('[vault] load failed')
    }
  }

  private unwrapDpapi(payload: string): string {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new VaultFormatError('本机加密不可用，无法读取已加密的保险库')
    }
    return safeStorage.decryptString(Buffer.from(payload, 'base64'))
  }

  private persist(): void {
    if (this.loadError) {
      throw new Error('保险库文件无法读取，已停止写入以免覆盖')
    }
    const passwordCipher = this.sealed ? JSON.stringify(this.sealed) : null
    let payload: string | null = null
    let dpapi = false
    if (passwordCipher) {
      if (safeStorage.isEncryptionAvailable()) {
        payload = safeStorage.encryptString(passwordCipher).toString('base64')
        dpapi = true
      } else {
        payload = passwordCipher
        dpapi = false
      }
    }
    const disk: VaultDiskFile = {
      version: 1,
      dpapi,
      idleLockMinutes: this.idleLockMinutes,
      warningSeen: this.warningSeen,
      entryCount: this.entryCount,
      payload
    }
    writeFileSync(this.filePath, JSON.stringify(disk, null, 2), 'utf8')
    this.vaultFilePresent = true
  }
}
