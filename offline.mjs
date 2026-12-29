// Assemble a self-contained file without browser fetches or a local web server.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
const root = new URL('public/', import.meta.url)
const file = (p) => readFileSync(new URL(p, root))
const read = (p) => file(p).toString('utf8')
const data = (p) =>
  'data:image/' +
  (p.endsWith('svg') ? 'svg+xml' : p.endsWith('webp') ? 'webp' : 'png') +
  ';base64,' +
  file(p).toString('base64')
const css = read('style.css').replaceAll(
  /url\(["']?tokyo\.webp["']?\)/g,
  () => `url("${data('tokyo.webp')}")`,
)
const icons = Object.fromEntries(
  readdirSync(new URL('air/', root)).map((n) => [n.split('.')[0], data('air/' + n)]),
)
const json = JSON.stringify(JSON.parse(read('fares.json'))).replaceAll('<', '\\u003c')
const plan = read('plan.js').replace(/^export /gm, '')
const app = read('app.js')
  .replace(/^import\s*\{[^}]+\}\s*from\s*['"]\.\/plan\.js['"];?/, '')
  .replace('air/${op}.png', '${images[op]}')
if (app.includes('import {') || app.includes('air/${op}')) throw Error('Unexpected source format')
const script = `"use strict";window.KISEI_OFFLINE=${json};const images=${JSON.stringify(icons)};\n${plan}\n${app}`
const html = read('index.html')
  .replaceAll('icon.svg', () => data('icon.svg'))
  .replace(/<link rel="stylesheet" href="style\.css"\s*\/?>/, () => '<style>' + css + '</style>')
  .replace('<script src="calendar.js"></script>', () => '<script>' + read('calendar.js') + '</script>')
  .replace('<script type="module" src="app.js"></script>', () => '<script>' + script + '</script>')
  .replace('航空券を探す', '記録を検索')
if (!html.includes('window.KISEI_OFFLINE=') || !html.includes('<style>'))
  throw Error('Missing offline resources')
mkdirSync('dist', { recursive: true })
writeFileSync('dist/tokyo-kisei.html', html)
