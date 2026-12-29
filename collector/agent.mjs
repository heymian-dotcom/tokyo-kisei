// Only a typed date pair can be requested. Never navigate to a user-supplied URL.
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { valid, market, failureCode } from './market.mjs'
export const endpoint = 'https://kisei-live.naoiyuki.chatgpt.site'
export async function serve() {
  const key = createPrivateKey(readFileSync(new URL('../.cache/agent.pem', import.meta.url)))
  async function send(msg) {
    const body = JSON.stringify({ ...msg, at: Date.now() })
    const response = await fetch(endpoint + '/agent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': sign(null, Buffer.from(body), key).toString('base64'),
      },
      body,
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (!response.ok) throw Error('service ' + response.status)
    return response.json()
  }
  for (;;) {
    try {
      const { airport, depart, back, token } = await send({ action: 'take' })
      const d = { airport, depart, back }
      if (!valid(d) || !/^[0-9a-f-]{36}$/.test(token)) {
        await sleep(9000)
        continue
      }
      let rows = [],
        pause = false
      const post = (action) => send({ ...d, token, action, rows, pause })
      const beat = setInterval(() => post('progress').catch(() => {}), 23000)
      try {
        rows = await market(d, async (partial) => {
          rows = partial
          await post('progress').catch(() => {})
        })
      } catch (e) {
        pause = failureCode(e) === 'challenge'
        console.log('Lookup ended:', failureCode(e))
      } finally {
        clearInterval(beat)
      }
      await post('finish').catch(async () => {
        await sleep(2000)
        await post('finish')
      })
      console.log('Completed', airport, rows.length, 'fares')
      if (pause) await sleep(900000)
    } catch (e) {
      console.log('Service unavailable', /^service \d+$/.test(e.message) ? e.message : '')
      await sleep(20000)
    }
  }
}
if (import.meta.main) await serve()
