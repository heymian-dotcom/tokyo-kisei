// The independent browser is a fallback when public runners get no prices.
// Read only the published board. Never push from the app or give it GitHub credentials.
import { setTimeout as wait } from 'node:timers/promises'
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { combine, validFare } from '../public/plan.js'
import { targets, shared } from './scheduled.mjs'

const archive = new URL('../.cache/automatic.json', import.meta.url)
const published = 'https://heymian-dotcom.github.io/tokyo-kisei/fares.json'
export async function automaticRows(now = Date.now()) {
  try {
    const rows = JSON.parse(await readFile(archive))
    return rows.filter((q) => validFare(q) && now - q.observedAt < 86400000 && q.observedAt <= now)
  } catch {
    return []
  }
}

// Give the scheduled GitHub run 30 minutes before checking for missing results.
// Catch up on wake within the following two hours, once per slot.
export function slot(now) {
  const time = new Date(now)
  const start = time.setUTCHours(0, 0, 0, 0)
  return [0, 6, 12].map((h) => start + (h * 60 + 47) * 60000).find((t) => now >= t && now - t < 7200000)
}

async function viaLocalApp(d, port) {
  const url = 'http://127.0.0.1:' + port + '/api/search?' + new URLSearchParams(d)
  for (let attempt = 0; attempt < 75; attempt++) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'X-Kisei': '1' },
      signal: AbortSignal.timeout(10000),
    })
    if (r.status === 202 || r.status === 429) {
      await wait(4000)
      continue
    }
    if (!r.ok) return []
    return r.json()
  }
  return []
}

export async function backfill(port, useService, slotTime) {
  const remote = await fetch(published, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
    .then((r) => r.json())
    .catch(() => [])
  const stored = JSON.parse(await readFile(new URL('../public/fares.json', import.meta.url)))
  let archiveRows = await automaticRows()
  const known = combine([
    ...stored,
    ...(Array.isArray(remote) ? remote.filter((q) => validFare(q)) : []),
    ...archiveRows,
  ])
  const recent = (q) => q.observedAt >= slotTime - 1800000
  if (['HND', 'NRT'].every((ap) => known.some((q) => q.airport === ap && recent(q)))) return
  for (const d of targets(known, slotTime - 1800000)) {
    if (known.some((q) => validFare(q, d) && recent(q))) continue
    const rows = await (useService ? shared(d) : viaLocalApp(d, port)).catch(() => [])
    if (!rows.length || !rows.every((q) => validFare(q, d) && Math.abs(Date.now() - q.observedAt) < 900000))
      continue
    archiveRows = combine([...archiveRows, ...rows]).slice(-500)
    await mkdir(new URL('.', archive), { recursive: true, mode: 0o700 })
    const tmp = new URL('automatic.tmp', archive)
    await writeFile(tmp, JSON.stringify(archiveRows))
    await rename(tmp, archive)
  }
}
export function schedule(port, useService) {
  let last,
    active = false
  async function tick() {
    const due = slot(Date.now())
    if (!due || due === last || active) return
    last = due
    active = true
    try {
      await backfill(port, useService, due)
    } catch {
      console.log('Scheduled check unavailable. Keeping previous observations.')
    } finally {
      active = false
    }
  }
  setInterval(tick, 60000).unref()
  tick()
}
