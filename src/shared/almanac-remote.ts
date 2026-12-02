/** 远程黄历（宜忌等）类型与解析；密钥不进入仓库，由环境变量/本机配置提供。 */

export const ALMANAC_CACHE_FILE = 'almanac-day-cache.json'
export const ALMANAC_CONFIG_FILE = 'almanac-config.json'
/** 按日缓存保留天数 */
export const ALMANAC_CACHE_KEEP_DAYS = 45

export type AlmanacProviderId = 'timelessq' | 'tianapi' | 'juhe'

export type AlmanacRemoteDay = {
  dateKey: string
  yi: string[]
  ji: string[]
  chong?: string
  sha?: string
  pengzu?: string
  shenwei?: string
  source: string
  provider: AlmanacProviderId
  fetchedAt: number
}

export type AlmanacDayView = {
  ok: boolean
  dateKey: string
  remote: AlmanacRemoteDay | null
  fromCache: boolean
  message?: string
}

export type AlmanacCacheState = {
  days: Record<string, AlmanacRemoteDay>
}

export type AlmanacLocalConfig = {
  /** timelessq 可不填 key；tianapi / juhe 需要 key */
  provider?: AlmanacProviderId
  apiKey?: string
  /** 可选覆盖默认 endpoint */
  endpoint?: string
}

export function defaultAlmanacCacheState(): AlmanacCacheState {
  return { days: {} }
}

export function normalizeAlmanacCacheState(raw: unknown): AlmanacCacheState {
  if (!raw || typeof raw !== 'object') {
    return defaultAlmanacCacheState()
  }
  const daysRaw = (raw as { days?: unknown }).days
  if (!daysRaw || typeof daysRaw !== 'object') {
    return defaultAlmanacCacheState()
  }
  const days: Record<string, AlmanacRemoteDay> = {}
  for (const [key, value] of Object.entries(daysRaw as Record<string, unknown>)) {
    const parsed = normalizeRemoteDay(value)
    if (parsed) {
      days[key] = parsed
    }
  }
  return { days }
}

export function normalizeAlmanacLocalConfig(raw: unknown): AlmanacLocalConfig {
  if (!raw || typeof raw !== 'object') {
    return {}
  }
  const record = raw as Record<string, unknown>
  const providerRaw = String(record.provider ?? '').trim().toLowerCase()
  const provider =
    providerRaw === 'tianapi' || providerRaw === 'juhe' || providerRaw === 'timelessq'
      ? (providerRaw as AlmanacProviderId)
      : undefined
  const apiKey = typeof record.apiKey === 'string' ? record.apiKey.trim() : undefined
  const endpoint = typeof record.endpoint === 'string' ? record.endpoint.trim() : undefined
  return {
    ...(provider ? { provider } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(endpoint ? { endpoint } : {})
  }
}

export type AlmanacRuntimeConfig = {
  provider: AlmanacProviderId
  apiKey?: string
  endpoint?: string
}

/** 合并环境变量与本机配置；默认 timelessq（免 key）。 */
export function resolveAlmanacRuntimeConfig(
  env: Record<string, string | undefined>,
  local: AlmanacLocalConfig = {}
): AlmanacRuntimeConfig {
  const envProvider = String(env.MYPOCKET_ALMANAC_PROVIDER ?? '')
    .trim()
    .toLowerCase()
  const provider: AlmanacProviderId =
    envProvider === 'tianapi' || envProvider === 'juhe' || envProvider === 'timelessq'
      ? envProvider
      : local.provider === 'tianapi' || local.provider === 'juhe' || local.provider === 'timelessq'
        ? local.provider
        : 'timelessq'
  const apiKey = String(env.MYPOCKET_ALMANAC_KEY ?? local.apiKey ?? '').trim() || undefined
  const endpoint = String(env.MYPOCKET_ALMANAC_ENDPOINT ?? local.endpoint ?? '').trim() || undefined
  return { provider, apiKey, endpoint }
}

export function splitAlmanacItems(value: unknown): string[] {
  const text = String(value ?? '')
    .replace(/[．.、，,/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || text === '无' || text === '无特别事项') {
    return []
  }
  if (text === '诸事不宜') {
    return ['诸事不宜']
  }
  return text
    .split(' ')
    .map((item) => item.trim())
    .filter(Boolean)
}

function asString(value: unknown): string | undefined {
  const text = String(value ?? '').trim()
  return text ? text : undefined
}

export function normalizeRemoteDay(raw: unknown): AlmanacRemoteDay | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const record = raw as Record<string, unknown>
  const dateKey = String(record.dateKey ?? '').trim()
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(dateKey)) {
    return null
  }
  const providerRaw = String(record.provider ?? 'timelessq')
  const provider: AlmanacProviderId =
    providerRaw === 'tianapi' || providerRaw === 'juhe' ? providerRaw : 'timelessq'
  const yi = Array.isArray(record.yi)
    ? record.yi.map((item) => String(item).trim()).filter(Boolean)
    : splitAlmanacItems(record.yi)
  const ji = Array.isArray(record.ji)
    ? record.ji.map((item) => String(item).trim()).filter(Boolean)
    : splitAlmanacItems(record.ji)
  return {
    dateKey,
    yi,
    ji,
    chong: asString(record.chong),
    sha: asString(record.sha),
    pengzu: asString(record.pengzu),
    shenwei: asString(record.shenwei),
    source: asString(record.source) ?? provider,
    provider,
    fetchedAt: Number(record.fetchedAt) || Date.now()
  }
}

