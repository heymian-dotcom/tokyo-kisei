const publicKey = 'YEa9k5s1D/3wqz96+Wsbd6dIMiSLH36lKBHsSFBp6ks='
const origin = 'https://heymian-dotcom.github.io'
const stateFile = 'board-v1.json'
const decoder = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const day = 86400000
const reply = (status, data) =>
  Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
const date = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s)
function valid(d, now) {
  const today = Math.floor((now + 28800000) / day) * day
  return (
    d &&
    ['NRT', 'HND'].includes(d.airport) &&
    date(d.depart) &&
    date(d.back) &&
    Date.parse(d.depart) > today &&
    Date.parse(d.depart) <= today + 90 * day &&
    d.back > d.depart &&
    Date.parse(d.back) <= Date.parse(d.depart) + 34 * day &&
    d.back < '2027-12-31'
  )
}
const id = (d) => [d.airport, d.depart, d.back].join('/')
async function authenticate(req, msg, now) {
  try {
    if (!Number.isSafeInteger(msg.at) || Math.abs(now - msg.at) > 60000) return false
    const key = await crypto.subtle.importKey('raw', decoder(publicKey), 'Ed25519', false, ['verify'])
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      decoder(req.headers.get('X-Signature') || ''),
      new TextEncoder().encode(JSON.stringify(msg)),
    )
  } catch {
    return false
  }
}
function acceptable(q, d, now) {
  return (
    q &&
    ['TeaFlight', 'Skyscanner'].includes(q.source) &&
    q.airport === d.airport &&
    Number.isFinite(q.price) &&
    q.price > 0 &&
    q.price <= 200000 &&
    Number.isSafeInteger(q.observedAt) &&
    Math.abs(q.observedAt - now) < 600000 &&
    Array.isArray(q.legs) &&
    q.legs.length === 2 &&
    q.legs.every(
      (l, i) =>
        l &&
        l.date === (i ? d.back : d.depart) &&
        date(l.arrive) &&
        /^[A-Z0-9]{2}\d{1,4}$/.test(l.number) &&
        l.number.startsWith(l.op) &&
        l.op.length === 2 &&
        l.op === q.legs[0].op &&
        [l.dep, l.arr].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)),
    )
  )
}
function processRequest(path, data, state, now) {
  const jobs = (state.jobs = state.jobs.filter((j) => j.until > now))
  const job = jobs.find((j) => id(j.d) === id(data))
  if (path === '/recent') {
    return [200, jobs.flatMap((j) => j.rows || []), false]
  }
  if (path === '/search') {
    if (job?.done && job.done > now - (job.rows.length ? 300000 : 45000))
      return job.rows.length ? [200, job.rows] : [503, { error: 'unavailable' }]
    if (job && !job.done) return [202, { status: job.lease ? 'checking' : 'queued', rows: job.rows }]
    if (state.paused > now || !(state.seen > now - 75000)) return [503, { error: 'offline' }]
    if (jobs.filter((j) => !j.done).length >= 4) return [429, { error: 'busy' }]
    if (job) jobs.splice(jobs.indexOf(job), 1)
    jobs.push({ d: data, until: now + 480000, rows: [] })
    return [202, { status: 'queued' }, true]
  }
  if (data.action === 'take') {
    const next = jobs.find((j) => !j.done && (!j.lease || j.lease < now))
    const heartbeat = !state.seen || now - state.seen >= 25000
    if (heartbeat) state.seen = now
    if (!next || state.paused > now) return [200, {}, heartbeat]
    next.token = crypto.randomUUID()
    next.until = next.lease = now + 240000
    return [200, { ...next.d, token: next.token }, true]
  }
  if (!job || !job.token || job.token !== data.token || job.done) return [409, { error: 'expired' }]
  if (
    !['progress', 'finish'].includes(data.action) ||
    !Array.isArray(data.rows) ||
    data.rows.length > 40 ||
    !data.rows.every((q) => acceptable(q, job.d, now))
  )
    return [400, { error: 'rows' }]
  state.seen = now
  if (data.rows.length) job.rows = data.rows
  if (data.action === 'finish') {
    if (data.pause) state.paused = now + 900000
    job.done = now
    job.until = now + (job.rows.length ? day : 45000)
    delete job.token
    state.jobs = jobs
      .filter((j) => !j.done)
      .concat(
        jobs
          .filter((j) => j.done)
          .sort((a, b) => b.done - a.done)
          .slice(0, 36),
      )
  }
  return [200, { ok: true }, true]
}
export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname
    if (req.method === 'GET' && path === '/')
      return reply(200, { name: '帰省びより', route: 'HKG ↔ HND / NRT' })
    const writer = path === '/agent'
    const search = path === '/search'
    if (req.method !== 'GET' && req.method !== 'POST') return reply(405, { error: 'method' })
    if (req.method === 'GET' ? path !== '/recent' : !writer && !search)
      return reply(404, { error: 'missing' })
    if (search && req.headers.get('Origin') !== origin) return reply(403, { error: 'origin' })
    const now = Date.now()
    let data = {}
    if (writer || search) {
      const max = writer ? 42000 : 160
      if (Number(req.headers.get('content-length')) > max) return reply(413, { error: 'length' })
      try {
        const s = await req.text()
        if (s.length > max) return reply(413, { error: 'length' })
        data = JSON.parse(s)
      } catch {
        return reply(400, { error: 'input' })
      }
      if (!data || typeof data !== 'object') return reply(400, { error: 'input' })
      if (writer && !(await authenticate(req, data, now))) return reply(403, { error: 'signature' })
      if (search && (Object.keys(data).length !== 3 || !valid(data, now)))
        return reply(400, { error: 'dates' })
    }
    for (let i = 0; i < 5; i++) {
      const file = await env.BUCKET.get(stateFile)
      const state = file ? await file.json() : { jobs: [] }
      const [status, payload, write] = processRequest(path, data, state, now)
      if (
        !write ||
        (await env.BUCKET.put(stateFile, JSON.stringify(state), {
          onlyIf: file ? { etagMatches: file.etag } : { etagDoesNotMatch: '*' },
        }))
      )
        return reply(status, payload)
    }
    return reply(429, { error: 'busy' })
  },
}
