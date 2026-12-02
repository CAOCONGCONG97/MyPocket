// 生成托盘和应用图标。每个尺寸都有自己的 SVG，坐标对齐像素网格，再用 resvg 按原尺寸渲染。
// 用法：node scripts/build-icons.mjs [方案]   方案默认 A；同时把三个方案排进对比图。
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const resources = join(root, 'resources')
const svgDir = join(resources, 'icon-svg')
const previewPath = 'C:\\Users\\caocc\\Desktop\\MyPocket-installers\\icon-preview.png'

/** 加深主色，避免 Win11 浅色任务栏/托盘里看起来发白发虚。 */
const MAIN = '#3A5A78'
const WHITE = '#FFFFFF'

/** 每个方案按网格给出图形。16、24 是托盘简化版；32 网格用于 32、64、256。48 单独给。 */
const designs = {
  A: {
    title: '方案 A · 尖底口袋 + 锁孔',
    grids: {
      16: () => `
        <path fill="${MAIN}" d="M1 3Q1 2 2 2H14Q15 2 15 3V10L8 15L1 10Z"/>
        <circle fill="${WHITE}" cx="8" cy="7" r="2"/>
        <rect fill="${WHITE}" x="7" y="8" width="2" height="4"/>`,
      24: () => `
        <path fill="${MAIN}" d="M2 4.5Q2 3 3.5 3H20.5Q22 3 22 4.5V15L12 22L2 15Z"/>
        <circle fill="${WHITE}" cx="12" cy="10.5" r="3"/>
        <path fill="${WHITE}" d="M10.5 12H13.5L14 17H10Z"/>`,
      32: () => `
        <path fill="${MAIN}" d="M4 6Q4 4 6 4H26Q28 4 28 6V19.5Q28 21 26.8 21.9L17.2 28.6Q16 29.4 14.8 28.6L5.2 21.9Q4 21 4 19.5Z"/>
        <rect fill="${WHITE}" x="8" y="8" width="16" height="2.5" rx="1.25"/>
        <circle fill="${WHITE}" cx="16" cy="15.5" r="3"/>
        <path fill="${WHITE}" d="M14.5 17H17.5L18 22.5H14Z"/>`,
      48: () => `
        <path fill="${MAIN}" d="M6 9Q6 6 9 6H39Q42 6 42 9V29Q42 31.2 40.2 32.5L25.8 42.6Q24 43.9 22.2 42.6L7.8 32.5Q6 31.2 6 29Z"/>
        <rect fill="${WHITE}" x="12" y="12" width="24" height="4" rx="2"/>
        <circle fill="${WHITE}" cx="24" cy="23" r="4.5"/>
        <path fill="${WHITE}" d="M22 25H26L27 33H21Z"/>`
    }
  },
  B: {
    title: '方案 B · 翻盖口袋 + 锁扣',
    grids: {
      16: () => `
        <clipPath id="b"><rect x="2" y="5" width="12" height="10" rx="2"/></clipPath>
        <rect fill="${MAIN}" x="2" y="5" width="12" height="10" rx="2"/>
        <path clip-path="url(#b)" fill="none" stroke="${WHITE}" stroke-width="2" d="M1 7L8 10.5L15 7"/>
        <path fill="${MAIN}" d="M1 3Q1 1 3 1H13Q15 1 15 3V6.5L8 10L1 6.5Z"/>
        <rect fill="${WHITE}" x="7" y="4" width="2" height="2"/>`,
      24: () => `
        <clipPath id="b"><rect x="3" y="8" width="18" height="14" rx="3"/></clipPath>
        <rect fill="${MAIN}" x="3" y="8" width="18" height="14" rx="3"/>
        <path clip-path="url(#b)" fill="none" stroke="${WHITE}" stroke-width="2.5" d="M2 10L12 15L22 10"/>
        <path fill="${MAIN}" d="M2 5Q2 2 5 2H19Q22 2 22 5V9.5L12 14.5L2 9.5Z"/>
        <circle fill="${WHITE}" cx="12" cy="7.5" r="2"/>`,
      32: () => `
        <clipPath id="b"><rect x="5" y="10" width="22" height="18" rx="4"/></clipPath>
        <rect fill="${MAIN}" x="5" y="10" width="22" height="18" rx="4"/>
        <path clip-path="url(#b)" fill="none" stroke="${WHITE}" stroke-width="3" d="M3 13L16 19.5L29 13"/>
        <path fill="${MAIN}" d="M4 7.5Q4 4 7.5 4H24.5Q28 4 28 7.5V12.5L16 18.5L4 12.5Z"/>
        <circle fill="${WHITE}" cx="16" cy="10.5" r="2.5"/>`,
      48: () => `
        <clipPath id="b"><rect x="8" y="15" width="32" height="27" rx="6"/></clipPath>
        <rect fill="${MAIN}" x="8" y="15" width="32" height="27" rx="6"/>
        <path clip-path="url(#b)" fill="none" stroke="${WHITE}" stroke-width="4" d="M5 19L24 28.5L43 19"/>
        <path fill="${MAIN}" d="M6 11Q6 6 11 6H37Q42 6 42 11V18.5L24 27.5L6 18.5Z"/>
        <circle fill="${WHITE}" cx="24" cy="15.5" r="3.5"/>`
    }
  },
  C: {
    title: '方案 C · 白底描边口袋 + 锁孔',
    grids: {
      16: () => `
        <path fill="${WHITE}" stroke="${MAIN}" stroke-width="2" stroke-linejoin="round" d="M2 2H14V9.5Q14 14 9.5 14H6.5Q2 14 2 9.5Z"/>
        <rect fill="${MAIN}" x="2" y="1" width="12" height="3"/>
        <circle fill="${MAIN}" cx="8" cy="8" r="1.5"/>
        <rect fill="${MAIN}" x="7" y="8" width="2" height="3"/>`,
      24: () => `
        <path fill="${WHITE}" stroke="${MAIN}" stroke-width="2.5" stroke-linejoin="round" d="M3.25 3.25H20.75V14Q20.75 20.75 14 20.75H10Q3.25 20.75 3.25 14Z"/>
        <rect fill="${MAIN}" x="2" y="2" width="20" height="4"/>
        <circle fill="${MAIN}" cx="12" cy="11.5" r="2.25"/>
        <path fill="${MAIN}" d="M11 12H13L13.5 16H10.5Z"/>`,
      32: () => `
        <path fill="${WHITE}" stroke="${MAIN}" stroke-width="3" stroke-linejoin="round" d="M5.5 5.5H26.5V19Q26.5 27 18.5 27H13.5Q5.5 27 5.5 19Z"/>
        <rect fill="${MAIN}" x="4" y="4" width="24" height="5" rx="1"/>
        <circle fill="${MAIN}" cx="16" cy="15" r="3"/>
        <path fill="${MAIN}" d="M14.5 16H17.5L18 21.5H14Z"/>`,
      48: () => `
        <path fill="${WHITE}" stroke="${MAIN}" stroke-width="4.5" stroke-linejoin="round" d="M8.25 8.25H39.75V28.5Q39.75 40.25 28 40.25H20Q8.25 40.25 8.25 28.5Z"/>
        <rect fill="${MAIN}" x="6" y="6" width="36" height="7.5" rx="1.5"/>
        <circle fill="${MAIN}" cx="24" cy="22.5" r="4.5"/>
        <path fill="${MAIN}" d="M22 24H26L27 32H21Z"/>`
    }
  }
}

