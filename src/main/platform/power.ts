import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function windowsShutdownExe(): string {
  const root = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  return join(root, 'System32', 'shutdown.exe')
}

/**
 * 执行系统关机。
 * Windows：shutdown /s /t 0 /f
 * 其它平台：仅打日志（避免误关开发机）。
 */
export async function shutdownNow(reason = '私人口袋：到达设定关机时刻'): Promise<void> {
  if (process.platform !== 'win32') {
    console.warn('[power] shutdown skipped on non-win32:', reason)
    return
  }
  const exe = windowsShutdownExe()
  const args = ['/s', '/t', '0', '/f', '/c', reason]
  try {
    console.info('[power] invoking shutdown', exe, args.join(' '))
    await execFileAsync(exe, args, { windowsHide: true })
    console.info('[power] shutdown command accepted')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[power] shutdown.exe failed, retrying PATH shutdown:', message)
    try {
      await execFileAsync('shutdown', args, { windowsHide: true })
      console.info('[power] PATH shutdown command accepted')
    } catch (retryError) {
      const retryMessage = retryError instanceof Error ? retryError.message : String(retryError)
      console.error('[power] shutdown failed:', retryMessage)
      throw retryError
    }
  }
}

/** 取消仍在排队的 shutdown（若曾用 /t >0）；本应用用即时关机，主要用于防御性清理。 */
export async function abortQueuedShutdown(): Promise<void> {
  if (process.platform !== 'win32') {
    return
  }
  try {
    await execFileAsync(windowsShutdownExe(), ['/a'], { windowsHide: true })
  } catch {
    try {
      await execFileAsync('shutdown', ['/a'], { windowsHide: true })
    } catch {
      // 无排队任务时 shutdown /a 会失败，忽略
    }
  }
}
