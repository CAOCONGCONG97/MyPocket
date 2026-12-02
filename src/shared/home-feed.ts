/** 首页天气 / 热搜：纯函数与类型，便于单测。 */

export type WeatherDay = {
  date: string
  weekday: string
  text: string
  high: number
  low: number
}

export type WeatherSnapshot = {
  city: string
  query: string
  temp: number
  text: string
  high: number
  low: number
  days: WeatherDay[]
  updatedAt: number
}

export type WeatherResult =
  | { ok: true; data: WeatherSnapshot }
  | { ok: false; message: string }

export type HotSourceId = 'weibo' | 'baidu' | 'toutiao' | 'bilibili' | 'zhihu' | 'ithome'

export type HotSourceDef = {
  id: HotSourceId
  label: string
}

export type HotItem = {
  rank: number
  title: string
  url: string
  heat?: string
}

export type HotListResult =
  | { ok: true; source: HotSourceId; items: HotItem[]; updatedAt: number }
  | { ok: false; source: HotSourceId; message: string }

export type HotSourcePref = {
  id: HotSourceId
  enabled: boolean
}

export type HomeFeedPrefs = {
  weatherCity: string
  hotSources: HotSourcePref[]
  activeHotSource: HotSourceId
}

export const HOME_FEED_FILE = 'home-feed.json'
export const DEFAULT_WEATHER_CITY = '北京'
export const HOT_LIST_LIMIT = 5

export const HOT_SOURCE_DEFS: HotSourceDef[] = [
  { id: 'weibo', label: '微博' },
  { id: 'baidu', label: '百度' },
  { id: 'toutiao', label: '头条' },
  { id: 'bilibili', label: 'B站' },
  { id: 'zhihu', label: '知乎' },
  { id: 'ithome', label: 'IT之家' }
]

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** wttr.in / weather.com 天气码 → 中文简述 */
const WEATHER_CODE_ZH: Record<number, string> = {
  113: '晴',
  116: '少云',
  119: '多云',
  122: '阴',
  143: '薄雾',
  176: '阵雨',
  179: '阵雪',
  182: '雨夹雪',
  185: '冻毛毛雨',
  200: '雷阵雨',
  227: '吹雪',
  230: '暴风雪',
  248: '雾',
  260: '冻雾',
  263: '小毛毛雨',
  266: '毛毛雨',
  281: '冻毛毛雨',
  284: '强冻毛毛雨',
  293: '小雨',
  296: '小雨',
  299: '中雨',
  302: '中雨',
  305: '大雨',
  308: '大雨',
  311: '冻雨',
  314: '冻雨',
  317: '雨夹雪',
  320: '雨夹雪',
  323: '小雪',
  326: '小雪',
  329: '中雪',
  332: '中雪',
  335: '大雪',
  338: '大雪',
  350: '冰粒',
  353: '阵雨',
  356: '强阵雨',
  359: '暴雨',
  362: '阵雨夹雪',
  365: '强阵雨夹雪',
  368: '阵雪',
  371: '强阵雪',
  374: '冰粒阵',
  377: '强冰粒阵',
  386: '雷阵雨',
  389: '雷雨',
  392: '雷阵雪',
  395: '雷雪'
}

export function weatherTextFromCode(code: unknown, fallback = '未知'): string {
  const n = Number(code)
  if (!Number.isFinite(n)) {
    return fallback
  }
  return WEATHER_CODE_ZH[n] ?? fallback
}

export function weekdayLabel(dateIso: string): string {
  const at = Date.parse(`${dateIso}T12:00:00`)
  if (!Number.isFinite(at)) {
    return ''
  }
  return `周${WEEKDAYS[new Date(at).getDay()]}`
}

export function defaultHomeFeedPrefs(): HomeFeedPrefs {
  return {
    weatherCity: DEFAULT_WEATHER_CITY,
    hotSources: HOT_SOURCE_DEFS.map((item) => ({ id: item.id, enabled: true })),
    activeHotSource: 'weibo'
  }
}

