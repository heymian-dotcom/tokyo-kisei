// Rotate the two airports together. Always check a weekend and revisit saved
// journeys so an old cheap result doesn't stay on the board indefinitely.
import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { market, valid, failureCode } from './market.mjs'
import { endpoint } from './agent.mjs'
import { add, hkDate, weekday, validFare, dateKey, combine, key } from '../public/plan.js'

export function targets(rows, now = Date.now()) {
  const today = hkDate(now)
  const round = Math.floor(now / 28800000)
  const shift = (6 - weekday(today) + 7) % 7 || 7
  const sat = add(today, shift + (round % 10) * 7)
  const weekend = sat + '/' + add(sat, 1)
  const updated = new Map()
  for (const row of rows) {
    const pair = dateKey(row)
    updated.set(pair, Math.max(updated.get(pair) || 0, row.observedAt))
  }
  const both = (pair) =>
    ['HND', 'NRT']
      .map((airport) => {
        const [depart, back] = pair.split('/')
        return { airport, depart, back }
      })
      .filter(valid)
  const oldest = [...updated]
    .filter(([p]) => p !== weekend && both(p).length)
    .sort((a, b) => a[1] - b[1])[0]?.[0]
  return [...both(weekend), ...(oldest ? both(oldest) : [])]
}

export async function shared(d) {
  const until = Date.now() + 300000
  while (Date.now() < until) {
    const r = await fetch(endpoint + '/search', {
      method: 'POST',
      headers: { Origin: 'https://heymian-dotcom.github.io', 'Content-Type': 'text/plain' },
      body: JSON.stringify(d),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (r.status === 202 || r.status === 429) {
      await wait(8000)
      continue
    }
    if (!r.ok) return []
    const rows = await r.json()
    return Array.isArray(rows) &&
      rows.every((q) => validFare(q, d) && Math.abs(Date.now() - q.observedAt) < 900000)
      ? rows
      : []
  }
  return []
}
export function merge(previous, updates) {
  if (
    !Array.isArray(previous) ||
    !Array.isArray(updates) ||
    updates.length > 160 ||
    !updates.every((q) => validFare(q) && Math.abs(Date.now() - q.observedAt) <= 3600000)
  )
    throw Error('Invalid result')
  const rows = combine([...previous.filter((q) => validFare(q)), ...updates])
  if (
    !updates.some(
      (q) => rows.includes(q) && !previous.some((p) => key(p) === key(q) && p.observedAt >= q.observedAt),
    )
  )
    return previous
  return rows.sort((a, b) => b.observedAt - a.observedAt).slice(0, 650)
}
if (import.meta.main) {
  const board = process.argv[3] || 'public/fares.json'
  const existing = JSON.parse(readFileSync(board))
  if (process.argv[2] === 'merge') {
    const result = merge(existing, JSON.parse(readFileSync('checked.json')))
    if (result !== existing) writeFileSync(board, JSON.stringify(result, null, 2) + '\n')
  } else {
    const quotes = []
    for (const d of targets(existing)) {
      try {
        const fetched = await shared(d).catch(() => [])
        const rows = fetched.length ? fetched : await market(d)
        quotes.push(...rows)
        console.log(d.airport, d.depart, d.back, rows.length, 'fares')
      } catch (e) {
        console.log(d.airport, failureCode(e))
        if (failureCode(e) === 'challenge') break
      }
    }
    if (!quotes.length) console.log('No new fares. The previous prices and observation times are unchanged.')
    else {
      merge(existing, quotes)
      writeFileSync('checked.json', JSON.stringify(quotes))
    }
  }
}
