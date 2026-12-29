export const defaults = { rate: 20.739 }
const DAY = 86400000
export const add = (s, n) => new Date(Date.parse(s) + n * DAY).toISOString().slice(0, 10)
export const hkDate = (now = Date.now()) => new Date(now + 8 * 3600000).toISOString().slice(0, 10)
export const min = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
export const weekday = (s) => new Date(s).getUTCDay()
export const duration = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY
export const red = (l) => l.arrive !== l.date || min(l.dep) < 360
export const key = (q) =>
  q.airport +
  '-' +
  q.legs.map((l) => l.date + l.number + l.dep).join('-') +
  (q.bagProduct === 'checked' ? '-checked' : '')
export const dateKey = (q) => q.legs.map((l) => l.date).join('/')
export function plan(q, r = defaults) {
  const [out, back] = q.legs
  const total = q.price
  return {
    ...q,
    id: key(q),
    total,
    totalYen: Math.round(total * r.rate),
    nights: duration(out.arrive, back.date),
    hours: duration(out.arrive, back.date) * 24 + (min(back.dep) - min(out.arr)) / 60,
    late: red(out) || red(back),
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
  a.total - b.total ||
  Number(allowance(a).status === 'unknown') - Number(allowance(b).status === 'unknown') ||
  b.hours - a.hours ||
  a.legs[0].date.localeCompare(b.legs[0].date)
export const longest = (a, b) => b.hours - a.hours || cheapest(a, b)
export const byDate = (a, b) => a.legs[0].date.localeCompare(b.legs[0].date) || cheapest(a, b)
export function recommended(rows) {
  const picks = []
  const index = new Map(rows.map((q) => [q.id, q]))
  const preferred = (q) => (allowance(q).status === 'yes' ? (baggagePair(q, index) ? 2 : 1) : 0)
  function choose(sort, label) {
    const rest = rows.filter((q) => !picks.some((p) => dateKey(q) === dateKey(p.q)))
    if (rest.length) picks.push({ q: rest.toSorted(sort)[0], label })
  }
  choose(cheapest, '最安値')
  const checked = rows.some((q) => allowance(q).status === 'yes' && dateKey(q) !== dateKey(picks[0].q))
  choose((a, b) => preferred(b) - preferred(a) || cheapest(a, b), checked ? '預け荷物込み' : '別の日程')
  choose(longest, 'ゆったり滞在')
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

// Compare two observed offers only when both flights and all local times agree.
// This is a fare difference across products, never an airline's standalone fee.
export function sameFlightOffer(q, byId) {
  const other = byId.get(key({ ...q, bagProduct: q.bagProduct === 'checked' ? undefined : 'checked' }))
  if (
    !other ||
    Math.abs(q.observedAt - other.observedAt) > 7200000 ||
    !q.legs.every((leg, i) =>
      ['number', 'op', 'date', 'arrive', 'dep', 'arr'].every((field) => leg[field] === other.legs[i][field]),
    )
  )
    return
  return other
}
export function baggagePair(q, byId) {
  const other = sameFlightOffer(q, byId)
  if (!other) return
  const [plain, checked] = q.bagProduct === 'checked' ? [other, q] : [q, other]
  if (allowance(plain).status !== 'no' || allowance(checked).status !== 'yes') return
  return { plain, checked, other }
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
