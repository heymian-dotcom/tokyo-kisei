import { launch, publicContext, operating, search, failureCode } from './find.mjs'
import { isPair } from './browser.ts'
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
    rows.push({ airport: d.airport, source: 'Skyscanner', legs, price: card.price, observedAt })
  }
  return rows
}
export async function market(d) {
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
    return matchCards(d, cards, [out, back], observedAt)
  } finally {
    await browser.close()
  }
}
export { failureCode }
