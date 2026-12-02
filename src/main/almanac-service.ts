import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  ALMANAC_CONFIG_FILE,
  normalizeAlmanacLocalConfig,
  normalizeDateKey,
  parseJuhePayload,
  parseTianapiPayload,
  parseTimelessqPayload,
  resolveAlmanacRuntimeConfig,
  toIsoDateKey,
  type AlmanacLocalConfig,
  type AlmanacRemoteDay,
  type AlmanacRuntimeConfig
} from '../shared/almanac-remote'

const UA = 'MyPocket/0.1.66 (+https://github.com/CAOCONGCONG97/MyPocket)'

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}

function readLocalConfig(): AlmanacLocalConfig {
  try {
    const path = join(app.getPath('userData'), ALMANAC_CONFIG_FILE)
    if (!existsSync(path)) {
      return {}
    }
    return normalizeAlmanacLocalConfig(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    return {}
  }
}

export type { AlmanacRuntimeConfig }

/** 解析环境变量 + 本机 almanac-config.json（密钥不进仓库）。 */
export function resolveAlmanacConfig(env: NodeJS.ProcessEnv = process.env): AlmanacRuntimeConfig {
  return resolveAlmanacRuntimeConfig(env as Record<string, string | undefined>, readLocalConfig())
}

export async function fetchRemoteAlmanacDay(
  dateKeyInput: string,
  config = resolveAlmanacConfig()
): Promise<AlmanacRemoteDay> {
  const dateKey = normalizeDateKey(dateKeyInput)
  if (!dateKey) {
    throw new Error('日期无效')
  }
  const iso = toIsoDateKey(dateKey)

  if (config.provider === 'tianapi') {
    if (!config.apiKey) {
      throw new Error('未配置天行数据密钥（MYPOCKET_ALMANAC_KEY 或本机 almanac-config.json）')
    }
    const base = config.endpoint || 'https://apis.tianapi.com/lunar/index'
    const url = `${base}?key=${encodeURIComponent(config.apiKey)}&date=${encodeURIComponent(iso)}`
    const parsed = parseTianapiPayload(await fetchJson(url), dateKey)
    if (!parsed) {
      throw new Error('天行黄历返回无效')
    }
    return parsed
  }

  if (config.provider === 'juhe') {
    if (!config.apiKey) {
      throw new Error('未配置聚合数据密钥（MYPOCKET_ALMANAC_KEY 或本机 almanac-config.json）')
    }
    const base = config.endpoint || 'http://v.juhe.cn/laohuangli/d'
    const url = `${base}?key=${encodeURIComponent(config.apiKey)}&date=${encodeURIComponent(iso)}`
    const parsed = parseJuhePayload(await fetchJson(url), dateKey)
    if (!parsed) {
      throw new Error('聚合黄历返回无效')
    }
    return parsed
  }

  const base = config.endpoint || 'https://api.timelessq.com/time'
  const url = `${base}?datetime=${encodeURIComponent(iso)}`
  const parsed = parseTimelessqPayload(await fetchJson(url), dateKey)
  if (!parsed) {
    throw new Error('黄历接口返回无效')
  }
  return parsed
}
