import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { market, valid, failureCode } from './market.mjs'
const file = new URL('../public/fares.json', import.meta.url)
const pairs = process.argv.slice(2).map((a) => {
  const [airport, depart, back, extra] = a.split('/')
  const d = { airport, depart, back }
  if (extra !== undefined || !valid(d)) throw Error('Invalid dates or airport ' + a)
  return d
})
if (!pairs.length) throw Error('Use npm run refresh -- NRT/YYYY-MM-DD/YYYY-MM-DD')
for (const d of pairs) {
  try {
    const rows = await market(d)
    console.log(d, rows.length, rows[0]?.price)
    if (!rows.length) {
      process.exitCode = 1
      continue
    }
    const existing = JSON.parse(readFileSync(file)).filter(
      (q) =>
        q.airport !== d.airport ||
        q.source !== 'Skyscanner' ||
        q.legs[0].date !== d.depart ||
        q.legs[1].date !== d.back,
    )
    const temp = new URL('fares.tmp', file)
    writeFileSync(temp, JSON.stringify([...existing, ...rows], null, 2) + '\n')
    renameSync(temp, file)
  } catch (e) {
    console.log(d, failureCode(e))
    process.exitCode = 1
    if (failureCode(e) === 'challenge') break
  }
}
