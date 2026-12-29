import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sign, generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { add, hkDate } from '../public/plan.js'

test('the shared lookup service accepts only trusted prices and coalesces duplicate requests', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
  const code = readFileSync(new URL('../service/worker.mjs', import.meta.url), 'utf8').replace(
    /^const publicKey = '[^']+'/,
    "const publicKey = '" + raw + "'",
  )
  const { default: worker } = await import(
    'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
  )
  let stored,
    version = 0
  const env = {
    BUCKET: {
      async get() {
        if (!stored) return null
        const text = stored
        return { etag: version, json: () => JSON.parse(text) }
      },
      async put(k, s, opt) {
        if (stored && opt.onlyIf.etagMatches !== version) return null
        stored = s
        return { etag: ++version }
      },
    },
  }
  const origin = 'https://heymian-dotcom.github.io'
  const call = async (path, msg, signed = false) => {
    const body = msg ? JSON.stringify(msg) : undefined
    const headers = { Origin: origin }
    if (signed) headers['X-Signature'] = sign(null, Buffer.from(body), privateKey).toString('base64')
    const r = await worker.fetch(
      new Request('https://example.com' + path, { method: body ? 'POST' : 'GET', headers, body }),
      env,
    )
    assert.equal(r.headers.get('access-control-allow-origin'), origin)
    return { status: r.status, result: await r.json() }
  }
  const agent = (action, x = {}) => call('/agent', { action, at: Date.now(), ...x }, true)
  const d = { airport: 'NRT', depart: add(hkDate(), 7), back: add(hkDate(), 10) }
  if (d.back >= '2027-12-31') return
  assert.equal((await call('/agent', { action: 'take', at: Date.now() })).status, 403)
  assert.equal((await agent('take', { at: Date.now() - 65000 })).status, 403)
  assert.equal((await call('/search', d)).status, 503)
  assert.equal((await agent('take')).status, 200)
  assert.equal((await call('/search', { ...d, airport: 'KIX' })).status, 400)
  assert.equal((await call('/search', { ...d, start: '09:00' })).status, 400)
  const calls = await Promise.all([call('/search', d), call('/search', d)])
  assert.ok(calls.every((x) => x.status === 202))
  const j = (await agent('take')).result
  assert.ok(j.token)
  assert.deepEqual((await agent('take')).result, {})
  const rows = [
    {
      airport: 'NRT',
      price: 2100,
      source: 'Skyscanner',
      observedAt: Date.now(),
      legs: [
        { op: 'UO', number: 'UO650', date: d.depart, arrive: d.depart, dep: '14:00', arr: '19:05' },
        { op: 'UO', number: 'UO871', date: d.back, arrive: d.back, dep: '16:55', arr: '21:20' },
      ],
    },
  ]
  assert.equal((await agent('progress', { ...j, rows })).status, 200)
  const poll = await call('/search', d)
  assert.deepEqual(poll.result.rows, rows)
  assert.equal(poll.result.token, undefined)
  assert.equal((await agent('finish', { ...j, rows: [{ ...rows[0], airport: 'HND' }] })).status, 400)
  assert.equal((await agent('finish', { ...j, rows })).status, 200)
  assert.deepEqual((await call('/search', d)).result, rows)
  assert.deepEqual((await call('/recent')).result, rows)
  assert.equal((await agent('finish', { ...j, rows })).status, 409)
})