const SIZES = [16, 24, 32, 48, 64, 256]

function gridFor(size) {
  if (size === 16 || size === 24 || size === 48) return size
  return 32
}

function svgFor(design, size) {
  const grid = gridFor(size)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${grid} ${grid}">${design.grids[grid]()}\n</svg>\n`
}

function render(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: false } }).render().asPng()
}

function buildIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + images.length * 16
  const entries = images.map(({ size, png }) => {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0)
    entry.writeUInt8(size >= 256 ? 0 : size, 1)
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += png.length
    return entry
  })
  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)])
}

function dataUri(png) {
  return `data:image/png;base64,${png.toString('base64')}`
}

function buildPreview(rendered, chosen) {
  const rowH = 330
  const width = 1320
  const height = 70 + rowH * Object.keys(rendered).length
  const parts = []
  parts.push(`<rect width="${width}" height="${height}" fill="#E9EDF1"/>`)
  parts.push(
    `<text x="24" y="42" font-family="Microsoft YaHei" font-size="22" fill="#1F2A36">私人口袋 图标方案对比（已选用 ${chosen}）· 小图为原始像素，放大图为 8 倍最近邻</text>`
  )
  let y = 70
  for (const [key, { title, pngs }] of Object.entries(rendered)) {
    const picked = key === chosen
    parts.push(
      `<rect x="12" y="${y}" width="${width - 24}" height="${rowH - 14}" rx="10" fill="#FFFFFF" stroke="${picked ? '#2E7D32' : '#C9D2DB'}" stroke-width="${picked ? 4 : 1}"/>`
    )
    parts.push(
      `<text x="32" y="${y + 34}" font-family="Microsoft YaHei" font-size="20" fill="#1F2A36">${title}${picked ? '  ✔ 选用' : ''}</text>`
    )
    parts.push(`<image x="32" y="${y + 52}" width="256" height="256" href="${dataUri(pngs[256])}"/>`)

    const strips = [
      { bg: '#F3F3F3', label: '浅色任务栏', fg: '#333333' },
      { bg: '#1C1C1C', label: '深色任务栏', fg: '#DDDDDD' }
    ]
    strips.forEach((strip, index) => {
      const sx = 312
      const sy = y + 52 + index * 64
      parts.push(`<rect x="${sx}" y="${sy}" width="330" height="56" rx="6" fill="${strip.bg}"/>`)
      parts.push(`<text x="${sx + 10}" y="${sy + 34}" font-family="Microsoft YaHei" font-size="13" fill="${strip.fg}">${strip.label}</text>`)
      let ix = sx + 96
      for (const size of [16, 24, 32, 48]) {
        parts.push(`<image x="${ix}" y="${sy + (56 - size) / 2}" width="${size}" height="${size}" href="${dataUri(pngs[size])}"/>`)
        ix += size + 14
      }
    })
    parts.push(`<text x="312" y="${y + 200}" font-family="Microsoft YaHei" font-size="13" fill="#55606B">原始尺寸 16 / 24 / 32 / 48 px</text>`)
    parts.push(`<image x="312" y="${y + 216}" width="64" height="64" href="${dataUri(pngs[64])}"/>`)
    parts.push(`<text x="386" y="${y + 254}" font-family="Microsoft YaHei" font-size="13" fill="#55606B">64 px</text>`)

    const zooms = [
      { size: 16, scale: 8, bg: '#F3F3F3', label: '16 px ×8 浅色' },
      { size: 16, scale: 8, bg: '#1C1C1C', label: '16 px ×8 深色' },
      { size: 24, scale: 6, bg: '#F3F3F3', label: '24 px ×6 浅色' },
      { size: 24, scale: 6, bg: '#1C1C1C', label: '24 px ×6 深色' }
    ]
    let mx = 674
    for (const zoom of zooms) {
      const box = zoom.size * zoom.scale
      const top = y + 58
      parts.push(`<rect x="${mx - 6}" y="${top - 6}" width="${box + 12}" height="${box + 12}" rx="6" fill="${zoom.bg}"/>`)
      parts.push(
        `<image x="${mx}" y="${top}" width="${box}" height="${box}" image-rendering="optimizeSpeed" href="${dataUri(pngs[zoom.size])}"/>`
      )
      parts.push(`<text x="${mx}" y="${top + 178}" font-family="Microsoft YaHei" font-size="13" fill="#55606B">${zoom.label}</text>`)
      mx += box + 24
    }
    y += rowH
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('\n')}</svg>`
  return new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'Microsoft YaHei' } }).render().asPng()
}

const chosen = (process.argv[2] ?? 'A').toUpperCase()
if (!designs[chosen]) {
  throw new Error(`unknown design ${chosen}`)
}

const rendered = {}
for (const [key, design] of Object.entries(designs)) {
  const pngs = {}
  for (const size of SIZES) {
    pngs[size] = render(svgFor(design, size), size)
  }
  rendered[key] = { title: design.title, pngs }
}

mkdirSync(svgDir, { recursive: true })
const pick = rendered[chosen].pngs
for (const grid of [16, 24, 32, 48]) {
  writeFileSync(join(svgDir, `icon-${grid}.svg`), svgFor(designs[chosen], grid))
}
for (const size of [16, 24, 32, 48, 256]) {
  writeFileSync(join(resources, `icon-${size}.png`), pick[size])
}
writeFileSync(join(resources, 'icon.png'), pick[256])
writeFileSync(join(resources, 'tray-16.png'), pick[16])
writeFileSync(join(resources, 'tray-24.png'), pick[24])
writeFileSync(join(resources, 'tray.png'), pick[32])
writeFileSync(
  join(resources, 'icon.ico'),
  buildIco([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: pick[size] })))
)

mkdirSync(dirname(previewPath), { recursive: true })
writeFileSync(previewPath, buildPreview(rendered, chosen))
console.log(`[icons] design ${chosen} written to resources/, preview at ${previewPath}`)
