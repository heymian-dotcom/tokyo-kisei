import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server.mjs'
import { add, hkDate } from '../public/plan.js'

test('a live search is pooled, scoped to the correct airport and cached', async (t) => {
  const calls = []
  let release
  const server = createApp((d) => {
    calls.push(d)
    return new Promise((resolve) => {
      release = resolve
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const endpoint = 'http://127.0.0.1:' + server.address().port
  const day = hkDate()
  const query = (ap) =>
    fetch(
      endpoint +
        '/api/search?' +
        new URLSearchParams({ airport: ap, depart: add(day, 2), back: add(day, 4) }),
      { method: 'POST', headers: { 'X-Kisei': '1' } },
    )
  assert.equal((await query('KIX')).status, 400)
  if (day >= '2027-12-27') return
  assert.equal((await query('NRT')).status, 202)
  assert.equal((await query('NRT')).status, 202)
  assert.equal((await query('HND')).status, 429)
  assert.equal(calls.length, 1)
  release([{ price: 2000, airport: 'NRT' }])
  const result = await query('NRT')
  assert.equal(result.status, 200)
  assert.equal((await result.json())[0].airport, 'NRT')
  assert.equal((await query('NRT')).status, 200)
  assert.equal(calls.length, 1)
  assert.equal((await query('HND')).status, 202)
  release([])
  assert.equal(calls.length, 2)
})
