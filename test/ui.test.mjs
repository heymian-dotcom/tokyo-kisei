import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { server } from '../server.mjs'

test('Japanese planner on phone and desktop', async (t) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
  t.after(() => b.close())
  const errors = []
  const p = await b.newPage({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo' })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(9000)
  await p.clock.setFixedTime(new Date('2026-12-29T10:30:00Z'))
  await p.goto(url)
  await p.waitForSelector('.pick')
  assert.equal(await p.inputValue('#currency'), 'JPY')
  assert.equal(await p.locator('#currency option:checked').innerText(), '日本円')
  const click = (s) => p.locator(s).first().click()
  const content = (s) => p.locator(s).first().innerText()
  for (const width of [320, 375, 390, 430, 540, 768, 820, 950, 1024, 1280, 1440, 1920]) {
    await p.setViewportSize({ width, height: 900 })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
  }
  await p.setViewportSize({ width: 390, height: 840 })
  assert.equal(await p.locator('.pick').count(), 3)
  for (const state of ['yes', 'no']) {
    await click('[data-bag="' + state + '"]')
    assert.ok(await p.locator('.row').count())
    const labels = await p
      .locator('.row .bag:first-child')
      .evaluateAll((els) => els.map((el) => el.className))
    assert.ok(labels.every((c) => c === 'bag ' + state))
  }
  await click('[data-bag=""]')
  await click('.pick .fav')
  await p.reload()
  await click('#saved')
  assert.equal(await p.locator('.row').count(), 1)
  await click('#saved')
  await click('.pick [data-detail]')
  assert.match(await content('#panel'), /香港での勤務時間/)
  assert.match(await content('#panel'), /運賃に含まれる手荷物/)
  assert.equal(await p.locator('a[href*="skyscanner"]').count(), 0)
  await click('#editWork')
  await p.fill('[name="end"]', '08:00')
  await click('#settings .primary')
  assert.match(await content('#error'), /終業/)
  await p.fill('[name="end"]', '17:00')
  await click('#settings .primary')
  await click('#work')
  assert.equal(await p.inputValue('[name="end"]'), '17:00')
  await click('#close')
  await click('#budget')
  await p.fill('[name="rate"]', '20')
  await p.fill('[name="people"]', '2')
  await p.fill('[name="nrt"]', '3000')
  await click('#settings .primary')
  await p.selectOption('#currency', 'JPY')
  assert.match(await content('.pick .price'), /円$/)
  await click('#filters')
  assert.match(await content('#settings'), /合計金額の上限（円）/)
  await p.fill('[name="budget"]', '100000')
  await click('#settings .primary')
  const count = await content('#resultTitle')
  await p.selectOption('#currency', 'HKD')
  assert.equal(await content('#resultTitle'), count)
  await click('#filters')
  assert.equal(await p.inputValue('[name="budget"]'), '5000')
  await click('#restore')
  await click('#settings .primary')
  assert.match(await content('.pick .price'), /HK\$/)
  await p.selectOption('#airport', 'NRT')
  assert.equal(
    await p.locator('.row .airport').evaluateAll((els) => els.every((e) => e.innerText.includes('NRT'))),
    true,
  )
  await p.selectOption('#leave', '0')
  assert.equal(
    await p.locator('.row .paid b').evaluateAll((els) => els.every((e) => e.innerText === '0')),
    true,
  )
  await p.selectOption('#leave', '99')
  await p.selectOption('#airport', '')
  const requested = []
  await p.route('**/api/search?*', async (route) => {
    requested.push(new URL(route.request().url()).searchParams.get('airport'))
    await route.fulfill({ status: 503, json: { error: 'unavailable' } })
  })
  await click('#dates')
  await click('[data-dates="2027-03-05/2027-03-09"]')
  assert.equal(await content('#pickTitle'), '空港別の最安値')
  assert.equal(await p.locator('.pick').count(), 2)
  await p.waitForFunction(() => document.querySelector('#status').innerText.includes('成田は更新できません'))
  assert.deepEqual(requested, ['HND', 'NRT'])
  assert.equal(await p.locator('#status a').count(), 0)
  await p.unroute('**/api/search?*')
  let attempts = 0
  const original = await (await p.request.get(url + '/fares.json')).json()
  const example = original.find((q) => q.airport === 'NRT' && q.legs[0].date === '2027-03-05')
  await p.route('**/api/search?*', async (route) => {
    attempts++
    if (attempts === 1) return route.fulfill({ status: 202, json: { status: 'searching' } })
    await route.fulfill({
      status: 200,
      json: [
        {
          legs: example.legs,
          airport: 'NRT',
          source: 'Skyscanner',
          observedAt: example.observedAt + 86400000,
          price: 1333,
        },
      ],
    })
  })
  await p.selectOption('#airport', 'NRT')
  await p.waitForFunction(() => document.querySelector('#status').innerText.includes('成田 1件を取得'))
  assert.equal(attempts, 2)
  assert.match(await content('.rowprice .price'), /2,966/)
  await click('#dates')
  await click('#any')
  await p.selectOption('#airport', '')
  await p.selectOption('#sort', 'fewest')
  await p.locator('[data-compare]').nth(0).check()
  await p.locator('[data-compare]').nth(1).check()
  await click('#comparison')
  assert.equal(await p.locator('.compare>div').count(), 2)
  await click('#close')
  await click('#clear')
  await click('#filters')
  await p.fill('[name="budget"]', '1')
  await click('#settings .primary')
  assert.equal(await p.locator('.empty').count(), 1)
  await click('#reset')
  await click('#manual')
  await p.selectOption('#manualForm [name="airport"]', 'NRT')
  for (const [name, value] of Object.entries({
    price: '1234',
    depart: '2027-02-06',
    back: '2027-02-09',
    a: '13:00',
    b: '18:05',
    c: '16:55',
    d: '21:20',
  }))
    await p.fill('#manualForm [name="' + name + '"]', value)
  await p.selectOption('#manualForm [name="checked"]', 'yes')
  await p.selectOption('#manualForm [name="cabin"]', 'no')
  await click('#manualForm .primary')
  assert.match(await content('.details'), /往復とも あり/)
  assert.match(await content('.details'), /往復とも なし/)
  assert.match(await content('.details .price'), /2,768/)
  assert.equal(await content('.details .paid b'), '0')
  await click('#remove')
  assert.equal(await p.evaluate(() => JSON.parse(localStorage['kisei-custom']).length), 0)
  await p.reload()
  await p.waitForSelector('.pick')
  assert.equal(await p.inputValue('#currency'), 'HKD')
  await p.selectOption('#currency', 'JPY')
  await click('#manual')
  assert.match(await content('#manualForm'), /往復税込運賃（円）/)
  await click('#close')
  assert.deepEqual(errors, [])
})
