import {
  hasCjk,
  parseMetForecast,
  parseOpenMeteoForecast,
  parseWttrWeather,
  pickGeoPlace,
  type MetTimeseriesPoint,
  type WeatherResult,
  type WttrPayload
} from '../shared/home-feed'

const UA = 'MyPocket/0.1.93 (+https://github.com/CAOCONGCONG97/MyPocket)'

async function fetchJson(url: string, timeoutMs = 8000): Promise<unknown> {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}

async function geocodeCity(query: string) {
  const country = hasCjk(query) ? '&countryCode=CN' : ''
  const url =
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}` +
    `&count=5&language=zh&format=json${country}`
  const raw = (await fetchJson(url)) as { results?: Array<Record<string, unknown>> }
  return pickGeoPlace(raw.results ?? [], query)
}

async function fetchOpenMeteoWeather(query: string): Promise<WeatherResult> {
  const place = await geocodeCity(query)
  if (!place) {
    return { ok: false, message: '找不到该城市，请换个中文地名试试', provider: 'open-meteo' }
  }
  const forecastUrl =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    `${place.latitude}&longitude=${place.longitude}` +
    '&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m' +
    '&hourly=temperature_2m,weather_code' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset' +
    '&timezone=auto&forecast_days=7&wind_speed_unit=ms'
  const forecast = (await fetchJson(forecastUrl)) as Parameters<typeof parseOpenMeteoForecast>[0]
  let aqi: number | undefined
  try {
    const air = (await fetchJson(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${place.latitude}` +
        `&longitude=${place.longitude}&current=us_aqi&timezone=auto`,
      5000
    )) as { current?: { us_aqi?: unknown } }
    const value = Number(air.current?.us_aqi)
    if (Number.isFinite(value)) {
      aqi = value
    }
  } catch {
    aqi = undefined
  }
  return parseOpenMeteoForecast(forecast, place, query, Date.now(), aqi)
}

async function fetchMetWeather(query: string): Promise<WeatherResult> {
  const place = await geocodeCity(query)
  if (!place) {
    return { ok: false, message: '找不到该城市，请换个中文地名试试', provider: 'met.no' }
  }
  const url =
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${place.latitude}` +
    `&lon=${place.longitude}`
  const raw = (await fetchJson(url)) as {
    properties?: { timeseries?: MetTimeseriesPoint[] }
  }
  return parseMetForecast(raw.properties?.timeseries ?? [], place, query)
}

async function fetchWttrWeather(query: string): Promise<WeatherResult> {
  const url = `https://wttr.in/${encodeURIComponent(query)}?format=j1&lang=zh`
  const payload = (await fetchJson(url)) as WttrPayload
  return parseWttrWeather(payload, query)
}

export async function fetchWeatherByCity(city: string): Promise<WeatherResult> {
  const query = String(city ?? '').trim()
  if (!query) {
    return { ok: false, message: '请输入城市名' }
  }
  try {
    const openMeteo = await fetchOpenMeteoWeather(query)
    if (openMeteo.ok) {
      return openMeteo
    }
    const primary = await fetchMetWeather(query)
    if (primary.ok) {
      return primary
    }
    const fallback = await fetchWttrWeather(query)
    if (fallback.ok) {
      return fallback
    }
    return primary.message ? primary : fallback
  } catch (error) {
    try {
      return await fetchWttrWeather(query)
    } catch (fallbackError) {
      const message = fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
      if (/abort|timeout/i.test(message) || /abort|timeout/i.test(String(error))) {
        return { ok: false, message: '天气请求超时，请稍后再试' }
      }
      return { ok: false, message: '天气获取失败，请检查网络后重试' }
    }
  }
}
