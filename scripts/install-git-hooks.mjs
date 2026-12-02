import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const hookPath = join(root, '.git', 'hooks', 'pre-commit')
const hook = `#!/usr/bin/env sh
# MyPocket: block commit when typecheck fails
npm run typecheck
`

try {
  mkdirSync(dirname(hookPath), { recursive: true })
  writeFileSync(hookPath, hook, 'utf8')
  try {
    chmodSync(hookPath, 0o755)
  } catch {
    // Windows may ignore executable bit; git still runs sh hooks when available.
  }
  console.log('installed git hook:', hookPath)
} catch (error) {
  console.warn('skip git hook install:', error instanceof Error ? error.message : error)
}
