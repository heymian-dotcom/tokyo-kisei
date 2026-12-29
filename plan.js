export const defaults = {
  start: '09:30',
  end: '18:00',
  outbound: 195,
  inbound: 120,
  rate: 20.739,
  people: 1,
  baggage: 0,
  hnd: 0,
  nrt: 0,
  hk: 0,
}
export const holidays = new Set([
  '2026-01-01',
  '2026-02-17',
  '2026-02-18',
  '2026-02-19',
  '2026-04-03',
  '2026-04-04',
  '2026-04-06',
  '2026-04-07',
  '2026-05-01',
  '2026-05-25',
  '2026-06-19',
  '2026-07-01',
  '2026-09-26',
  '2026-10-01',
  '2026-10-19',
  '2026-12-25',
  '2026-12-26',
  '2027-01-01',
  '2027-02-06',
  '2027-02-08',
  '2027-02-09',
  '2027-03-26',
  '2027-03-27',
  '2027-03-29',
  '2027-04-05',
  '2027-05-01',
  '2027-05-13',
  '2027-06-09',
  '2027-07-01',
  '2027-09-16',
  '2027-10-01',
  '2027-10-08',
  '2027-12-25',
  '2027-12-27',
])
const DAY = 86400000
export const add = (s, n) => new Date(Date.parse(s) + n * DAY).toISOString().slice(0, 10)
export const hkDate = (now = Date.now()) => new Date(now + 8 * 3600000).toISOString().slice(0, 10)
export const min = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
export const weekday = (s) => new Date(s).getUTCDay()
export const duration = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY
export const clock = (m) =>
  String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
export const red = (l) => l.arrive !== l.date || min(l.dep) < 360
export const key = (q) =>
  q.airport +
  '-' +
  q.legs.map((l) => l.date + l.number + l.dep).join('-') +
  (q.bagProduct === 'checked' ? '-checked' : '')
export const dateKey = (q) => q.legs.map((l) => l.date).join('/')
export function plan(q, r = defaults) {
  const [out, back] = q.legs
  const days = []
  // Work may be affected on the evening before an after-midnight flight,
  // or the day after a very late landing. Compare full HKT intervals.
  const awayFrom = Date.parse(out.date) + (min(out.dep) - r.outbound) * 60000
  const readyAt = Date.parse(back.arrive) + (min(back.arr) + r.inbound) * 60000
  const start = new Date(awayFrom).toISOString().slice(0, 10)
  const finish = new Date(readyAt).toISOString().slice(0, 10)
  for (let date = start; date <= finish; date = add(date, 1)) {
    const morning = Date.parse(date) + min(r.start) * 60000
    const evening = Date.parse(date) + min(r.end) * 60000
    let kind = '有給休暇'
    if (holidays.has(date)) kind = '香港の祝日'
    else if (weekday(date) % 6 === 0) kind = '週末'
    else if (awayFrom >= evening) kind = '退勤後に出発'
    else if (readyAt <= morning) kind = '始業に間に合う'
    days.push({ date, kind })
  }
  const local = r[q.airport.toLowerCase()]
  // Retain the amount and denomination entered by the user across rate changes.
  const ticket = q.source === '手入力' && q.priceYen > 0 ? q.priceYen / r.rate : q.price
  const per = ticket + r.hk + r.baggage + local / r.rate
  const total = Math.round(per * r.people * 100) / 100
  const hours = duration(out.arrive, back.date) * 24 + (min(back.dep) - min(out.arr)) / 60
  return {
    ...q,
    id: key(q),
    price: ticket,
    totalYen: Math.round(per * r.people * r.rate),
    days,
    leave: days.filter((x) => x.kind === '有給休暇').length,
    nights: duration(out.arrive, back.date),
    hours,
    total,
    local,
    per,
    late: red(out) || red(back),
    ready: clock(min(back.arr) + r.inbound),
    required: clock((min(out.dep) - r.outbound + 1440) % 1440),
    start,
    finish,
    provisional: finish > '2027-12-31',
  }
}
export function combine(rows, today = hkDate()) {
  // Only compare the last search per airport, date pair, source and operator.
  // Keep equally timed alternatives from one search together.
  const byId = new Map(),
    last = new Map()
  const group = (q) => [q.source, q.airport, dateKey(q), q.legs[0].op, q.bagProduct || ''].join('/')
  for (const q of rows) last.set(group(q), Math.max(last.get(group(q)) || 0, q.observedAt))
  for (const q of rows) {
    if (q.source !== '手入力' && q.observedAt < last.get(group(q))) continue
    if (q.legs[0].date < today) continue
    const k = key(q),
      prev = byId.get(k)
    if (!prev || q.observedAt > prev.observedAt || (q.observedAt === prev.observedAt && q.price < prev.price))
      byId.set(k, q)
  }
  return Array.from(byId.values())
}
export const cheapest = (a, b) =>
  a.total - b.total || a.leave - b.leave || b.hours - a.hours || a.legs[0].date.localeCompare(b.legs[0].date)
