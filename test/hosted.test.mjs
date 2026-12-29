import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import data from '../public/fares.json' with { type: 'json' }

test('Pages polls both airports, updates automatically and never leaves the app', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 375, height: 890 } })
  const origin = 'https://heymian-dotcom.github.io'
  const url = origin + '/tokyo-kisei/'
  const errors = [],
    requests = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.install({ time: new Date('2026-12-29T12:00:00Z') })
  await p.route(url + '**', (route) => {
    const path = route.request().url().slice(url.length) || 'index.html'
    return route.fulfill({ path: new URL('../public/' + path, import.meta.url).pathname })
  })
  await p.route('https://kisei-live.naoiyuki.chatgpt.site/**', async (route) => {
    const req = route.request()
    const headers = { 'Access-Control-Allow-Origin': origin }
    if (req.url().endsWith('/recent')) return route.fulfill({ headers, json: [] })
    if (req.method() !== 'POST') return route.abort()
    const d = JSON.parse(req.postData())
    requests.push(d)
    const quote = data.find(
      (q) => q.airport === d.airport && q.legs[0].date === d.depart && q.legs[1].date === d.back,
    )
    if (!quote) return route.fulfill({ headers, status: 503, json: { error: 'offline' } })
    return route.fulfill({
      headers,
      json: [
        {
          source: 'Skyscanner',
          airport: d.airport,
          legs: quote.legs,
          price: d.airport === 'HND' ? 1601 : 1602,
          observedAt: Date.parse('2026-12-29T12:01:00Z'),
        },
      ],
    })
  })
  p.setDefaultTimeout(12000)
  await p.goto(url)
  await p.waitForFunction(
    () =>
      document.querySelector('#status').textContent.includes('成田') &&
      !document.querySelector('#live').disabled,
  )
  await p.click('#dates')
  await p.click('[data-dates="2027-03-05/2027-03-09"]')
  await p.waitForFunction(
    () =>
      document.querySelector('#status').textContent.includes('成田 1件を取得') &&
      !document.querySelector('#live').disabled,
  )
  assert.equal(p.url(), url)
  assert.equal(await p.locator('a[href*="skyscanner"]').count(), 0)
  assert.equal(await p.locator('.pick').count(), 2)
  assert.equal(await p.inputValue('#currency'), 'JPY')
  const yen = await p.locator('.pick .price').allTextContents()
  assert.deepEqual(
    yen,
    [1601, 1602].map((v) => Math.round(v * 20.739).toLocaleString('ja-JP') + '円'),
  )
  assert.match(await p.innerText('#picks'), /1,601/)
  assert.match(await p.innerText('#picks'), /1,602/)
  const count = requests.length
  // The previous round already shows a success message. Wait for both new
  // requests before using that message to check completion.
  const next = ['HND', 'NRT'].map((airport) =>
    p.waitForRequest(
      (req) => req.url().endsWith('/search') && JSON.parse(req.postData()).airport === airport,
    ),
  )
  await p.clock.fastForward(320000)
  await Promise.all(next)
  await p.waitForFunction(
    () =>
      document.querySelector('#status').textContent.includes('羽田 1件を取得') &&
      !document.querySelector('#live').disabled,
  )
  assert.ok(requests.length >= count + 2)
  assert.deepEqual(
    requests
      .slice(-2)
      .map((q) => q.airport)
      .sort(),
    ['HND', 'NRT'],
  )
  assert.ok(requests.every((q) => Object.keys(q).sort().join() === 'airport,back,depart'))
  assert.deepEqual(errors, [])
})
