import { parseWttrWeather, type WeatherResult } from '../shared/home-feed'

const UA = 'MyPocket/0.1.50 (+https://github.com/CAOCONGCONG97/MyPocket)'

export async function fetchWeatherByCity(city: string): Promise<WeatherResult> {
  const query = String(city ?? '').trim()
  if (!query) {
    return { ok: false, message: '请输入城市名' }
  }
  const url = `https://wttr.in/${encodeURIComponent(query)}?format=j1&lang=zh`
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    })
    if (!response.ok) {
      return { ok: false, message: `天气服务暂时不可用（${response.status}）` }
    }
    const payload = (await response.json()) as Parameters<typeof parseWttrWeather>[0]
    return parseWttrWeather(payload, query)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/abort|timeout/i.test(message)) {
      return { ok: false, message: '天气请求超时，请稍后再试' }
    }
    return { ok: false, message: '天气获取失败，请检查网络后重试' }
  }
}
