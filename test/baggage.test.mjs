import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowance, validFare, add, hkDate } from '../public/plan.js'
import { merge, targets } from '../collector/scheduled.mjs'
import data from '../public/fares.json' with { type: 'json' }

test('the seller must disclose the allowance on both flights to mark a round trip included', () => {
  const q = { source: 'TeaFlight', singleSaver: true, bagInfo: ['1×7/2×23', '?/1×23'] }
  assert.deepEqual(allowance(q), { status: 'yes', short: 'あり', out: '23kg × 2個', back: '23kg × 1個' })
  assert.equal(allowance(q, 'cabin').status, 'unknown')
  assert.equal(allowance({ ...q, bagInfo: ['0/0', '1×7/1×23'] }).status, 'mixed')
  assert.equal(allowance({ ...q, bagInfo: ['0/0', '0/?'] }).status, 'unknown')
  assert.equal(allowance({ ...q, source: 'Skyscanner' }).status, 'unknown')
  assert.equal(allowance({ source: 'TeaFlight', checkedBags: 0 }).status, 'no')
  assert.equal(allowance({ source: 'TeaFlight', checkedBags: 0 }, 'cabin').status, 'unknown')
  assert.equal(allowance({ source: '手入力', checked: 'yes' }).status, 'yes')
})
test('accept only matching fare results and preserve prior dates when a refresh fails', () => {
  assert.ok(data.every((q) => validFare(q)))
  const q = { ...data.find((q) => q.source === 'Skyscanner'), observedAt: Date.now() }
  assert.ok(!validFare(q, { airport: 'NRT', depart: '2027-01-01', back: '2027-01-02' }))
  assert.ok(!validFare({ ...q, legs: [{ ...q.legs[0], number: '<bad>' }, q.legs[1]] }))
  assert.ok(!validFare({ ...q, bagInfo: ['1×8/a', 'a'] }))
  assert.ok(!validFare({ ...q, base: '<bad>' }))
  assert.equal(merge(data, []), data)
  assert.throws(() => merge(data, [{ ...q, price: 0 }]))
  assert.throws(() => merge(data, [{ ...q, observedAt: q.observedAt - 7200000 }]))
  const tomorrow = add(hkDate(), 1)
  if (tomorrow < '2027-12-01') {
    const jobs = targets(data)
    assert.deepEqual(
      jobs.slice(0, 2).map((d) => d.airport),
      ['HND', 'NRT'],
    )
    assert.equal(jobs[0].depart, jobs[1].depart)
    assert.ok(jobs.length <= 4)
  }
})

test('the browser fallback runs only after the scheduled refresh window', async () => {
  const { slot } = await import('../collector/backfill.mjs')
  const at = (t) => Date.parse('2026-12-29T' + t + ':00Z')
  assert.equal(slot(at('00:17')), undefined)
  assert.equal(slot(at('00:46')), undefined)
  assert.equal(slot(at('00:47')), at('00:47'))
  assert.equal(slot(at('06:55')), at('06:47'))
  assert.equal(slot(at('14:46')), at('12:47'))
  assert.equal(slot(at('14:47')), undefined)
})