export const fewest = (a, b) => a.leave - b.leave || cheapest(a, b)
export const longest = (a, b) => b.hours - a.hours || cheapest(a, b)
export const byDate = (a, b) => a.legs[0].date.localeCompare(b.legs[0].date) || cheapest(a, b)
export function recommended(rows) {
  const picks = []
  function choose(sort, label) {
    const rest = rows.filter((q) => !picks.some((p) => dateKey(q) === dateKey(p.q)))
    if (rest.length) picks.push({ q: rest.toSorted(sort)[0], label })
  }
  choose(cheapest, '最安値')
  choose(fewest, '有給を節約')
  choose(
    (a, b) => a.total / Math.max(1, a.hours) - b.total / Math.max(1, b.hours) || cheapest(a, b),
    'ゆったり滞在',
  )
  return picks
}

// An allowance belongs to a particular fare, never to the airline as a whole.
// A single personal item is distinct from a carry-on suitcase.
export function allowance(q, kind = 'checked') {
  const hold = kind === 'checked'
  const values = [0, 1].map((i) => {
    if (q.source === '手入力') return ['yes', 'no'].includes(q[kind]) ? q[kind] : '?'
    if (q.source === 'Skyscanner' && q.bagProduct === 'checked' && typeof q.cabinIncluded === 'boolean')
      return hold || q.cabinIncluded ? 'yes' : 'no'
    if (q.source !== 'TeaFlight') return '?'
    const value = q.bagInfo?.[i]?.split('/')?.[hold ? 1 : 0]
    if (/^[1-9]×[1-9]\d?$/.test(value)) return value
    if (value === '0') return 'no'
    // Older non-single Saver receipts required an explicit "Check-in Bag 0 kg".
    const zero = hold
      ? q.checkedBags === 0 || (q.checkedBags === undefined && !q.singleSaver && q.base > 0)
      : q.carryOn === 0
    return zero ? 'no' : '?'
  })
  const label = (v) =>
    v === '?'
      ? '未確認'
      : v === 'no'
        ? 'なし'
        : v === 'yes'
          ? 'あり'
          : v.split('×').reverse().join('kg × ') + '個'
  const status = values.every((v) => v === 'no')
    ? 'no'
    : values.includes('?')
      ? 'unknown'
      : values.includes('no')
        ? 'mixed'
        : 'yes'
  const short = { yes: 'あり', no: 'なし', mixed: '片道のみ', unknown: '未確認' }[status]
  return { status, short, out: label(values[0]), back: label(values[1]) }
}

export function validFare(q, request) {
  const dateOK = (s) =>
    typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && add(s, 0) === s
  const timeOK = (s) => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)
  if (
    !q ||
    !['HND', 'NRT'].includes(q.airport) ||
    !['TeaFlight', 'Skyscanner'].includes(q.source) ||
    !Number.isSafeInteger(q.observedAt) ||
    q.observedAt <= 0 ||
    q.observedAt > 4102444800000 ||
    !Number.isFinite(q.price) ||
    q.price <= 0 ||
    q.price > 200000 ||
    !Array.isArray(q.legs) ||
    q.legs.length !== 2
  )
    return false
  if (
    q.source === 'TeaFlight' &&
    (!Number.isFinite(q.base) ||
      !Number.isFinite(q.taxes) ||
      q.base <= 0 ||
      q.taxes <= 0 ||
      Math.round(100 * (q.base + q.taxes)) !== Math.round(100 * q.price))
  )
    return false
  if (
    (q.bagProduct !== undefined || q.cabinIncluded !== undefined) &&
    !(q.source === 'Skyscanner' && q.bagProduct === 'checked' && typeof q.cabinIncluded === 'boolean')
  )
    return false
  if (q.source === 'Skyscanner' && (q.base !== undefined || q.taxes !== undefined)) return false
  if (
    q.bagInfo !== undefined &&
    !(
      Array.isArray(q.bagInfo) &&
      q.bagInfo.length === 2 &&
      q.bagInfo.every(
        (v) => typeof v === 'string' && /^(?:[1-9]×[1-9]\d?|0|\?)\/(?:[1-9]×[1-9]\d?|0|\?)$/.test(v),
      )
    )
  )
    return false
  if (
    !q.legs.every((l, i) => {
      if (
        !l ||
        !dateOK(l.date) ||
        !timeOK(l.dep) ||
        !timeOK(l.arr) ||
        typeof l.op !== 'string' ||
        !/^[A-Z0-9]{2}$/.test(l.op) ||
        l.op !== q.legs[0].op ||
        typeof l.number !== 'string' ||
        !/^[A-Z0-9]{2}\d{1,4}$/.test(l.number) ||
        !l.number.startsWith(l.op) ||
        l.arrive !== add(l.date, Number(l.arr < l.dep))
      )
        return false
      const elapsed = min(l.arr) - min(l.dep) + (l.arr < l.dep ? 1440 : 0) + (i ? 60 : -60)
      return elapsed >= 150 && elapsed <= 410
    })
  )
    return false
  const [a, b] = q.legs
  return (
    (!request || (request.airport === q.airport && request.depart === a.date && request.back === b.date)) &&
    duration(a.date, b.date) >= 1 &&
    duration(a.date, b.date) <= 34 &&
    (a.arrive < b.date || (a.arrive === b.date && a.arr < b.dep))
  )
}
