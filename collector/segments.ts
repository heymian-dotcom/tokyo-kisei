import { cleanNumber, knownFlight } from './operator.ts'
export type Dates = { airport: 'HND' | 'NRT'; depart: string; back: string }
export type Segment = { date: string; arrive: string; op: string; number: string; dep: string; arr: string }
const DAY = 86400000
const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const localDay = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 10)
export const plus = (date: string, n: number) =>
  new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10)
export function compare(depart: string, back: string, airport: string) {
  return (
    'https://www.skyscanner.com.hk/transport/flights/hkg/' +
    airport.toLowerCase() +
    '/' +
    depart.replaceAll('-', '') +
    '/' +
    back.replaceAll('-', '') +
    '?adultsv2=1&cabinclass=economy&currency=HKD&locale=zh-HK&market=HK&preferdirects=true&stops=!oneStop,!twoPlusStops&sortby=cheapest&rtn=1'
  )
}
export function validDate(s: string) {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    plus(s, 0) === s
  )
}
export const flightId = (s: unknown) =>
  typeof s === 'string' && /^[A-Z0-9]{2} ?\d{1,4}$/i.test(s) && !/^.. ?0+$/.test(s) ? cleanNumber(s) : ''
export const sameLeg = (x: Segment, y: Segment) =>
  x.number === y.number &&
  x.op === y.op &&
  x.date === y.date &&
  x.arrive === y.arrive &&
  x.dep === y.dep &&
  x.arr === y.arr
export type Point = { id?: string; date?: string; time?: string }
export function segment(
  p: Dates,
  i: 0 | 1,
  n: string,
  operator: string,
  start?: Point,
  end?: Point,
  duration?: number,
): Segment | undefined {
  const date = i ? p.back : p.depart,
    number = flightId(n)
  if (!number || !operator || number.slice(0, 2) !== operator || !validDate(date)) return
  const mapped = knownFlight(number, i)
  if ((mapped && mapped !== number) || knownFlight(number, i ? 0 : 1)) return
  if (
    !start ||
    !end ||
    start.id !== (i ? p.airport : 'HKG') ||
    end.id !== (i ? 'HKG' : p.airport) ||
    start.date !== date
  )
    return
  const dep = start.time,
    arr = end.time,
    clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  if (!dep || !arr || !clock.test(dep) || !clock.test(arr) || end.date !== plus(date, Number(arr < dep)))
    return
  const elapsed = minute(arr) - minute(dep) + (i ? 60 : -60) + (arr < dep ? 1440 : 0)
  if (elapsed < 150 || elapsed > 410 || (duration !== undefined && duration !== elapsed)) return
  return { number, op: operator, date, arrive: end.date, dep, arr }
}
export const restricted = (v: unknown) =>
  /separate tickets|self[- ]transfer|split (ticket|booking)|codeshare|code.share|members? only|credit card only|excluding tax|tax(?:es)? (?:are )?not included|rewards only|cardholders? only|premium economy|business class|first class/i.test(
    String(v ?? ''),
  )
