/** 首页天气 / 热搜：纯函数与类型，便于单测。 */

export type WeatherDay = {
  date: string
  weekday: string
  text: string
  high: number
  low: number
}

export type WeatherHour = {
  time: string
  temp: number
  text: string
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
  region?: string
  hours?: WeatherHour[]
  humidity?: number
  pressureHpa?: number
  precipMm?: number
  windText?: string
  sunrise?: string
  sunset?: string
  aqi?: number
  aqiLabel?: string
  advice?: string
}

export type WeatherProvider = 'met.no' | 'wttr.in' | 'open-meteo'

export type WeatherResult =
  | { ok: true; data: WeatherSnapshot; provider: WeatherProvider }
  | { ok: false; message: string; provider?: WeatherProvider }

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
  weatherCities: string[]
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
  149: '雾霾',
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

/** 英文描述兜底 → 中文（禁止把英文透出到 UI） */
const WEATHER_EN_ZH: Record<string, string> = {
  sunny: '晴',
  clear: '晴',
  'partly cloudy': '少云',
  cloudy: '多云',
  overcast: '阴',
  mist: '薄雾',
  fog: '雾',
  'smoky haze': '雾霾',
  haze: '霾',
  smoke: '烟',
  'patchy rain': '阵雨',
  'light rain': '小雨',
  'moderate rain': '中雨',
  'heavy rain': '大雨',
  'light snow': '小雪',
  'moderate snow': '中雪',
  'heavy snow': '大雪',
  blizzard: '暴风雪',
  thunder: '雷雨',
  thundery: '雷阵雨'
}

/** met.no symbol_code → 中文 */
const MET_SYMBOL_ZH: Record<string, string> = {
  clearsky: '晴',
  fair: '少云',
  partlycloudy: '多云',
  cloudy: '阴',
  fog: '雾',
  lightrainshowers: '小阵雨',
  rainshowers: '阵雨',
  heavyrainshowers: '强阵雨',
  lightrain: '小雨',
  rain: '雨',
  heavyrain: '大雨',
  lightsleet: '小雨夹雪',
  sleet: '雨夹雪',
  heavysleet: '强雨夹雪',
  lightsnow: '小雪',
  snow: '雪',
  heavysnow: '大雪',
  lightsnowshowers: '小阵雪',
  snowshowers: '阵雪',
  heavysnowshowers: '强阵雪',
  lightssleetshowersandthunder: '雷阵雨夹雪',
  lightsshowersandthunder: '雷阵雨',
  rainandthunder: '雷雨',
  heavyrainandthunder: '强雷雨',
  snowandthunder: '雷雪'
}

const CITY_EN_ZH: Record<string, string> = {
  beijing: '北京',
  shanghai: '上海',
  guangzhou: '广州',
  shenzhen: '深圳',
  hangzhou: '杭州',
  chengdu: '成都',
  chongqing: '重庆',
  wuhan: '武汉',
  xian: '西安',
  "xi'an": '西安',
  nanjing: '南京',
  tianjin: '天津',
  suzhou: '苏州',
  zhengzhou: '郑州',
  changsha: '长沙',
  shenyang: '沈阳',
  qingdao: '青岛',
  dalian: '大连',
  ningbo: '宁波',
  xiamen: '厦门',
  fuzhou: '福州',
  hefei: '合肥',
  jinan: '济南',
  harbin: '哈尔滨',
  kunming: '昆明',
  nanchang: '南昌',
  shijiazhuang: '石家庄',
  taiyuan: '太原',
  nanning: '南宁',
  haikou: '海口',
  lanzhou: '兰州',
  guiyang: '贵阳',
  urumqi: '乌鲁木齐',
  hohehot: '呼和浩特',
  hohhot: '呼和浩特'
}

export function hasCjk(text: string): boolean {
  return /[\u3400-\u9fff]/.test(text)
}

export function weatherTextFromCode(code: unknown, fallback = '未知'): string {
  const n = Number(code)
  if (!Number.isFinite(n)) {
    return fallback
  }
  return WEATHER_CODE_ZH[n] ?? fallback
}

export function weatherTextFromEnglish(value: string): string {
  const raw = String(value ?? '').trim()
  if (!raw) {
    return ''
  }
  if (!/[A-Za-z]/.test(raw)) {
    return raw
  }
  const key = raw.toLowerCase()
  if (WEATHER_EN_ZH[key]) {
    return WEATHER_EN_ZH[key]!
  }
  for (const [en, zh] of Object.entries(WEATHER_EN_ZH)) {
    if (key.includes(en)) {
      return zh
    }
  }
  return ''
}

