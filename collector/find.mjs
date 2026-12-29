// Only interact with public flight results and the displayed price summary.
// An ephemeral browser context is closed after the batch. No passenger or payment step.
import { existsSync } from 'node:fs'
import {
  cards,
  blocked,
  calendarDate,
  compact,
  itinerary,
  isPair,
  makeLeg,
  sellerData,
  sellerRow,
  skyURL,
  tables,
} from './browser.ts'
import { code } from './operator.ts'
import { sameLeg, localDay } from './segments.ts'
export async function launch() {
  const { chromium } = await import('playwright-core')
  const executablePath =
    process.env.CHROMIUM_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)
  return chromium.launch({
    executablePath,
    env: process.env.FLIGHT_BROWSER_HOME
      ? { ...process.env, HOME: process.env.FLIGHT_BROWSER_HOME }
      : process.env,
    // A hosted preview may require an explicit outbound proxy for Chromium.
    proxy: process.env.FLIGHT_BROWSER_PROXY ? { server: process.env.FLIGHT_BROWSER_PROXY } : undefined,
    headless: true,
    args: ['--blink-settings=imagesEnabled=false'],
    timeout: 25000,
  })
}
class Missing extends Error {
  constructor(reason) {
    super(reason)
    this.reason = reason
  }
}
const fail = (reason = 'incomplete') => {
  throw new Missing(reason)
}
export const reason = (e) => (e instanceof Missing ? e.reason : 'unavailable')
export function failureCode(e) {
  if (e instanceof Missing) return e.reason
  if (e?.name === 'TimeoutError') return 'timeout'
  const code = e?.message?.match(/net::(ERR_[A-Z_]{2,54})/)
  return code?.[1] || 'unavailable'
}
const visible = async (page) => {
  const s = compact(await page.locator('body').innerText({ timeout: 24000 }))
  if (blocked(s)) fail('challenge')
  return s
}
const host = (p, h) => {
  let u
  try {
    u = new URL(p.url())
  } catch {
    return false
  }
  return u.protocol === 'https:' && (u.hostname === h || u.hostname === 'www.' + h)
}
async function open(p, url, h) {
  for (let i = 0; i < 2; i++) {
    const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 47000 })
    if ([401, 403, 429, 432].includes(r?.status())) fail('challenge')
    if (!host(p, h)) fail('unavailable')
    if (r?.ok()) return
    if (![502, 503, 504].includes(r?.status()) || i > 0 || r.headers()['retry-after']) fail('unavailable')
    if (blocked(await p.locator('body').innerText({ timeout: 3500 }))) fail('challenge')
    await p.waitForTimeout(12500)
  }
  fail('unavailable')
}
// Diagnostics deliberately contain only fixed category names and counts.
// Never put supplier content, URLs, account data or browser state in logs.
export function readiness(text, d) {
  const flags = {
    airports: text.includes('Hong Kong (HKG) - Tokyo (' + d.airport + ')'),
    economy: text.includes('1 adult, Economy'),
    dates: text.includes('Departure date'),
    sorted: /results sorted by Cheapest/i.test(text),
    loaded: !/Loading results|Checking \d+ of \d+ providers/i.test(text),
    currency: text.includes('HK$'),
    taxes: /Prices include taxes and charges/i.test(text),
    direct: /Direct flight taking/i.test(text),
    consent: /accept essential only/i.test(text),
    error: /something went wrong|unable to load|couldn.t connect|please try again/i.test(text),
    verify: blocked(text),
    script: /enable javascript|javascript is disabled/i.test(text),
  }
  return (
    Object.entries(flags)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .join(',') +
    ' cards=' +
    (text.match(/Flight option \d+:/gi) || []).length +
    ' characters=' +
    text.length
  )
}
// A settled result is the first source of dates, not of sale totals.
export async function search(page, d, returning = false, checked = false) {
  if (!returning) await open(page, skyURL(d), 'skyscanner.com.hk')
  const start = Date.now()
  let sorted = false,
    consented = false,
    before = '',
    stableSince = 0,
    diagnostic = ''
  while (Date.now() - start < (checked ? 27000 : returning ? 14500 : 55000)) {
    await page.waitForTimeout(450)
    const s = await visible(page)
    if (!host(page, 'skyscanner.com.hk')) fail('unavailable')
    if (process.env.GITHUB_ACTIONS) diagnostic = readiness(s, d)
    if (!consented) {
      const essential = page
        .getByText('Accept essential only', { exact: true })
        .filter({ visible: true })
        .first()
      if (await essential.isVisible()) {
        // The cookie dialog can re-render while the list is changing.
        try {
          await essential.click({ timeout: 4800 })
          consented = true
        } catch {
          consented = !(await essential.isVisible())
        }
        continue
      }
    }
    if (/no results found|no flights found|there are no direct flights|we couldn.t find any flights/i.test(s))
      fail('incomplete')
    if (!sorted && /results sorted by (?!Cheapest)/i.test(s)) {
      const cheapest = page
        .locator('label')
        .filter({ has: page.getByTestId('FqsTab_CHEAPEST') })
        .first()
      if (await cheapest.isVisible()) {
        await cheapest.click({ timeout: 4500 })
        sorted = true
        continue
      }
    }
    const list = cards(s, d, checked)
    if (!list.length) {
      before = ''
      continue
    }
    const value = JSON.stringify(list.slice(0, 3))
    // Require the fully loaded cheapest list to stay consistent. Avoid a
    // fixed wait on top of provider loading and never accept a "from" tile.
    if (before !== value) {
      before = value
      stableSince = Date.now()
      continue
    }
    if (Date.now() - stableSince >= (checked ? 2200 : 800)) return list
  }
  if (!returning && diagnostic) console.log('Results did not settle:', diagnostic)
  // The deadline elapsed before results settled. Only this transient
  // condition is retryable. Verification prompts stop the search.
  fail('timeout')
}
async function essentialOnly(p) {
  const btn = p.getByText('Accept essential only', { exact: true }).filter({ visible: true }).first()
  if (await btn.isVisible()) {
    await btn.click({ timeout: 11500 })
    await p.waitForTimeout(650)
    return true
  }
  return false
}
// A consent prompt may appear after the results have settled, including
// when scrolling the airline list. Respect it and only accept essentials.
export async function choose(p, control, row) {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (!host(p, 'skyscanner.com.hk')) fail('unavailable')
    await visible(p)
    try {
      await essentialOnly(p)
      // "Only" appears on hover. Repeat the hover if the cookie prompt or
      // a result refresh caused the airline row to lose focus.
      if (row) await row.hover({ timeout: 5200 })
      await control.click({ timeout: row ? 6400 : 15000, noWaitAfter: true })
      return
    } catch (e) {
      if (attempt >= (row ? 4 : 1) || e?.name !== 'TimeoutError') throw e
      await p.waitForTimeout(500)
    }
  }
}
async function providers(p, d, card) {
  const name = 'Select Flight Option ' + card.index
  const option = p.locator('button[aria-label="' + name + '"]:visible').first()
  await choose(p, (await option.isVisible()) ? option : p.getByLabel(name, { exact: true }).first())
  const start = Date.now()
  let seen = 0,
    tea,
    incompleteAt = 0
  while (Date.now() - start < 32000) {
    await p.waitForTimeout(430)
    const s = await visible(p)
    if (await essentialOnly(p)) continue
    if (s.includes('Skyscanner never takes a cut')) {
      const close = p.getByText('Continue', { exact: true }).filter({ visible: true }).first()
      if (await close.isVisible()) {
        await close.click({ timeout: 3200 })
        continue
      }
    }
    if (!s.includes('Flight details') || !s.includes('Prices in HKD')) continue
    const legs = itinerary(s, d, card)
    if (!legs) {
      // Some detail pages paint the title before the return leg. Give the
      // same page a bounded moment to settle. Never accept incomplete evidence.
      if (!incompleteAt) incompleteAt = Date.now()
      if (Date.now() - incompleteAt < 2000) continue
      fail('operator')
    }
    incompleteAt = 0
    if (!host(p, 'skyscanner.com.hk')) fail('unavailable')
    if (!s.includes('Book your ticket') && Date.now() - start < 21000) continue
    const price = sellerRow(s)
    if (!price) {
      if (Date.now() - start > 13500) fail('incomplete')
      continue
    }
    if (tea === price && seen && Date.now() - seen >= 700) return { legs, price }
    if (tea !== price) {
      tea = price
      seen = Date.now()
    }
  }
  fail('timeout')
}
async function checkout(p, d) {
  // The sole external navigation is a “Go to site” link. No purchase controls.
  const sel = p.locator('a[aria-label="Select TeaFlight."]').filter({ visible: true })
  await sel.first().waitFor({ timeout: 11500 })
  if ((await sel.count()) !== 1) fail('incomplete')
  // Skyscanner may use a noopener target. Detect the new tab on our
  // isolated, one-itinerary context. Never follow any URL from the DOM.
  if (
    (await p.getByText('Skyscanner never takes a cut', { exact: true }).count()) &&
    (await p.getByText('Continue', { exact: true }).first().isVisible())
  ) {
    await p.getByText('Continue', { exact: true }).first().click({ timeout: 4000 })
  }
  const ctx = p.context(),
    previous = new Set(ctx.pages())
  for (let attempt = 0; attempt < 4; attempt++) {
    const entry = await visible(p)
    if (await essentialOnly(p)) continue
    if (entry.includes('Skyscanner never takes a cut') || entry.includes('we search 500+ sites')) {
      const dismiss = p.getByText('Continue', { exact: true }).filter({ visible: true }).first()
      if (await dismiss.isVisible()) {
        await dismiss.click({ timeout: 4500 })
        await p.waitForTimeout(650)
      }
    }
    try {
      await sel.click({ timeout: 7200 })
      break
    } catch (e) {
      if (ctx.pages().some((x) => !previous.has(x))) break
      if (attempt === 3) throw e
      await p.waitForTimeout(600)
    }
  }
  const startTab = Date.now()
  let t
  while (Date.now() - startTab < 33000) {
    await p.waitForTimeout(250)
    t = ctx.pages().find((x) => !previous.has(x) && host(x, 'teaflight.com'))
    if (t) break
    for (const x of ctx.pages())
      if (!previous.has(x) && x.url() !== 'about:blank' && (await x.locator('body').count())) {
        const s = await x
          .locator('body')
          .innerText({ timeout: 2000 })
          .catch(() => '')
        if (blocked(s)) fail('challenge')
      }
  }
  if (!t) fail('timeout')
  try {
    const start = Date.now()
    let quote, observed
    while (Date.now() - start < 55000) {
      await t.waitForTimeout(540)
      const s = await visible(t)
      if (!host(t, 'teaflight.com')) continue
      if (
        /sold out|no longer available|no tickets left|price (has )?(increased|changed)|flight (is )?unavailable/i.test(
          s,
        )
      )
        fail('expired')
      if (!s.includes('Price Details Passenger')) continue
      const info = sellerData(s, d, Date.now())
      if (!info) {
        if (Date.now() - start > 30000) {
          fail('tax')
        }
        continue
      }
      if (!observed || info.price !== quote?.price) {
        observed = info.observedAt
        quote = info
        continue
      }
      if (Date.now() - observed < 1700) continue
      const detail = t.getByText(/Baggage Details and Refund Policy/).first()
      if (await detail.isVisible()) {
        try {
          await detail.click({ timeout: 3800 })
          await t.waitForTimeout(1200)
        } catch {
          /* Optional baggage disclosure. */
        }
      }
      const final = sellerData(await visible(t), d, observed)
      if (!host(t, 'teaflight.com') || !final || final.price !== info.price) fail('expired')
      return final
    }
    fail('timeout')
  } finally {
    await t.close().catch(() => {})
  }
}
// A new operator must have a matching full name and explicit IATA code
// on the route's airline list. Never infer who operates from a prefix.
export function listedOperator(name, listed) {
  const known = code(name)
  if (known) return known
  const names = listed
    .map((x) => compact(x).match(/^(.+?) \(([A-Z0-9]{2})\)$/))
    .filter((x) => x && x[1] === compact(name))
  return names.length === 1 ? names[0][2] : ''
}
export async function operating(context, d, i) {
  const p = await context.newPage(),
    date = i ? d.back : d.depart
  let step = 'route'
  try {
    await open(p, tables(d.airport)[i], 'flightconnections.com')
    step = 'airport'
    const route = i
      ? 'from Tokyo (' + d.airport + ') to Hong Kong (HKG)'
      : 'from Hong Kong (HKG) to Tokyo (' + d.airport + ')'
    const opened = Date.now()
    while (!(await visible(p)).includes(route)) {
      if (Date.now() - opened > 9000) fail('airport')
      await p.waitForTimeout(350)
    }
    const listed = await p.locator('.route-page-airlines .airline-schedule-button:visible').allInnerTexts()
    step = 'calendar'
    const cal = p.locator('.route-page-full-schedule .datepicker:visible').first()
    await cal.waitFor({ timeout: 11000 })
    step = 'date'
    const month = Number(date.slice(5, 7)) - 1,
      year = Number(date.slice(0, 4))
    const day = cal.locator(
      '.datepicker--cell-day[data-year="' +
        year +
        '"][data-month="' +
        month +
        '"][data-date="' +
        Number(date.slice(-2)) +
        '"]:not(.-other-month-):not(.-disabled-)',
    )
    for (let j = 0; !(await day.count()) && j < 5; j++) {
      await cal.locator('.datepicker--nav-action').last().click({ timeout: 32000 })
      await p.waitForTimeout(520)
    }
    if (!(await day.isVisible())) fail('operator')
    const title = new Date(date).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    })
    if (compact(await cal.locator('.datepicker--nav-title').innerText()) !== title) fail('operator')
    await day.click({ timeout: 24000 })
    step = 'panel'
    const panel = p.locator('.schedule-window:visible').first()
    await panel.waitFor({ timeout: 11500 })
    const dateShown = Date.now()
    while (!compact(await panel.innerText()).startsWith(calendarDate(date) + ' ')) {
      if (Date.now() - dateShown > 4500) fail('operator')
      await p.waitForTimeout(280)
    }
    if (!host(p, 'flightconnections.com')) fail('operator')
    await panel.locator('.schedule-table-body .schedule-table-row:visible').first().waitFor({ timeout: 4500 })
    step = 'flights'
    const rows = await panel
      .locator('.schedule-table-body .schedule-table-row:visible')
      .evaluateAll((es) =>
        es.map((e) =>
          ['dep', 'des', 'airline', 'flightno'].map((field) =>
            e.querySelector('.' + field)?.innerText.trim(),
          ),
        ),
      )
    const legs = rows.flatMap(([dep, arr, name, n]) => {
      if (!name || !dep || !arr || !n) return []
      const l = makeLeg(d, i, n, listedOperator(name, listed), dep, arr)
      return l ? [l] : []
    })
    if (!legs.length) fail('operator')
    return legs
  } catch (e) {
    if (process.env.GITHUB_ACTIONS) console.log('Timetable', date, i, step, failureCode(e))
    throw e
  } finally {
    await p.close().catch(() => {})
  }
}
// Reuse public static assets and the essential-only preference within one
// finite comparison. Every search and seller summary is independently read.
export const publicContext = (b) =>
  b.newContext({ locale: 'en-HK', acceptDownloads: false, reducedMotion: 'reduce' })
