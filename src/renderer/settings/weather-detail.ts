import type { WeatherSnapshot } from '../../shared/home-feed'
import { weatherIconHtml } from '../../shared/weather-icons'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function placeLabel(data: WeatherSnapshot): string {
  if (data.region && !data.city.includes(data.region)) {
    return `${data.region} · ${data.city}`
  }
  return data.city
}

function publishedLabel(updatedAt: number): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
    return ''
  }
  const date = new Date(updatedAt)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  return `发布于:${month}-${day} ${hour}:${minute}`
}

function stat(label: string, value: string): string {
  return `<span><em>${label}</em> ${value}</span>`
}

export function renderWeatherDetail(host: HTMLElement, data: WeatherSnapshot | null): void {
  if (!data) {
    host.innerHTML = '<p class="weather-detail-empty">天气还在加载，稍后再打开。</p>'
    return
  }
  const hours = (data.hours ?? []).slice(0, 14)
  const days = data.days.slice(0, 7)
  const aqi =
    data.aqiLabel && data.aqi !== undefined ? `${data.aqiLabel}/${data.aqi}` : '—'
  host.innerHTML = `
    <header class="weather-detail-head">
      <div>
        <strong>${escapeHtml(placeLabel(data))} ${escapeHtml(data.text)}</strong>
        <span>${publishedLabel(data.updatedAt)}</span>
      </div>
    </header>
    <div class="weather-detail-now">
      <b>${Math.round(data.temp)}°</b>
      <div>
        <span>${aqi}</span>
        <span>${weatherIconHtml(data.text, 18)} ${data.text}${data.windText ? `　${data.windText}` : ''}</span>
      </div>
    </div>
    <p class="weather-detail-advice">${escapeHtml(data.advice ?? '')}</p>
    <p class="weather-detail-stats">
      ${stat('温度', `${Math.round(data.low)}~${Math.round(data.high)}°`)}
      ${stat('湿度', data.humidity === undefined ? '—' : `${data.humidity}%`)}
      ${stat('气压', data.pressureHpa === undefined ? '—' : `${data.pressureHpa}hPa`)}
      ${stat('降水', data.precipMm === undefined ? '—' : `${data.precipMm}mm`)}
      ${stat('日出', data.sunrise || '—')}
      ${stat('日落', data.sunset || '—')}
    </p>
    <section>
      <h3>天气状况</h3>
      <div class="weather-detail-hours">
        ${hours
          .map(
            (hour) =>
              `<div><span>${hour.time}</span>${weatherIconHtml(hour.text, 18)}<strong>${hour.temp}°</strong></div>`
          )
          .join('')}
      </div>
    </section>
    <section>
      <h3>7日天气预报</h3>
      <div class="weather-detail-days">
        ${days
          .map(
            (day, index) =>
              `<div><span>${index === 0 ? '今天' : day.weekday}</span><em>${day.date.slice(5)}</em>${weatherIconHtml(day.text, 18)}<small>${day.text}</small><strong>${Math.round(day.high)}°</strong><i>${Math.round(day.low)}°</i></div>`
          )
          .join('')}
      </div>
    </section>
  `
}

export function renderWeatherCityList(
  host: HTMLElement,
  cities: string[],
  current: string,
  snapshots: Map<string, WeatherSnapshot>
): void {
  host.innerHTML = cities
    .map((city) => {
      const known = snapshots.get(city)
      const active = city === current ? ' is-active' : ''
      const temp = known ? `${Math.round(known.temp)}°` : ''
      const text = known?.text ?? ''
      const range =
        known ? `最高${Math.round(known.high)}° 最低${Math.round(known.low)}°` : ''
      return `<button type="button" class="weather-city${active}" data-city="${escapeHtml(city)}">
        <span>${weatherIconHtml(text || '未知', 16)} ${escapeHtml(city)}</span>
        <strong>${temp}</strong>
        <em>${range}</em>
      </button>`
    })
    .join('')
}