export function weatherTextFromMetSymbol(symbol: string): string {
  const raw = String(symbol ?? '').trim().toLowerCase()
  if (!raw) {
    return ''
  }
  const base = raw.replace(/_(day|night|polartwilight)$/i, '')
  return MET_SYMBOL_ZH[base] || MET_SYMBOL_ZH[raw] || ''
}

/** 解析天气文案：优先码表/符号，绝不回传英文 */
export function resolveWeatherText(codeOrSymbol: unknown, ...langNodes: unknown[]): string {
  if (typeof codeOrSymbol === 'string' && /[a-z]/i.test(codeOrSymbol) && !/^\d+$/.test(codeOrSymbol)) {
    const fromMet = weatherTextFromMetSymbol(codeOrSymbol)
    if (fromMet) {
      return fromMet
    }
  } else {
    const fromCode = weatherTextFromCode(codeOrSymbol, '')
    if (fromCode) {
      return fromCode
    }
  }
  for (const node of langNodes) {
    const value = typeof node === 'string' ? node.trim() : readLangValue(node)
    if (!value) {
      continue
    }
    if (!/[A-Za-z]/.test(value)) {
      return value
    }
    const mapped = weatherTextFromEnglish(value)
    if (mapped) {
      return mapped
    }
  }
  return '未知'
}

export function localizeCityName(query: string, areaName = ''): string {
  const q = String(query ?? '').trim()
  if (hasCjk(q)) {
    return q
  }
  const area = String(areaName ?? '').trim()
  if (hasCjk(area)) {
    return area
  }
  const mapped = CITY_EN_ZH[q.toLowerCase()] || CITY_EN_ZH[area.toLowerCase()]
  if (mapped) {
    return mapped
  }
  return q || area || '未知城市'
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
    weatherCities: [DEFAULT_WEATHER_CITY],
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

  const seenCities = new Set<string>()
  const weatherCities: string[] = []
  const citySource = Array.isArray(record.weatherCities) ? record.weatherCities : []
  for (const item of [weatherCity, ...citySource]) {
    const name = String(item ?? '').trim().slice(0, 40)
    if (!name || seenCities.has(name)) {
      continue
    }
    seenCities.add(name)
    weatherCities.push(name)
    if (weatherCities.length >= 8) {
      break
    }
  }

  return { weatherCity, weatherCities, hotSources: ordered, activeHotSource }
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

export type GeoPlace = {
  name: string
  latitude: number
  longitude: number
  timezone?: string
  admin1?: string
  countryCode?: string
}

export type MetTimeseriesPoint = {
  time: string
  data?: {
    instant?: { details?: { air_temperature?: number } }
    next_1_hours?: { summary?: { symbol_code?: string } }
    next_6_hours?: { summary?: { symbol_code?: string } }
    next_12_hours?: { summary?: { symbol_code?: string } }
  }
}

function readLangValue(node: unknown): string {
  if (!Array.isArray(node) || !node[0] || typeof node[0] !== 'object') {
    return ''
  }
  return String((node[0] as { value?: unknown }).value ?? '').trim()
}

function localDateKey(isoTime: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(isoTime))
  } catch {
    return isoTime.slice(0, 10)
  }
}