// The unfiltered results can be paginated or show just one operator.
// Use the visible airline control, and still reject mixed or marketed legs.
const labels = {
  HX: 'Hong Kong Airlines',
  HB: 'Greater Bay Airlines',
  GK: 'Jetstar Japan',
  CX: 'Cathay Pacific',
  UO: 'HK Express',
  JL: 'Japan Airlines',
  NH: 'ANA (All Nippon Airways)',
}
// Use the day’s actual services to decide which result to open first.
// A matching time by itself is never proof of the operator. The expanded
// itinerary, the supplier ticket and both flight numbers still have to agree.
export function carrierOptions(list, d, op, calendar = [], now = Date.now()) {
  const same = list.filter((x) => x.operators.length === 2 && x.operators.every((v) => v === op))
  const days = [d.depart, d.back].map((date, i) =>
    calendar
      .find((day) => day.i === i && day.date === date && day.checked <= now && now - day.checked < 86400000)
      ?.rows.filter((leg) => leg.op === op),
  )
  if (!days.every((rows) => rows?.length)) return same
  const scheduled = same.filter((item) =>
    days.every((rows, i) =>
      rows.some((leg) => leg.dep === item.times[2 * i] && leg.arr === item.times[2 * i + 1]),
    ),
  )
  // An unfiltered list can contain only marketed codeshare times. Try
  // the airline-only list before rejecting the operator for these dates.
  return scheduled
}
async function restrictTo(page, op) {
  if (!Object.hasOwn(labels, op)) fail('notListed')

  const text = page.getByText(labels[op], { exact: true }).filter({ visible: true }).first()
  const control = page.locator('button[aria-label="' + labels[op] + ' only"]').first()
  if ((await control.count()) && (await text.isVisible())) {
    await choose(page, control, text)
  } else {
    const parent = text.locator(
      "xpath=ancestor::*[.//button[normalize-space(.)='Only'] or .//a[normalize-space(.)='Only']][1]",
    )
    if (!(await parent.count())) fail('notListed')
    await choose(page, parent.getByText('Only', { exact: true }).first(), parent)
  }
}

