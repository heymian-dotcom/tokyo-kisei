import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import '../offline.mjs'

test('the single file works without network access or a hosted origin', async (t) => {
  const html = await readFile(new URL('../dist/tokyo-kisei.html', import.meta.url), 'utf8')
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  })
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 375, height: 820 }, offline: true })
  await p.clock.setFixedTime(new Date('2026-12-29T12:00:00Z'))
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.setContent(html)
  assert.equal(await p.locator('.pick').count(), 3)
  assert.ok(
    await p.evaluate(() =>
      getComputedStyle(document.querySelector('.hero')).backgroundImage.includes('data:image/webp'),
    ),
  )
  assert.ok(
    await p.evaluate(() => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0)),
  )
  await p.click('#dates')
  await p.click('[data-dates="2027-03-05/2027-03-09"]')
  assert.equal(await p.locator('.pick').count(), 2)
  const prices = await p.locator('.pick .price').allInnerTexts()
  assert.equal(await p.inputValue('#currency'), 'JPY')
  assert.ok(prices.every((s) => s.endsWith('円')))
  const amounts = prices.map((s) => Number(s.replace(/[^0-9.]/g, '')))
  const difference = Math.abs(amounts[0] - amounts[1])
  const insight = await p.innerText('#range')
  assert.ok(
    difference ? insight.includes(difference.toLocaleString('ja-JP') + '円') : insight.includes('同じ料金'),
  )
  await p.click('#finder .primary')
  assert.equal(await p.locator('#status a').count(), 0)
  await p.locator('.pick [data-detail]').first().click()
  await p.click('#copyTrip')
  assert.match(await p.inputValue('#shareText'), /香港 ⇄ 東京/)
  assert.match(await p.inputValue('#shareText'), /大人1名 約[\d,]+円（HK\$/)
  assert.doesNotMatch(await p.inputValue('#shareText'), /勤務|有給|出社/)
  assert.deepEqual(errors, [])
})
