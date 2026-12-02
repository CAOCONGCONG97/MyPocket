import { dialog, ipcMain } from 'electron'
import type { CloudConfigStore } from '../cloud/cloud-config-store'
import { backupEndpoint } from '../../shared/cloud-backup'

export type BackupIpcDeps = {
  getCloudConfig: () => CloudConfigStore | null
  uploadCloudBackup: () => Promise<void>
  restoreCloudBackup: () => Promise<void>
}

/** 云端备份 / 恢复 IPC。 */
export function registerBackupIpc(deps: BackupIpcDeps): void {
  ipcMain.handle('cloud:get', () => {
    return deps.getCloudConfig()?.view() ?? { serverUrl: '', hasToken: false, hasBackupPassword: false }
  })

  ipcMain.handle(
    'cloud:save',
    (_event, input: { serverUrl: string; accessToken: string; backupPassword: string }) => {
      const cloudConfig = deps.getCloudConfig()
      if (!cloudConfig) {
        throw new Error('云端设置尚未初始化')
      }
      backupEndpoint(input.serverUrl)
      return cloudConfig.save(input)
    }
  )

  ipcMain.handle('cloud:backup', async () => {
    await deps.uploadCloudBackup()
    return { ok: true }
  })

  ipcMain.handle('cloud:restore', async () => {
    const confirm = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['取消', '覆盖本机'],
      defaultId: 0,
      cancelId: 0,
      title: '从云端恢复',
      message: '用备份密码解密云端备份，并覆盖本机数据？',
      detail:
        '只覆盖这份备份里有的类别：休息与关机设置、认证器、密码库、备忘录。备份里缺了的类别会留在本机。忘记备份密码则无法解开。此操作不能撤销。'
    })
    if (confirm.response !== 1) {
      return { ok: false, cancelled: true }
    }
    await deps.restoreCloudBackup()
    return { ok: true }
  })
}