// The unfiltered first page often lists only one low-cost operator. Read
// another operator's public results using the airline filter, checking the
// direct round trip and baggage flag again after every filter change.
export async function airlineCards(page, d, op, checked) {
  await restrictTo(page, op)
  let last = '',
    stable = 0
  const start = Date.now()
  while (Date.now() - start < 8500) {
    await page.waitForTimeout(410)
    const text = await visible(page)
    if (!host(page, 'skyscanner.com.hk')) fail('unavailable')
    const list = cards(text, d, checked).filter((c) => c.operators.every((x) => x === op))
    if (!list.length) {
      last = ''
      continue
    }
    const sample = JSON.stringify(list.slice(0, 3))
    if (last !== sample) {
      last = sample
      stable = Date.now()
    } else if (Date.now() - stable > 850) return list
  }
  fail('notListed')
}
async function selectCarrier(page, d, op, unfiltered, calendar) {
  const first = carrierOptions(unfiltered, d, op, calendar)[0]
  if (first) return first
  await restrictTo(page, op)
  const start = Date.now()
  let prev = ''
  while (Date.now() - start < 22000) {
    await page.waitForTimeout(450)
    const s = await visible(page)
    if (!host(page, 'skyscanner.com.hk')) fail('unavailable')
    const list = cards(s, d)
    const choice = carrierOptions(list, d, op, calendar)[0]
    if (!choice) continue
    const next = JSON.stringify(choice)
    if (next === prev) return choice
    prev = next
  }
  fail('notListed')
}
// One ordinary browser session per search lane, for this request only.
// After a successful checkout, the public Back control can restore the
// same date pair. Always re-read the loaded cheapest list and match the
// new operator, both flight numbers and a separate supplier receipt.
export async function makeReader(browser) {
  const ctx = await publicContext(browser)
  ctx.setDefaultTimeout(18000)
  let page,
    previous = ''
  const reset = async () => {
    await Promise.all(ctx.pages().map((t) => t.close().catch(() => {})))
    page = null
    previous = ''
  }
  const read = async (d, op, show = () => {}, calendar = []) => {
    if (!isPair(d, localDay(Date.now())) || !Object.hasOwn(labels, op)) return { reason: 'expired' }
    const dates = d.depart + '/' + d.back
    try {
      show('search')
      let list
      if (page && previous === dates && host(page, 'skyscanner.com.hk')) {
        try {
          const r = await page.goBack({ waitUntil: 'domcontentloaded', timeout: 9500 })
          if ([401, 403, 429, 432].includes(r?.status())) fail('challenge')
          if (host(page, 'skyscanner.com.hk')) list = await search(page, d, true)
        } catch (e) {
          if (reason(e) === 'challenge') throw e
        }
      }
      if (!list) {
        await reset()
        page = await ctx.newPage()
        list = await search(page, d)
      }
      show('airline')
      const item = await selectCarrier(page, d, op, list, calendar)
      show('flights')
      const { legs } = await providers(page, d, item)
      if (!legs.every((l) => l.op === op)) fail('operator')
      show('checkout')
      const detail = await checkout(page, d)
      if (!legs.every((leg, i) => sameLeg(leg, detail.ticket[i]))) fail('operator')
      previous = dates
      return { detail, legs }
    } catch (e) {
      const code = reason(e) === 'unavailable' && e?.name === 'TimeoutError' ? 'timeout' : reason(e)
      await reset()
      return { reason: code }
    }
  }
  return { read, close: () => ctx.close().catch(() => {}) }
}
export async function readCarrier(browser, d, op, show = () => {}, calendar = []) {
  const reader = await makeReader(browser)
  try {
    return await reader.read(d, op, show, calendar)
  } finally {
    await reader.close()
  }
}

// Use the same selected result for the receipt. A different departure time,
// cabin or flight number must never supply another fare's baggage allowance.
export async function receipt(page, d, card) {
  const { legs } = await providers(page, d, card)
  const detail = await checkout(page, d)
  return { ...detail, market: legs }
}

// Obtain a separate total for the checked-bag filter. Neither the filter
// alone nor an airline's usual policy is evidence for an individual fare.
export async function toggleChecked(page, d, selected) {
  const control = page.getByText('Checked bag', { exact: true }).filter({ visible: true }).first()
  if (!(await control.isVisible())) fail('unavailable')
  await choose(page, control)
  return search(page, d, true, selected)
}
