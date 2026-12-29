import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, plan, combine, allowance, add, hkDate, recommended, baggagePair } from '../public/plan.js'
import data from '../public/fares.json' with { type: 'json' }
import { makeLeg, cards, skyURL, blocked, isPair } from '../collector/browser.ts'
import { serving, matchCards } from '../collector/market.mjs'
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
test('HKT calendar, overnight arrivals and yen pricing for one adult', () => {
  assert.equal(hkDate(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01')
  const q = plan(sample('21:15', '07:30', '2027-03-05', '2027-03-07'))
  assert.equal(q.nights, 1)
  assert.equal(q.hours, 25)
  assert.equal(q.total, 2000)
  assert.equal(q.totalYen, Math.round(2000 * defaults.rate))
  assert.ok(q.late)
  assert.ok(!('leave' in q))
})
test('check the principal carriers first, only if they operate in both directions', () => {
  const ops = ['HX', 'UO', 'HB', 'JL', 'CX', 'NH', 'GK'].map((op) => ({ op }))
  assert.deepEqual(serving('HND', [ops, ops]), ['UO', 'CX', 'JL', 'NH'])
  assert.deepEqual(serving('NRT', [ops, ops.filter((l) => l.op !== 'HB')]), [
    'UO',
    'CX',
    'JL',
    'NH',
    'HX',
    'GK',
  ])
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
  assert.equal(allowance(picks[1].q).status, 'yes')
  assert.equal(new Set(picks.map((p) => p.q.legs[0].date + '/' + p.q.legs[1].date)).size, 3)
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

test('baggage differences require two explicit, recent quotes on the exact same flights', () => {
  const plain = plan({ ...sample(), source: 'TeaFlight', checkedBags: 0, observedAt: 1 })
  const checked = plan({
    ...sample(),
    source: 'Skyscanner',
    bagProduct: 'checked',
    cabinIncluded: false,
    price: 2333,
    observedAt: 1000,
  })
  const byId = new Map([
    [plain.id, plain],
    [checked.id, checked],
  ])
  assert.equal(baggagePair(checked, byId).other, plain)
  assert.equal(baggagePair(plain, byId).other, checked)
  assert.equal(baggagePair({ ...plain, source: 'Skyscanner' }, byId), undefined)
  assert.equal(baggagePair({ ...plain, observedAt: 10000000 }, byId), undefined)
  for (const field of ['op', 'number', 'date', 'arrive', 'dep', 'arr']) {
    const changed = structuredClone(plain)
    changed.legs[1][field] = 'different'
    assert.equal(baggagePair(changed, byId), undefined)
  }
})
