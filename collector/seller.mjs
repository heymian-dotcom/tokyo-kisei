import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { launch, publicContext, readCarrier, operating, failureCode } from './find.mjs'
import { saleQuote } from './browser.ts'
import { sameLeg } from './segments.ts'
import { valid } from './market.mjs'

const file = new URL('../public/fares.json', import.meta.url)
export async function confirm(d, op) {
  if (!valid(d)) throw Error('dates')
  const browser = await launch()
  try {
    const ctx = await publicContext(browser)
    const [out, back, result] = await Promise.all([
      operating(ctx, d, 0),
      operating(ctx, d, 1),
      readCarrier(browser, d, op),
    ])
    if (!result.detail) return result
    const schedule = [out, back].map((rows, i) => {
      const matches = rows.filter((l) => sameLeg(l, result.legs[i]))
      return matches.length === 1 ? matches[0] : null
    })
    const q = saleQuote({ ...result.detail, market: result.legs, schedule }, Date.now())
    return q ? { ...q, source: 'TeaFlight' } : { reason: 'unmatched' }
  } finally {
    await browser.close()
  }
}
if (import.meta.main)
  for (const arg of process.argv.slice(2)) {
    const [airport, depart, back, op = 'UO'] = arg.split('/')
    let result
    try {
      result = await confirm({ airport, depart, back }, op)
    } catch (e) {
      result = { reason: failureCode(e) }
    }
    console.log(arg, result.price || result.reason)
    if (!result.price) {
      process.exitCode = 1
      if (result.reason === 'challenge') break
      continue
    }
    const rows = JSON.parse(readFileSync(file)).filter(
      (q) =>
        q.airport !== airport ||
        q.source !== 'TeaFlight' ||
        !q.legs.every((l, i) => sameLeg(l, result.legs[i])),
    )
    const temp = new URL('seller.tmp', file)
    writeFileSync(temp, JSON.stringify([...rows, result], null, 2) + '\n')
    renameSync(temp, file)
  }