export function pickGeoPlace(results: Array<Record<string, unknown>>, query: string): GeoPlace | null {
  if (!Array.isArray(results) || results.length === 0) {
    return null
  }
  const scored: Array<{ score: number; place: GeoPlace }> = []
  results.forEach((item, index) => {
    const name = String(item.name ?? '').trim()
    const admin1 = String(item.admin1 ?? '').trim()
    const countryCode = String(item.country_code ?? '').trim().toUpperCase()
    const latitude = Number(item.latitude)
    const longitude = Number(item.longitude)
    if (!name || ![latitude, longitude].every(Number.isFinite)) {
      return
    }
    let score = 100 - index
    if (countryCode === 'CN') {
      score += 40
    }
    if (hasCjk(name)) {
      score += 30
    }
    if (hasCjk(query) && (name === query || admin1.startsWith(query))) {
      score += 80
    } else if (name === query || admin1.startsWith(query)) {
      score += 20
    }
    const population = Number(item.population)
    if (Number.isFinite(population) && population > 1) {
      score += Math.min(25, Math.round(Math.log10(population) * 5))
    }
    scored.push({
      score,
      place: {
        name: hasCjk(name) ? name : localizeCityName(query, name),
        latitude,
        longitude,
        timezone: String(item.timezone ?? 'Asia/Shanghai'),
        admin1,
        countryCode
      }
    })
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.place ?? null
}

export function parseMetForecast(
  series: MetTimeseriesPoint[],
  place: GeoPlace,
  query: string,
  now = Date.now()
): WeatherResult {
  if (!Array.isArray(series) || series.length === 0) {
    return { ok: false, message: '天气数据不完整，请稍后再试' }
  }
  const timeZone = place.timezone || 'Asia/Shanghai'
  const byDay = new Map<string, { temps: number[]; symbols: string[] }>()
  for (const point of series) {
    const temp = Number(point.data?.instant?.details?.air_temperature)
    if (!Number.isFinite(temp) || !point.time) {
      continue
    }
    const key = localDateKey(point.time, timeZone)
    const bucket = byDay.get(key) ?? { temps: [], symbols: [] }
    bucket.temps.push(temp)
    const symbol =
      point.data?.next_12_hours?.summary?.symbol_code ||
      point.data?.next_6_hours?.summary?.symbol_code ||
      point.data?.next_1_hours?.summary?.symbol_code ||
      ''
    if (symbol) {
      bucket.symbols.push(symbol)
    }
    byDay.set(key, bucket)
  }
  const days: WeatherDay[] = [...byDay.entries()].slice(0, 5).map(([date, bucket]) => {
    const mid = bucket.symbols[Math.min(Math.floor(bucket.symbols.length / 2), bucket.symbols.length - 1)] || ''
    return {
      date,
      weekday: weekdayLabel(date),
      text: resolveWeatherText(mid) || '未知',
      high: Math.round(Math.max(...bucket.temps)),
      low: Math.round(Math.min(...bucket.temps))
    }
  })
  if (days.length === 0) {
    return { ok: false, message: '暂无预报数据' }
  }
  const currentTemp = Number(series[0]?.data?.instant?.details?.air_temperature)
  const currentSymbol =
    series[0]?.data?.next_12_hours?.summary?.symbol_code ||
    series[0]?.data?.next_6_hours?.summary?.symbol_code ||
    series[0]?.data?.next_1_hours?.summary?.symbol_code ||
    ''
  if (!Number.isFinite(currentTemp)) {
    return { ok: false, message: '天气数值异常，请稍后再试' }
  }
  const today = days[0]!
  return {
    ok: true,
    provider: 'met.no',
    data: {
      city: place.name,
      query,
      temp: Math.round(currentTemp),
      text: resolveWeatherText(currentSymbol) || today.text,
      high: today.high,
      low: today.low,
      days,
      updatedAt: now
    }
  }
}

const WMO_ZH: Record<number, string> = {
  0: '晴',
  1: '晴',
  2: '少云',
  3: '阴',
  45: '雾',
  48: '雾',
  51: '毛毛雨',
  53: '毛毛雨',
  55: '毛毛雨',
  61: '小雨',
  63: '中雨',
  65: '大雨',
  71: '小雪',
  73: '中雪',
  75: '大雪',
  80: '阵雨',
  81: '阵雨',
  82: '强阵雨',
  85: '阵雪',
  95: '雷雨',
  96: '雷阵雨',
  99: '雷雨'
}

export function weatherTextFromWmo(code: unknown): string {
  const numeric = Number(code)
  if (!Number.isFinite(numeric)) {
    return '未知'
  }
  return WMO_ZH[numeric] ?? '未知'
}

export function windDirectionText(degrees: number): string {
  const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北']
  const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8
  return names[index] ?? '北'
}

export function windLevelText(speedMs: number): string {
  const bands = [0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7]
  let level = bands.length
  for (let index = 0; index < bands.length; index += 1) {
    const limit = bands[index]
    if (limit !== undefined && speedMs < limit) {
      level = index
      break
    }
  }
  return `${level}级`
}

export function aqiLabelFromUs(aqi: number): string {
  if (aqi <= 50) return '优'
  if (aqi <= 100) return '良'
  if (aqi <= 150) return '轻度'
  if (aqi <= 200) return '中度'
  if (aqi <= 300) return '重度'
  return '严重'
}

export function weatherAdvice(text: string): string {
  if (text.includes('雾')) return '能见度较低，出门注意安全。'
  if (text.includes('雨') || text.includes('雪')) return '路面湿滑，外出慢行。'
  if (text.includes('晴')) return '适合短时间外出，注意防晒和补水。'
  return '气温变化时加减衣物。'
}

function clockLabel(value: unknown): string {
  const text = String(value ?? '')
  const match = /T(\d{2}:\d{2})/.exec(text)
  return match?.[1] ?? ''
}

export function parseOpenMeteoForecast(
  raw: {
    current?: Record<string, unknown>
    hourly?: Record<string, unknown>
    daily?: Record<string, unknown>
  },
  place: GeoPlace,
  query: string,
  now = Date.now(),
  aqi?: number
): WeatherResult {
  const current = raw.current
  const daily = raw.daily
  const hourly = raw.hourly
  if (!current || !daily || !hourly) {
    return { ok: false, message: '天气数据不完整，请稍后再试', provider: 'open-meteo' }
  }
  const temp = Number(current.temperature_2m)
  const dates = Array.isArray(daily.time) ? daily.time : []
  const highs = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : []
  const lows = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : []
  const dailyCodes = Array.isArray(daily.weather_code) ? daily.weather_code : []
  const sunrises = Array.isArray(daily.sunrise) ? daily.sunrise : []
  const sunsets = Array.isArray(daily.sunset) ? daily.sunset : []
  const days: WeatherDay[] = []
  for (let index = 0; index < dates.length && days.length < 7; index += 1) {
    const date = String(dates[index] ?? '')
    const high = Number(highs[index])
    const low = Number(lows[index])
    if (!date || ![high, low].every(Number.isFinite)) {
      continue
    }
    days.push({
      date,
      weekday: weekdayLabel(date),
      text: weatherTextFromWmo(dailyCodes[index]),
      high: Math.round(high),
      low: Math.round(low)
    })
  }
  if (!Number.isFinite(temp) || days.length === 0) {
    return { ok: false, message: '天气数值异常，请稍后再试', provider: 'open-meteo' }
  }
  const hourTimes = Array.isArray(hourly.time) ? hourly.time : []
  const hourTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : []
  const hourCodes = Array.isArray(hourly.weather_code) ? hourly.weather_code : []
  const currentTime = String(current.time ?? '')
  let start = hourTimes.findIndex((item) => String(item) >= currentTime)
  if (start < 0) start = 0
  const hours: WeatherHour[] = []
  for (let index = start; index < hourTimes.length && hours.length < 14; index += 1) {
    const hourTemp = Number(hourTemps[index])
    const label = clockLabel(hourTimes[index])
    if (!label || !Number.isFinite(hourTemp)) {
      continue
    }
    hours.push({ time: label, temp: Math.round(hourTemp), text: weatherTextFromWmo(hourCodes[index]) })
  }
  const text = weatherTextFromWmo(current.weather_code)
  const speed = Number(current.wind_speed_10m)
  const direction = Number(current.wind_direction_10m)
  const windText =
    Number.isFinite(speed) && Number.isFinite(direction)
      ? `${windDirectionText(direction)}风 ${windLevelText(speed)}`
      : undefined
  const humidity = Number(current.relative_humidity_2m)
  const pressure = Number(current.pressure_msl)
  const precip = Number(current.precipitation)
  const today = days[0]!
  const finiteAqi = Number.isFinite(aqi) ? Math.round(Number(aqi)) : undefined
  return {
    ok: true,
    provider: 'open-meteo',
    data: {
      city: place.name,
      query,
      region: place.admin1 || undefined,
      temp: Math.round(temp),
      text: text === '未知' ? today.text : text,
      high: today.high,
      low: today.low,
      days,
      hours,
      humidity: Number.isFinite(humidity) ? Math.round(humidity) : undefined,
      pressureHpa: Number.isFinite(pressure) ? Math.round(pressure) : undefined,
      precipMm: Number.isFinite(precip) ? Math.round(precip * 10) / 10 : undefined,
      windText,
      sunrise: clockLabel(sunrises[0]),
      sunset: clockLabel(sunsets[0]),
      aqi: finiteAqi,
      aqiLabel: finiteAqi === undefined ? undefined : aqiLabelFromUs(finiteAqi),
      advice: weatherAdvice(text === '未知' ? today.text : text),
      updatedAt: now
    }
  }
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
  const city = localizeCityName(query, areaName)
  const text = resolveWeatherText(current.weatherCode, current.lang_zh, current.weatherDesc)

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
    const dayText = resolveWeatherText(noon?.weatherCode, noon?.lang_zh, noon?.weatherDesc)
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
    provider: 'wttr.in',
    data: {
      city,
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
