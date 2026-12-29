import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, plan, combine, allowance, add, hkDate, recommended, holidays } from '../public/plan.js'
import data from '../public/fares.json' with { type: 'json' }
import { holidays as official } from '../collector/holidays.ts'
import { makeLeg, cards, skyURL, blocked, isPair } from '../collector/browser.ts'
import { matchCards } from '../collector/market.mjs'
function sample(dep = '21:15', arr = '07:30', date = '2027-03-05', back = '2027-03-08') {
  return {
    price: 2000,
    airport: 'HND',
    legs: [
      { date, arrive: add(date, Number(dep > '19:10')), dep, arr: '02:00', number: 'UO1' },
      { date: back, arrive: back, dep: '03:00', arr, number: 'UO2' },
    ],
  }
}
test('HKT calendar and public holidays', () => {
  assert.equal(hkDate(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01')
  assert.deepEqual([...holidays], Object.keys(official))
  const q = sample('14:00', '16:00', '2027-02-06', '2027-02-09')
  assert.equal(plan(q).leave, 0)
  assert.equal(plan(sample('14:00', '16:00', '2027-03-26', '2027-03-29')).leave, 0)
})
test('commute boundaries and full workday leave', () => {
  assert.equal(plan(sample()).leave, 0)
  assert.equal(plan(sample('21:14', '07:31')).leave, 2)
  assert.equal(plan(sample('21:14', '07:30')).leave, 1)
  assert.equal(plan(sample(), { ...defaults, start: '09:00' }).leave, 1)
  assert.equal(plan(sample('18:00', '08:00', '2027-03-01', '2027-03-05')).leave, 5)
})
test('a late arrival and pre-midnight commute cross dates', () => {
  const q = sample('00:10', '06:10', '2027-03-06', '2027-03-07')
  q.legs[1].arrive = '2027-03-08'
  const r = plan(q, { ...defaults, end: '21:30', inbound: 210 })
  assert.equal(r.start, '2027-03-05')
  assert.equal(r.finish, '2027-03-08')
  assert.equal(r.leave, 2)
  assert.equal(r.nights, 1)
  assert.equal(r.ready, '09:40')
})
test('per passenger totals and two distinct airports', () => {
  const r = { ...defaults, hk: 150, baggage: 320, nrt: 3000, hnd: 1000, people: 2, rate: 20 }
  const q = sample()
  assert.equal(plan(q, r).total, 5040)
  assert.equal(plan({ ...q, airport: 'NRT' }, r).total, 5240)
})
test('no duplicate snapshots or expired departure dates', () => {
  const q = { ...sample(), observedAt: 1 }
  const newer = { ...q, observedAt: 2, price: 2300 }
  assert.deepEqual(combine([newer, q], '2027-03-01'), [newer])
  assert.equal(combine([newer, q], '2027-03-06').length, 0)
})
test('actual fare data has valid direct legs and correct seller totals', () => {
  assert.deepEqual(new Set(data.map((q) => q.airport)), new Set(['HND', 'NRT']))
  for (const q of data) {
    assert.ok(q.price > 0 && q.observedAt > 0)
    if (q.source === 'TeaFlight') assert.equal(q.price, q.base + q.taxes)
    const d = { airport: q.airport, depart: q.legs[0].date, back: q.legs[1].date }
    for (const [i, l] of q.legs.entries()) assert.deepEqual(makeLeg(d, i, l.number, l.op, l.dep, l.arr), l)
    assert.ok(plan(q).hours > 0)
  }
  const picks = recommended(data.map((q) => plan(q)))
  assert.equal(picks.length, 3)
  assert.equal(picks[0].q.price, Math.min(...data.map((q) => q.price)))
  assert.equal(picks[1].q.leave, 0)
})
test('airport-specific direct quotes require matching dates and nonambiguous flight numbers', () => {
  const d = { airport: 'NRT', depart: '2027-02-25', back: '2027-03-01' }
  assert.ok(isPair(d, '2026-12-29'))
  assert.ok(!isPair({ ...d, airport: 'TYO' }, '2026-12-29'))
  assert.ok(skyURL(d).includes('/hkg/nrt/20270225/20270301'))
  const raw =
    'Hong Kong (HKG) - Tokyo (NRT) 1 adult, Economy Departure date Thu, 25 Feb • Return date Mon, 1 Mar results sorted by Cheapest Flight option 1: Total cost HK$1,801. Outbound flight with HK Express. Departing from Hong Kong Intl at 13:00, arriving in Tokyo Narita at 18:05. Direct flight taking 4 hours 5 minutes. Inbound flight with HK Express. Departing from Tokyo Narita at 16:55, arriving in Hong Kong Intl at 21:20. Direct flight taking 5 hours 25 minutes. Prices include taxes and charges.'
  const parsed = cards(raw, d)
  assert.equal(parsed.length, 1)
  assert.equal(cards(raw, { ...d, airport: 'HND' }).length, 0)
  assert.equal(cards(raw.replace('Tokyo Narita', 'Tokyo Haneda'), d).length, 0)
  assert.equal(cards(raw.replace('Prices include taxes and charges.', ''), d).length, 0)
  assert.ok(blocked('Security verification'))
  const a = makeLeg(d, 0, 'UO646', 'UO', '13:00', '18:05')
  const b = makeLeg(d, 1, 'UO871', 'UO', '16:55', '21:20')
  assert.equal(matchCards(d, parsed, [[a], [b]], 1)[0].price, 1801)
  assert.equal(matchCards(d, parsed, [[a, a], [b]], 1).length, 0)
  assert.equal(matchCards(d, parsed, [[a], []], 1).length, 0)
  const withBag = raw
    .replace('1 adult, Economy', '1 adult + bag, Economy')
    .replace('HK$1,801', 'HK$2,223')
    .replace('Prices include', 'Cabin bag not included. Checked bag included. Prices include')
  assert.equal(cards(withBag, d).length, 0)
  assert.equal(cards(raw, d, true).length, 0)
  assert.equal(
    cards(withBag.replace('Checked bag included.', 'Checked bag not included.'), d, true).length,
    0,
  )
  const offers = matchCards(d, cards(withBag, d, true), [[a], [b]], 2)
  assert.equal(offers[0].price, 2223)
  assert.equal(allowance(offers[0]).status, 'yes')
  assert.equal(allowance(offers[0], 'cabin').status, 'no')
  assert.equal(
    allowance(
      matchCards(d, cards(withBag.replace('not included', 'included'), d, true), [[a], [b]], 2)[0],
      'cabin',
    ).status,
    'yes',
  )
  assert.equal(combine([...offers, ...matchCards(d, parsed, [[a], [b]], 1)], '2026-12-29').length, 2)
})

test('yen quotes and local transfers stay in yen when the HKD rate changes', () => {
  const q = { ...sample(), source: '手入力', priceYen: 32051 }
  for (const rate of [19, 20.739, 21.24]) {
    const r = { ...defaults, hnd: 3400, people: 2, rate }
    assert.equal(plan(q, r).totalYen, (32051 + 3400) * 2)
    assert.equal(plan(sample(), r).totalYen, Math.round((2000 * rate + 3400) * 2))
  }
})
