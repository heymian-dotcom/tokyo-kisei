import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { combine } from './public/plan.js'
import { automaticRows, schedule } from './collector/backfill.mjs'
import { market, valid, failureCode } from './collector/market.mjs'

const mime = {
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  json: 'application/json',
  webp: 'image/webp',
  png: 'image/png',
  svg: 'image/svg+xml',
}
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

// A short polling response keeps long-running public searches independent of HTTP timeouts.
// One route at a time. Visitors checking the same dates share a public result.
export function createApp(lookup = market) {
  const cache = new Map()
  let progress,
    active,
    pausedUntil = 0
  function search(params, res) {
    const d = Object.fromEntries(['airport', 'depart', 'back'].map((k) => [k, params.get(k)]))
    if (!valid(d)) return send(res, 400, { error: 'dates' })
    const key = JSON.stringify(d)
    const now = Date.now()
    for (const [k, r] of cache) if (r.until <= now) cache.delete(k)
    if (cache.has(key)) {
      const { status, body } = cache.get(key)
      return send(res, status, body)
    }
    if (pausedUntil > now) return send(res, 503, { error: 'unavailable' })
    if (active && active !== key) return send(res, 429, { error: 'busy' })
    if (!active) {
      active = key
      progress = []
      Promise.resolve()
        .then(() =>
          lookup(d, (rows) => {
            progress = rows
          }),
        )
        .then((rows) => {
          cache.set(key, { status: 200, until: Date.now() + (rows.length ? 300000 : 30000), body: rows })
        })
        .catch((e) => {
          const reason = failureCode(e)
          if (reason === 'challenge') pausedUntil = Date.now() + 900000
          cache.set(key, { status: 503, until: Date.now() + 30000, body: { error: 'unavailable', reason } })
        })
        .finally(() => {
          active = null
        })
    }
    return send(res, 202, { status: 'searching', rows: progress })
  }
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      if (req.method === 'POST' && url.pathname === '/api/search' && req.headers['x-kisei'] === '1')
        return search(url.searchParams, res)
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        !/^\/(air\/)?[\w-]+\.(html|json|js|css|png|webp|svg)$/.test(path)
      )
        return send(res, 404, { error: 'missing' })
      const file = await readFile(new URL('./public' + path, import.meta.url))
      if (path === '/fares.json' && process.env.KISEI_BACKFILL === '1')
        return send(res, 200, combine([...JSON.parse(file), ...(await automaticRows())]))
      res.writeHead(200, {
        'Content-Type': mime[path.split('.').at(-1)],
        'Cache-Control': path.endsWith('.png') ? 'public, max-age=86400' : 'no-cache',
      })
      res.end(file)
    } catch {
      send(res, 404, { error: 'missing' })
    }
  })
}
export const server = createApp()
if (import.meta.main) {
  const port = Number(process.env.PORT || 3000)
  server.listen(port, '0.0.0.0')
  if (process.env.KISEI_BACKFILL === '1') schedule(port, process.env.KISEI_AGENT === '1')
  if (process.env.KISEI_AGENT === '1') {
    const { serve } = await import('./collector/agent.mjs')
    await serve()
  }
}
