import { code } from './operator.ts'
import {
  segment,
  restricted,
  sameLeg,
  flightId,
  localDay,
  compare,
  plus,
  validDate,
  type Segment,
  type Dates,
} from './segments.ts'
import { coveredThrough } from './holidays.ts'
export const lifetime = 15 * 60 * 1000

export const tables = (airport: string) =>
  [
    'https://www.flightconnections.com/flights-from-hkg-to-hnd',
    'https://www.flightconnections.com/flights-from-hnd-to-hkg',
  ].map((x) => x.replace('hnd', airport.toLowerCase()))
export const skyURL = (pair: Dates) => compare(pair.depart, pair.back, pair.airport).replace('zh-HK', 'en-GB')
export const compact = (s: string) =>
  s
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
export const blocked = (s: string) =>
  /security verification|you are human|verify (that )?you are|are you a (real user|robot)|unusual traffic|access denied|^Just a moment|^Challenge Validation|are not a robot|real person|robot check|press and hold|人機驗證|驗證您是/i.test(
    s,
  )
const excluded = (s: string) =>
  restricted(s) ||
  /\b(?:TYO)\b|separate booking|more than one ticket|multi[- ]ticket|per one.way|virtual interlin|transfers? required|sold separately|code[ -]?share|operated by|member.?s? price|member fare|log in to (?:get|unlock)|pay with (?:a |your )?(visa|mastercard|card|amex|unionpay)|using a (?:visa|card)|card (?:discount|offer)|promo code required|fee (?:will be )?added|tax(?:es)? (?:not |to be )?(?:excluded|payable)|聯營|共用班號|分開出票|指定信用卡|會員價/i.test(
    s,
  )
const clock = '([0-2]\\d:[0-5]\\d)'
const money = 'HK\\$([1-9][\\d,]*(?:\\.\\d{1,2})?)'
const amount = (s: string) =>
  /^(?:[1-9]\d{0,5}|[1-9]\d{0,2},\d{3})(?:\.\d{1,2})?$/.test(s) ? Number(s.replaceAll(',', '')) : NaN
const validAmount = (x: unknown): x is number =>
  typeof x === 'number' && x > 0 && x <= 200000 && Number.isFinite(x) && x === Math.round(x * 100) / 100
const cents = (n: number) => Math.round(n * 100)
const longDate = (s: string) =>
  new Date(s).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const dd = (d: string) => String(Number(d.slice(-2)))
const shortMonth = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
const weekday = (d: string) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
const skyDate = (d: string) => weekday(d) + ', ' + dd(d) + ' ' + shortMonth(d)
const agencyDate = (d: string) => weekday(d) + ', ' + shortMonth(d) + ' ' + d.slice(-2)
export const calendarDate = (d: string) =>
  shortMonth(d) +
  ' ' +
  dd(d) +
  ' ' +
  new Date(d).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
export type Pair = [Segment, Segment]
export type SearchCard = {
  index: number
  price: number
  operators: string[]
  times: string[]
  bagProduct?: 'checked'
  cabinIncluded?: boolean
}
export type BrowserSale = Dates & {
  market: Pair
  ticket: Pair
  schedule: Pair
  adult: 1
  cabin: 'economy'
  returnTicket: true
  direct: true
  currency: 'HKD'
  publicFare: true
  taxIncluded: true
  seller: 'TeaFlight'
  product: 'Saver'
  price: number
  base: number
  taxes: number
  observedAt: number
  checkedBags: 0 | 'unknown'
  carryOn: 0 | 'unknown'
  personal: true
  bagInfo?: [string, string]
  singleSaver?: true
}
export const isPair = (d: Dates, today: string) =>
  !!d &&
  ['HND', 'NRT'].includes(d.airport) &&
  validDate(d.depart) &&
  validDate(d.back) &&
  d.depart > today &&
  d.depart <= plus(today, 90) &&
  d.back >= plus(d.depart, 1) &&
  d.back <= plus(d.depart, 34)