export function normalizeDateKey(input: string | Date): string | null {
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return `${input.getFullYear()}-${input.getMonth() + 1}-${input.getDate()}`
  }
  const text = String(input ?? '').trim()
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (!match) {
    return null
  }
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) {
    return null
  }
  return `${y}-${m}-${d}`
}

export function toIsoDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function pruneAlmanacCache(
  state: AlmanacCacheState,
  keepDays = ALMANAC_CACHE_KEEP_DAYS,
  now = Date.now()
): AlmanacCacheState {
  const cutoff = now - keepDays * 86400000
  const days: Record<string, AlmanacRemoteDay> = {}
  for (const [key, value] of Object.entries(state.days)) {
    if (value.fetchedAt >= cutoff) {
      days[key] = value
    }
  }
  return { days }
}

export function parseTimelessqPayload(raw: unknown, dateKey: string): AlmanacRemoteDay | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const root = raw as { errno?: unknown; data?: unknown }
  if (Number(root.errno) !== 0 || !root.data || typeof root.data !== 'object') {
    return null
  }
  const data = root.data as { almanac?: unknown }
  if (!data.almanac || typeof data.almanac !== 'object') {
    return null
  }
  const almanac = data.almanac as Record<string, unknown>
  const directions =
    almanac.jishenfangwei && typeof almanac.jishenfangwei === 'object'
      ? Object.entries(almanac.jishenfangwei as Record<string, unknown>)
          .map(([k, v]) => `${k}:${String(v)}`)
          .join(' ')
      : undefined
  const pengzu = Array.isArray(almanac.pengzubaiji)
    ? almanac.pengzubaiji.map((item) => String(item)).join(' ')
    : asString(almanac.pengzubaiji)
  return {
    dateKey,
    yi: splitAlmanacItems(almanac.yi),
    ji: splitAlmanacItems(almanac.ji),
    chong: asString(almanac.chong),
    sha: asString(almanac.sha),
    pengzu,
    shenwei: directions,
    source: 'timelessq.com',
    provider: 'timelessq',
    fetchedAt: Date.now()
  }
}

export function parseTianapiPayload(raw: unknown, dateKey: string): AlmanacRemoteDay | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const root = raw as { code?: unknown; result?: unknown }
  if (Number(root.code) !== 200 || !root.result || typeof root.result !== 'object') {
    return null
  }
  const result = root.result as Record<string, unknown>
  return {
    dateKey,
    yi: splitAlmanacItems(result.fitness),
    ji: splitAlmanacItems(result.taboo),
    chong: asString(result.chongsha),
    sha: asString(result.suisha),
    pengzu: asString(result.pengzu),
    shenwei: asString(result.shenwei),
    source: 'tianapi.com',
    provider: 'tianapi',
    fetchedAt: Date.now()
  }
}

export function parseJuhePayload(raw: unknown, dateKey: string): AlmanacRemoteDay | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const root = raw as { error_code?: unknown; result?: unknown }
  if (Number(root.error_code) !== 0 || !root.result || typeof root.result !== 'object') {
    return null
  }
  const result = root.result as Record<string, unknown>
  return {
    dateKey,
    yi: splitAlmanacItems(result.yi),
    ji: splitAlmanacItems(result.ji),
    chong: asString(result.chongsha),
    pengzu: asString(result.baiji),
    source: 'juhe.cn',
    provider: 'juhe',
    fetchedAt: Date.now()
  }
}
