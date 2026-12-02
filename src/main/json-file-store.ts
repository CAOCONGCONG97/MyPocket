import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { EventEmitter } from 'node:events'

export type JsonStoreEvents<T> = {
  change: [T]
}

/** 统一 JSON 持久化：版本/迁移/原子写/损坏恢复/变更事件。 */
export class JsonFileStore<T> extends EventEmitter {
  protected data: T
  private readonly filePath: string
  private readonly version: number
  private readonly migrate: (raw: unknown, fromVersion: number) => T
  private readonly createDefault: () => T

  constructor(options: {
    filePath: string
    version?: number
    createDefault: () => T
    migrate?: (raw: unknown, fromVersion: number) => T
  }) {
    super()
    this.filePath = options.filePath
    this.version = options.version ?? 1
    this.createDefault = options.createDefault
    this.migrate = options.migrate ?? ((raw) => raw as T)
    const dir = dirname(this.filePath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    this.data = this.read()
  }

  get(): T {
    return this.data
  }

  set(next: T): T {
    this.data = next
    this.write()
    this.emit('change', this.data)
    return this.data
  }

  update(mutator: (current: T) => T): T {
    return this.set(mutator(this.data))
  }

  protected read(): T {
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as {
        version?: number
        data?: unknown
      } & Record<string, unknown>
      const fromVersion = Number(parsed.version ?? 0)
      const payload = Object.prototype.hasOwnProperty.call(parsed, 'data') ? parsed.data : parsed
      return this.migrate(payload, fromVersion)
    } catch {
      const initial = this.createDefault()
      this.data = initial
      this.write()
      return initial
    }
  }

  protected write(): void {
    const payload = JSON.stringify({ version: this.version, data: this.data }, null, 2)
    const tmp = `${this.filePath}.${process.pid}.tmp`
    writeFileSync(tmp, payload, 'utf8')
    try {
      renameSync(tmp, this.filePath)
    } catch {
      writeFileSync(this.filePath, payload, 'utf8')
      try {
        // best effort cleanup
        writeFileSync(tmp, '', 'utf8')
      } catch {
        // ignore
      }
    }
  }
}

export function userDataFile(appPath: string, fileName: string): string {
  return join(appPath, fileName)
}