const tokyo = (d: Dates) => (d.airport === 'NRT' ? 'Tokyo Narita' : 'Tokyo Haneda')
// Accept the actual sorted list, not the amount on a tab or “from” tile.
// The selector is the result's accessible index, never a CSS position.
export function cards(raw: string, d: Dates, checked = false) {
  const s = compact(raw).replaceAll(tokyo(d), 'Tokyo TARGET'),
    result: SearchCard[] = []
  if (
    blocked(s) ||
    !s.includes(
      'Hong Kong (HKG) - Tokyo (' + d.airport + (checked ? ') 1 adult + bag, Economy' : ') 1 adult, Economy'),
    ) ||
    !s.includes('Departure date ' + skyDate(d.depart) + ' • Return date ' + skyDate(d.back)) ||
    !/results sorted by Cheapest/i.test(s) ||
    /Loading results|Checking \d+ of \d+ providers/i.test(s)
  )
    return result
  for (const m of s.matchAll(/Flight option (\d+): Total cost (.{1,1150}?)(?=Flight option \d+:|$)/gi)) {
    const summary = m[2].split('Prices include taxes and charges.')
    if (
      summary.length < 2 ||
      excluded(summary[0]) ||
      /separate tickets|split (ticket|booking)/i.test(summary[1])
    )
      continue
    const explicit = summary[0].match(/Cabin bag (not )?included\. Checked bag included\. ?$/i)
    if (checked && !explicit) continue
    const price = amount(summary[0].match(new RegExp('^' + money + '\\. '))?.[1] || '')
    const a = summary[0].match(
      /Outbound flight with ([^.]+)\. Departing from Hong Kong Intl at (\d\d:\d\d), arriving in Tokyo TARGET at (\d\d:\d\d)(, one day later)?\. Direct flight taking/,
    )
    const b = summary[0].match(
      /Inbound flight with ([^.]+)\. Departing from Tokyo TARGET at (\d\d:\d\d), arriving in Hong Kong Intl at (\d\d:\d\d)(, one day later)?\. Direct flight taking/,
    )
    if (
      a &&
      b &&
      validAmount(price) &&
      code(a[1]) &&
      code(b[1]) &&
      [a, b].every((x) => x[2] > x[3] === !!x[4])
    )
      result.push({
        price,
        index: Number(m[1]),
        ...(checked && explicit ? { bagProduct: 'checked' as const, cabinIncluded: !explicit[1] } : {}),
        operators: [code(a[1]), code(b[1])],
        times: [a[2], a[3], b[2], b[3]],
      })
  }
  return result.sort((a, b) => a.price - b.price)
}
export function makeLeg(
  d: Dates,
  i: 0 | 1,
  n: string,
  op: string,
  dep: string,
  arr: string,
  minutes?: number,
) {
  const date = i ? d.back : d.depart,
    iata = ['HKG', d.airport]
  return segment(
    d,
    i,
    n,
    op,
    { id: iata[i], date, time: dep },
    { id: iata[1 - i], date: plus(date, Number(arr < dep)), time: arr },
    minutes,
  )
}
export function itinerary(raw: string, d: Dates, card: SearchCard): Pair | undefined {
  const city = ['Hong Kong Intl', tokyo(d)]
  const s = compact(raw),
    detail = s.split(/Complete your trip|Book your ticket|Checking prices and availability/)[0]
  if (
    !/1 traveller • Return • Economy class/.test(detail) ||
    !detail.includes('Outbound ' + skyDate(d.depart) + ' ' + d.depart.slice(0, 4)) ||
    !detail.includes('Return ' + skyDate(d.back) + ' ' + d.back.slice(0, 4)) ||
    !s.includes('Prices in HKD') ||
    blocked(s) ||
    excluded(detail) ||
    detail.split('Flight number ').length !== 3
  )
    return
  const legs = ([0, 1] as const).map((i) => {
    const piece = detail
      .split('Leg ' + (i + 1) + ' flight with ')[1]
      ?.split('Leg ' + (i + 1) + ' flight arrives')[0]
    if (!piece) return
    const m = piece.match(
      /^([^.]*)\. Flight number ([A-Z0-9]{2} ?\d{1,4})\. (.{2,65}?) ([A-Z0-9]{2} ?\d{1,4}) Departing from /,
    )
    if (
      !m ||
      flightId(m[2]) !== flightId(m[4]) ||
      code(m[1]) !== code(m[3]) ||
      code(m[1]) !== card.operators[i]
    )
      return
    const leg = makeLeg(d, i, m[2], code(m[1]), card.times[i * 2], card.times[i * 2 + 1])
    if (
      leg &&
      piece.includes('Departing from ' + city[i] + ', ' + leg.dep + ', ' + longDate(leg.date) + '.') &&
      piece.includes('Arriving at ' + city[1 - i] + ', ' + leg.arr + ', ' + longDate(leg.arrive) + '.') &&
      piece.includes('Direct flight taking')
    )
      return leg
  })
  if (legs[0] && legs[1]) return [legs[0], legs[1]]
}
export function sellerRow(raw: string) {
  const rows = compact(raw)
    .split(/Option \d+: /)
    .slice(1)
  for (const x of rows) {
    const offer = x.split('Go to site')[0]
    if (!x.startsWith('TeaFlight ') || excluded(offer) || !x.includes('Go to site')) continue
    const m = offer.match(new RegExp(money + ' total\\. ' + money))
    if (m && m[1] === m[2] && validAmount(amount(m[1]))) return amount(m[1])
  }
}
// The seller page must itself show both legs, both fares in one summary for
// a single adult, HKD itemisation and the Saver selection. No extrapolation.
export function sellerData(raw: string, d: Dates, when: number) {
  const s = compact(raw)
  // The agency has both a fare selection layout and a single Saver
  // summary. Full-service fares can include luggage without a 0 kg row.
  const single = !s.includes('Please select your ticket')
  const head = s.split(single ? ' Saver HK$' : 'Please select your ticket')[0]
  const verifiedSummary =
    single &&
    s.startsWith('1 Flight Info 2 Payment ') &&
    s.split(' Saver HK$').length === 2 &&
    s.includes(' Add Contact Information ') &&
    s.includes(' Price Details Passenger')
  const pricing = s.split('Price Details')[1]?.split('Partner')[0]
  const saver = s.split(' Saver ')[1]?.split('Baggage Details and Refund Policy')[0]
  if (
    !pricing ||
    !saver ||
    (single && !verifiedSummary) ||
    blocked(s) ||
    excluded(
      (single ? s.split(' Add Contact Information ')[0] : s.split('Baggage Details and Refund Policy')[0]) +
        ' ' +
        pricing,
    ) ||
    (!single && !saver.includes('Non-refundable')) ||
    /sold out|no longer available|not available anymore|price (has )?(increased|changed)|flight (is )?unavailable|no tickets left|additional (mandatory|payment) fee|booking fee applies|separate tickets|pay with visa|credit card only|member.?s? fare|promo code required/i.test(
      s,
    )
  )
    return
  const m = pricing.match(
    new RegExp(
      '^ Passenger ?1 Adult \\(≥ ?12 years\\) ' +
        money +
        ' Fare ' +
        money +
        ' Taxes & fees ' +
        money +
        '(?: Check-in Bag\\((?:[1-9][x×])?[1-9][0-9]?(?:kg| ?piece\\(s\\))\\) Included)? Total ' +
        money +
        ' ?$',
    ),
  )
  const priceLine = saver.match(
    new RegExp('^' + money + (single ? '(?: |$)' : ' Personal Item .*?Check-in Bag 0 kg')),
  )
  if (
    !m ||
    !priceLine ||
    priceLine[1] !== m[1] ||
    m[1] !== m[4] ||
    Array.from(s.matchAll(new RegExp('Total ' + money, 'g'))).some((row) => row[1] !== m[4])
  )
    return
  const [price, base, taxes] = [m[1], m[2], m[3]].map(amount)
  if (![price, base, taxes].every(validAmount) || cents(price) !== cents(base) + cents(taxes)) return
  const sections = head.split(/ Depart | Return /)
  if (sections.length !== 3 || !head.includes(' Depart ') || !head.includes(' Return ')) return
  const legs = ([0, 1] as const).map((i) => {
    const date = i ? d.back : d.depart,
      airports = [
        'HKG Hong Kong International Airport',
        d.airport === 'NRT' ? 'NRT Tokyo Narita Airport' : 'HND Haneda Airport',
      ]
    const r = new RegExp(
      '^' +
        agencyDate(date) +
        ' (\\d+)h(?: (\\d+)m)? ' +
        clock +
        ' ' +
        airports[i] +
        '(?: T[0-9A-Z]+)? (.{2,50}?) ([A-Z0-9]{2} ?\\d{1,4})(?: [^:]{1,40})? Economy ' +
        clock +
        '(?: (\\d\\d-\\d\\d))? ' +
        airports[1 - i] +
        '(?: T[0-9A-Z]+)? ?$',
    )
    const m = sections[i + 1].match(r)
    if (!m) return
    const leg = makeLeg(d, i, m[5], code(m[4]), m[3], m[6], Number(m[1]) * 60 + Number(m[2] || 0))
    if (!leg || (m[7] || date.slice(5)) !== leg.arrive.slice(5)) return
    return leg
  })
  if (!legs[0] || !legs[1]) return
  const bags = s.split('Baggage Depart ')[1]?.split('Change & Refund Policy')[0] || ''
  const free = bags.split(' Return ')
  const bagInfo = free.slice(0, 2).map((l) => {
    function pieces(label: string) {
      const match = l.match(new RegExp(label + ' ([1-9]) piece\\(s\\) per person, ([1-9][0-9]?) kg/piece'))
      if (match) return match[1] + '×' + match[2]
      const none = label === 'Check-in Bag' ? 'No free checked baggage' : 'No free carry-on baggage'
      return l.includes(label + ' ' + none) ? '0' : '?'
    }
    return pieces('Carry-on Bag') + '/' + pieces('Check-in Bag')
  })
  const noBags =
    (
      bags.match(
        /Personal Item Implemented according to airline regulations Carry-on Bag No free carry-on baggage Check-in Bag No free checked baggage/g,
      ) || []
    ).length === 2
  return {
    airport: d.airport,
    depart: d.depart,
    back: d.back,
    ticket: [legs[0], legs[1]] as Pair,
    adult: 1,
    cabin: 'economy',
    returnTicket: true,
    direct: true,
    currency: 'HKD',
    publicFare: true,
    taxIncluded: true,
    seller: 'TeaFlight',
    product: 'Saver',
    price,
    base,
    taxes,
    observedAt: when,
    checkedBags: single && !noBags ? 'unknown' : 0,
    carryOn: noBags ? 0 : 'unknown',
    personal: true,
    ...(single ? { singleSaver: true } : {}),
    ...(bagInfo.length === 2 && bagInfo.some((b) => b !== '?/?')
      ? { bagInfo: bagInfo as [string, string] }
      : {}),
  } as const
}
const saleKeys = new Set(
  'airport depart back market ticket schedule adult cabin returnTicket direct currency publicFare taxIncluded seller product price base taxes observedAt checkedBags carryOn personal bagInfo singleSaver'.split(
    ' ',
  ),
)
const segKeys = new Set('date arrive dep arr number op'.split(' '))
// Only typed public facts cross the browser boundary. Reconstruct each leg
// independently and re-evaluate the route and dates on the receiving server.
export function saleQuote(value: unknown, now: number, archive = false) {
  const x = value as BrowserSale
  if (
    !x ||
    typeof x !== 'object' ||
    !isPair(x, localDay(now)) ||
    Object.keys(x).some((k) => !saleKeys.has(k))
  )
    return
  if (
    x.seller !== 'TeaFlight' ||
    x.product !== 'Saver' ||
    x.adult !== 1 ||
    x.direct !== true ||
    x.returnTicket !== true ||
    x.currency !== 'HKD' ||
    x.publicFare !== true ||
    x.cabin !== 'economy' ||
    x.taxIncluded !== true ||
    x.personal !== true ||
    (x.checkedBags !== 0 && !(x.singleSaver === true && x.checkedBags === 'unknown')) ||
    (x.singleSaver !== undefined && x.singleSaver !== true) ||
    (x.bagInfo !== undefined &&
      (!Array.isArray(x.bagInfo) ||
        x.bagInfo.length !== 2 ||
        !x.bagInfo.every(
          (b) => typeof b === 'string' && /^(?:[1-9]×[1-9][0-9]?|0|\?)\/(?:[1-9]×[1-9][0-9]?|0|\?)$/.test(b),
        ))) ||
    (x.carryOn !== 0 && x.carryOn !== 'unknown') ||
    ![x.price, x.base, x.taxes].every(validAmount) ||
    cents(x.price) !== cents(x.base) + cents(x.taxes) ||
    !Number.isSafeInteger(x.observedAt) ||
    x.observedAt > now ||
    now - x.observedAt >= (archive ? 172800000 : lifetime)
  )
    return
  for (const pair of [x.market, x.ticket, x.schedule]) {
    if (!Array.isArray(pair) || pair.length !== 2) return
    for (const i of [0, 1] as const) {
      const l = pair[i]
      if (
        !l ||
        typeof l !== 'object' ||
        Object.keys(l).some((k) => !segKeys.has(k)) ||
        !Object.values(l).every((v) => typeof v === 'string') ||
        typeof l.dep !== 'string' ||
        typeof l.arr !== 'string' ||
        typeof l.op !== 'string'
      )
        return
      const check = makeLeg(x, i, l.number, l.op, l.dep, l.arr)
      if (!check || !sameLeg(check, l) || !sameLeg(l, x.market[i])) return
    }
  }

  const [a, b] = x.ticket
  if (b.arrive > coveredThrough || a.arrive > b.date || (a.arrive === b.date && a.arr >= b.dep)) return
  // No free text, user settings, links or browser state in the public record.
  return {
    airport: x.airport,
    legs: [a, b].map(({ op, number, date, arrive, dep, arr }) => ({ op, number, date, arrive, dep, arr })),
    price: x.price,
    base: x.base,
    taxes: x.taxes,
    carryOn: x.carryOn,
    checkedBags: x.checkedBags,
    observedAt: x.observedAt,
    ...(x.singleSaver ? { singleSaver: true } : {}),
    ...(x.bagInfo ? { bagInfo: x.bagInfo } : {}),
  }
}