export function normalizeHomeFeedPrefs(raw: unknown): HomeFeedPrefs {
  const fallback = defaultHomeFeedPrefs()
  if (!raw || typeof raw !== 'object') {
    return fallback
  }
  const record = raw as Record<string, unknown>
  const weatherCity = String(record.weatherCity ?? '').trim().slice(0, 40) || fallback.weatherCity

  const known = new Map(HOT_SOURCE_DEFS.map((item) => [item.id, item]))
  const seen = new Set<HotSourceId>()
  const ordered: HotSourcePref[] = []
  const incoming = Array.isArray(record.hotSources) ? record.hotSources : []
  for (const entry of incoming) {
    if (!entry || typeof entry !== 'object') {
      continue
    }
    const id = String((entry as { id?: unknown }).id ?? '') as HotSourceId
    if (!known.has(id) || seen.has(id)) {
      continue
    }
    seen.add(id)
    ordered.push({
      id,
      enabled: (entry as { enabled?: unknown }).enabled !== false
    })
  }
  for (const def of HOT_SOURCE_DEFS) {
    if (!seen.has(def.id)) {
      ordered.push({ id: def.id, enabled: true })
    }
  }

  const activeRaw = String(record.activeHotSource ?? '') as HotSourceId
  const enabled = ordered.filter((item) => item.enabled)
  const activeHotSource =
    enabled.find((item) => item.id === activeRaw)?.id ??
    enabled[0]?.id ??
    fallback.activeHotSource

  return { weatherCity, hotSources: ordered, activeHotSource }
}

export function enabledHotSources(prefs: HomeFeedPrefs): HotSourceId[] {
  return prefs.hotSources.filter((item) => item.enabled).map((item) => item.id)
}

export function formatHeat(value: unknown): string | undefined {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) {
    return undefined
  }
  if (n >= 10000) {
    return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`
  }
  return String(Math.round(n))
}

export function ithomeArticleUrl(newsId: number): string {
  const folder = Math.floor(newsId / 1000)
  const file = String(newsId % 1000).padStart(3, '0')
  return `https://www.ithome.com/0/${folder}/${file}.htm`
}

/** 知乎热榜 target → 可在系统浏览器打开的问题页 */
export function zhihuQuestionUrl(target: { url?: unknown; id?: unknown } | null | undefined): string {
  if (!target) {
    return ''
  }
  const apiUrl = String(target.url ?? '')
  const fromApi = /\/questions\/(\d+)/.exec(apiUrl)
  if (fromApi?.[1]) {
    return `https://www.zhihu.com/question/${fromApi[1]}`
  }
  const id = String(target.id ?? '').trim()
  if (/^\d+$/.test(id)) {
    return `https://www.zhihu.com/question/${id}`
  }
  return ''
}

export type WttrPayload = {
  current_condition?: Array<Record<string, unknown>>
  nearest_area?: Array<Record<string, unknown>>
  weather?: Array<Record<string, unknown>>
}

function readLangValue(node: unknown): string {
  if (!Array.isArray(node) || !node[0] || typeof node[0] !== 'object') {
    return ''
  }
  return String((node[0] as { value?: unknown }).value ?? '').trim()
}

export function parseWttrWeather(payload: WttrPayload, query: string, now = Date.now()): WeatherResult {
  const current = payload.current_condition?.[0]
  const today = payload.weather?.[0]
  if (!current || !today) {
    return { ok: false, message: '天气数据不完整，请稍后再试' }
  }
  const temp = Number(current.temp_C)
  const high = Number(today.maxtempC)
  const low = Number(today.mintempC)
  if (![temp, high, low].every(Number.isFinite)) {
    return { ok: false, message: '天气数值异常，请稍后再试' }
  }
  const areaName = readLangValue(payload.nearest_area?.[0]?.areaName)
  const region = readLangValue(payload.nearest_area?.[0]?.region)
  const city = areaName || query
  const text =
    weatherTextFromCode(current.weatherCode) ||
    readLangValue(current.lang_zh) ||
    readLangValue(current.weatherDesc) ||
    '未知'

  const days: WeatherDay[] = []
  for (const day of (payload.weather ?? []).slice(0, 5)) {
    const date = String(day.date ?? '')
    const dayHigh = Number(day.maxtempC)
    const dayLow = Number(day.mintempC)
    if (!date || ![dayHigh, dayLow].every(Number.isFinite)) {
      continue
    }
    const hours = Array.isArray(day.hourly) ? (day.hourly as Array<Record<string, unknown>>) : []
    const noon = hours[Math.min(4, Math.max(0, hours.length - 1))]
    const dayText =
      weatherTextFromCode(noon?.weatherCode, '') ||
      readLangValue(noon?.lang_zh) ||
      readLangValue(noon?.weatherDesc) ||
      '—'
    days.push({
      date,
      weekday: weekdayLabel(date),
      text: dayText,
      high: dayHigh,
      low: dayLow
    })
  }
  if (days.length === 0) {
    return { ok: false, message: '暂无预报数据' }
  }

  return {
    ok: true,
    data: {
      city: region && region !== city ? `${city}` : city,
      query,
      temp,
      text,
      high,
      low,
      days,
      updatedAt: now
    }
  }
}
