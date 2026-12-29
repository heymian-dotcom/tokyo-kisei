import {
  airlineCards,
  launch,
  publicContext,
  operating,
  search,
  toggleChecked,
  receipt,
  failureCode,
} from './find.mjs'
import { isPair, saleQuote } from './browser.ts'
import { localDay } from './segments.ts'
import { coveredThrough } from './holidays.ts'

export function valid(d) {
  return isPair(d, localDay(Date.now())) && d.back < coveredThrough
}

// Only an unambiguous exact timetable match can supply a flight number.
// The price always refers to a complete return result, never two combined fares.
export function matchCards(d, cards, calendar, observedAt) {
  const rows = []
  for (const card of cards) {
    if (card.operators[0] !== card.operators[1]) continue
    const legs = calendar.map((day, i) => {
      const matches = day.filter(
        (l) =>
          l.date === (i ? d.back : d.depart) &&
          l.op === card.operators[i] &&
          l.dep === card.times[i * 2] &&
          l.arr === card.times[i * 2 + 1],
      )
      return matches.length === 1 ? matches[0] : null
    })
    if (
      legs.length !== 2 ||
      legs.some((x) => !x) ||
      legs[0].arrive > legs[1].date ||
      (legs[0].arrive === legs[1].date && legs[0].arr >= legs[1].dep)
    )
      continue
    rows.push({
      airport: d.airport,
      source: 'Skyscanner',
      legs,
      price: card.price,
      observedAt,
      ...(card.bagProduct === 'checked' && typeof card.cabinIncluded === 'boolean'
        ? { bagProduct: 'checked', cabinIncluded: card.cabinIncluded }
        : {}),
    })
  }
  return rows
}
// Check the four principal operators first, then Narita-specific services.
// Reserve room in the public response for each carrier in both fare types.
export function serving(airport, calendar) {
  const ops = ['UO', 'CX', 'JL', 'NH', ...(airport === 'NRT' ? ['HX', 'HB', 'GK'] : [])]
  return ops.filter((op) => calendar.every((day) => day.some((l) => l.op === op)))
}
function groupRows(rows) {
  const groups = Map.groupBy(rows, (q) => q.legs[0].op + (q.bagProduct || ''))
  const ordered = [...groups.values()]
  return [...ordered.map((group) => group[0]), ...ordered.flatMap((group) => group.slice(1))].slice(0, 40)
}

export async function market(d, report = () => {}, bagsOnly = false) {
  if (!valid(d)) throw Error('dates')
  const browser = await launch()
  // Bound slow provider navigations within the shared 240-second lease.
  const timeout = setTimeout(() => browser.close().catch(() => {}), 216000)
  try {
    const ctx = await publicContext(browser)
    const page = await ctx.newPage()
    const [{ cards, observedAt }, out, back] = await Promise.all([
      search(page, d).then((cards) => ({ cards, observedAt: Date.now() })),
      operating(ctx, d, 0),
      operating(ctx, d, 1),
    ])
    const calendar = [out, back]
    const rows = matchCards(d, cards, calendar, observedAt).slice(0, 15)
    // Some first pages only show mixed airlines or marketed connections.
    if (!rows.length) {
      for (const op of serving(d.airport, calendar)) {
        try {
          const direct = await airlineCards(page, d, op, false)
          rows.push(...matchCards(d, direct, calendar, Date.now()).slice(0, 15))
          if (rows.length) break
        } catch (e) {
          if (failureCode(e) === 'challenge') throw e
        }
      }
      if (!rows.length) return []
    }
    const send = () => report(groupRows(rows))
    await send()
    if (bagsOnly) return matchCards(d, await toggleChecked(page, d, true), calendar, Date.now()).slice(0, 15)
    const firstOp = rows[0].legs[0].op
    const others = serving(d.airport, calendar).filter((op) => op !== firstOp)
    // Settle each airline independently. Public result lists may include
    // alternative carriers below the selected operator's own itineraries.
    async function extend(withBag, deadline) {
      let filtered = false
      for (const op of others) {
        if (Date.now() >= deadline) break
        if (rows.some((q) => q.legs[0].op === op && Boolean(q.bagProduct) === withBag)) continue
        try {
          filtered = true
          const list = await airlineCards(page, d, op, withBag)
          const matches = matchCards(d, list, calendar, Date.now()).slice(0, 4)
          if (matches.length) {
            rows.push(...matches)
            await send()
          }
        } catch (e) {
          if (failureCode(e) === 'challenge') throw e
        }
      }
      // Return to the original results before switching the baggage
      // filter or opening a seller. Re-read the card index after sorting.
      if (filtered) await airlineCards(page, d, firstOp, withBag)
    }
    let normal
    try {
      await extend(false, Date.now() + 30000)
      const withBag = await toggleChecked(page, d, true)
      const additional = matchCards(d, withBag, calendar, Date.now()).slice(0, 15)
      if (additional.length) {
        rows.push(...additional)
        await send()
      }
      await extend(true, Date.now() + 30000)
      normal = await toggleChecked(page, d, false)
    } catch (error) {
      if (failureCode(error) === 'challenge') throw error
      // Optional products can be unavailable. Use a fresh base list for
      // seller verification, never an index from a different results view.
      try {
        normal = await search(page, d, true)
      } catch (e) {
        if (failureCode(e) === 'challenge') throw e
        return groupRows(rows)
      }
    }
    const schedule = rows[0].legs
    const card = normal.find((c) =>
      schedule.every(
        (l, i) => l.op === c.operators[i] && l.dep === c.times[2 * i] && l.arr === c.times[2 * i + 1],
      ),
    )
    if (!card) return groupRows(rows)
    try {
      const data = await receipt(page, d, card)
      const sale = saleQuote({ ...data, schedule }, Date.now())
      if (sale) return groupRows([{ ...sale, source: 'TeaFlight' }, ...rows.slice(1)])
    } catch (error) {
      if (failureCode(error) === 'challenge') throw error
      // An unavailable seller cannot invalidate an independently verified quote.
      console.log('Baggage confirmation unavailable:', failureCode(error))
    }
    return groupRows(rows)
  } finally {
    clearTimeout(timeout)
    await browser.close()
  }
}
export { failureCode }
