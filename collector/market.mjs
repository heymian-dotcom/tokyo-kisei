import { launch, publicContext, operating, search, toggleChecked, receipt, failureCode } from './find.mjs'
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
export async function market(d, report = () => {}, bagsOnly = false) {
  if (!valid(d)) throw Error('dates')
  const browser = await launch()
  try {
    const ctx = await publicContext(browser)
    const page = await ctx.newPage()
    const [{ cards, observedAt }, out, back] = await Promise.all([
      search(page, d).then((cards) => ({ cards, observedAt: Date.now() })),
      operating(ctx, d, 0),
      operating(ctx, d, 1),
    ])
    const rows = matchCards(d, cards, [out, back], observedAt).slice(0, 20)
    if (!rows.length) return []
    await report(rows)
    let normal = cards
    try {
      const checked = await toggleChecked(page, d, true)
      const additional = matchCards(d, checked, [out, back], Date.now()).slice(0, 18)
      if (bagsOnly) return additional
      if (additional.length) {
        rows.push(...additional)
        await report(rows)
      }
      normal = await toggleChecked(page, d, false)
    } catch (error) {
      if (failureCode(error) === 'challenge' || bagsOnly) throw error
      // Ensure the normal results are back before opening the regular fare.
      normal = await search(page, d, true).catch((e) => {
        if (failureCode(e) === 'challenge') throw e
        return []
      })
    }
    const schedule = rows[0].legs
    const card = normal.find((c) =>
      schedule.every(
        (l, i) => l.op === c.operators[i] && l.dep === c.times[2 * i] && l.arr === c.times[2 * i + 1],
      ),
    )
    if (!card) return rows
    try {
      const data = await receipt(page, d, card)
      const sale = saleQuote({ ...data, schedule }, Date.now())
      if (sale) return [{ ...sale, source: 'TeaFlight' }, ...rows.slice(1)]
    } catch (error) {
      if (failureCode(error) === 'challenge') throw error
      // An unavailable seller cannot invalidate an independently verified quote.
      console.log('Baggage confirmation unavailable:', failureCode(error))
    }
    return rows
  } finally {
    await browser.close()
  }
}
export { failureCode }
