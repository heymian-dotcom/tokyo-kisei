import {
  defaults,
  add,
  hkDate,
  weekday,
  plan,
  combine,
  cheapest,
  fewest,
  longest,
  byDate,
  recommended,
  dateKey,
  duration,
  key,
} from './plan.js'
const $ = (id) => document.getElementById(id)
const staticSite = Boolean(window.KISEI_OFFLINE) || location.protocol === 'file:' || location.hostname.endsWith('.github.io')
const priceAction = staticSite ? '最新価格を確認' : '価格を更新'
const dateHint = staticSite
  ? '取得済みの運賃を比較できます。最新の運賃は各空港のリンクからご確認ください。'
  : '出発が90日以内、復路が出発から34日以内の旅程で運賃の更新ができます。'
const icons = {
  heart:
    'M20.8 4.7c-2.5-2.4-6.4-2.1-8.8 1-2.4-3.1-6.3-3.4-8.8-1C.7 7.3 1 11.1 3.5 14L12 22l8.5-8c2.5-2.9 2.8-6.7.3-9.3Z',
  settings:
    'M9.5 2h5l.7 2.6 2 .9 2.5-1.1 2.4 4.1-2.2 2v3l2.2 2-2.4 4.1-2.5-1.1-2 .9-.7 2.6h-5l-.7-2.6-2-.9-2.5 1.1-2.4-4.1 2.2-2v-3l-2.2-2 2.4-4.1 2.5 1.1 2-.9z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  swap: 'M2 8h20l-5-5M22 16H2l5 5',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M7 2v6m10-6v6M3 11h18',
  case: 'M5 7h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V9q0-2 2-2 M8 7V4q0-1 1-1h6q1 0 1 1v3M3 12q9 4 18 0M12 13v3',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l6 6',
  x: 'M6 6l12 12M18 6 6 18',
  filter: 'M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  sort: 'M6 3v18m-4-4 4 4 4-4M18 21V3m-4 4 4-4 4 4',
  calc: 'M5 2h14q1 0 1 1v18q0 1-1 1H5q-1 0-1-1V3q0-1 1-1M8 7h8M8 12h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1m4 0h.1',
  plane: 'M2 14v-4l3 1h4L6 3h2l7 8h5q4 1 0 2h-5l-7 8H6l3-8H5z',
  tag: 'M3 3h9l10 10-9 9L3 12z M8 7a1 1 0 1 0 .1 0',
  leaf: 'M4 19C1 9 9 6 20 3c1 12-3 19-14 15M3 22l12-12',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  external: 'M14 3h7v7M21 3 10 14M11 5H4v15h15v-7',
  refresh: 'M21 11a9 9 0 1 0-2 7M21 4v7h-7',
}
const icon = (name, size = 19) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" fill="${name === 'plane' ? 'currentColor' : 'none'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach((el) => (el.outerHTML = icon(el.dataset.icon)))
const airports = { NRT: '成田', HND: '羽田' }
const airlines = {
  UO: '香港エクスプレス',
  HX: '香港航空',
  CX: 'キャセイパシフィック',
  NH: 'ANA',
  JL: '日本航空',
  HB: 'グレーターベイ航空',
  GK: 'ジェットスター・ジャパン',
}
const read = (name, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('kisei-' + name)) ?? fallback
  } catch {
    return fallback
  }
}
function save(name, value) {
  try {
    localStorage.setItem('kisei-' + name, JSON.stringify(value))
  } catch {
    toast('このブラウザでは設定を保存できません')
  }
}
const prefs = { ...defaults, ...read('prefs', {}) }
const fav = new Set(read('favorites', [])),
  compare = new Set()
let currency = read('currency', 'HKD'),
  showSaved = false,
  depart = '',
  back = '',
  limit = 8
let fares = [],
  byId = new Map(),
  pending = false
const blank = { op: '', red: false, budget: '', minStay: '', source: '' }
let filters = { ...blank }
const stamp = (t) =>
  new Date(t + 28800000).toISOString().slice(0, 16).replace('T', ' ').replaceAll('-', '/')
const day = (d) => Number(d.slice(5, 7)) + '/' + Number(d.slice(-2))
const date = (d) => day(d) + '（' + '日月火水木金土'[weekday(d)] + '）'
const num = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const money = (hkd, c = currency) =>
  (c === 'HKD' ? 'HK$' : '¥') + num(c === 'HKD' ? hkd : Math.round(hkd * prefs.rate))
const price = (q) =>
  `<strong class="price"><small>${currency === 'HKD' ? 'HK$' : '¥'}</small>${num(currency === 'HKD' ? q.total : Math.round(q.total * prefs.rate))}</strong>`
const other = (q) => (currency === 'HKD' ? '約 ' + money(q.total, 'JPY') : money(q.total, 'HKD'))
const trip = (q) => date(q.legs[0].date) + '<span class="dash">–</span>' + date(q.legs[1].date)
const stampLabel = (q) =>
  q.source === '手入力'
    ? '自分で入力した料金'
    : q.source === 'TeaFlight'
      ? '販売サイト確認価格'
      : '比較サイト参考価格'
const logo = (q) => {
  const op = q.legs[0].op
  return `<span class="airline">${op !== 'XX' && airlines[op] ? `<img src="air/${op}.png" alt="">` : ''}${airlines[op] || (op === 'XX' ? 'その他' : op)}</span>`
}
const star = (q) =>
  `<button data-fav="${q.id}" class="fav" aria-pressed="${fav.has(q.id)}" aria-label="${date(q.legs[0].date)} ${airports[q.airport]}便をお気に入りに登録・解除">${icon('heart', 20)}</button>`
const tag = (q) => `<span class="airport">${airports[q.airport]} ${q.airport}</span>`
const leave = (q) => `<span class="paid">${icon('case', 16)}有給 <b>${q.leave}</b>日</span>`
const flight = (l, i, q) =>
  `<div class="flight"><span>${i ? '復路' : '往路'}</span><b>${l.dep}</b> ${i ? q.airport : 'HKG'}<div class="line">${icon('plane', 14)}</div><b>${l.arr}${l.arrive !== l.date ? '<sup>+1</sup>' : ''}</b> ${i ? 'HKG' : q.airport}</div>`
const legs = (q) => q.legs.map((l, i) => flight(l, i, q)).join('')
const card = ({ q, label }, i) => `<article class="pick" data-open="${q.id}">
 <div class="top"><span class="badge b${i}">${icon(['tag', 'leaf', 'sun'][i], 16)}${label}</span>${star(q)}</div>
 <div class="trip">${trip(q)}</div>
 <div class="meta">${tag(q)}<span>${q.nights}泊</span>${leave(q)}</div>
 <div class="amount">${price(q)}<span>${other(q)}</span></div>
 <div class="times">香港発 ${q.legs[0].dep} <span>・</span> 香港着 ${day(q.legs[1].arrive)} ${q.legs[1].arr}${q.legs[1].arrive !== q.legs[1].date ? '<em> 翌日</em>' : ''}</div>
 <div class="bottom">${logo(q)}<button data-detail="${q.id}">詳細を見る ${icon('right', 15)}</button></div>
</article>`
const row = (q) => `<article class="row" data-open="${q.id}">
 <div class="identity">${logo(q)}<div class="trip">${trip(q)}</div><div class="meta">${tag(q)}<span>${q.nights}泊</span>${leave(q)}</div></div>
 <div class="legs">${legs(q)}</div>
 <div class="rowprice">${price(q)}<small>${stampLabel(q)}<br>${stamp(q.observedAt).slice(5)} 香港時間</small></div>
 <div class="actions">${star(q)}<label><input type="checkbox" data-compare="${q.id}" ${compare.has(q.id) ? 'checked' : ''}> 比較</label><button data-detail="${q.id}">詳細 ${icon('right', 14)}</button></div>
</article>`
const skyscanner = (airport, a, b) =>
  'https://www.skyscanner.com.hk/transport/flights/hkg/' +
  airport.toLowerCase() +
  '/' +
  a.replaceAll('-', '') +
  '/' +
  b.replaceAll('-', '') +
  '/?adultsv2=' +
  prefs.people +
  '&cabinclass=economy&currency=HKD&locale=ja-JP&market=HK&preferdirects=true&stops=!oneStop,!twoPlusStops&sortby=cheapest&rtn=1'
const external = (airport, a, b) =>
  `<a class="external" target="_blank" rel="noopener noreferrer" href="${skyscanner(airport, a, b)}">${airports[airport]}便をSkyscannerで確認 ${icon('external', 15)}</a>`
const selectedAirports = () => ($('airport').value ? [$('airport').value] : ['HND', 'NRT'])
const base = () => combine(fares).map((q) => plan(q, prefs))
function render() {
  const data = base()
  byId = new Map(data.map((q) => [q.id, q]))
  for (const id of [...fav, ...compare])
    if (!byId.has(id)) {
      fav.delete(id)
      compare.delete(id)
    }
  $('saved').setAttribute('aria-pressed', showSaved)
  $('count').hidden = fav.size === 0
  $('count').textContent = fav.size
  $('currency').value = currency
  $('period').textContent = depart ? day(depart) + ' – ' + day(back) : '日付指定なし'
  const sorted = data
    .filter((q) =>
      showSaved
        ? fav.has(q.id)
        : selectedAirports().includes(q.airport) &&
          (!depart || dateKey(q) === depart + '/' + back) &&
          q.leave <= Number($('leave').value) &&
          (!filters.op || q.legs[0].op === filters.op) &&
          (!filters.red || !q.late) &&
          (!filters.budget || q.total <= Number(filters.budget)) &&
          q.nights >= Number(filters.minStay) &&
          (!filters.source || q.source === filters.source),
    )
    .sort({ cheapest, fewest, longest, byDate }[$('sort').value])
  const both = depart && selectedAirports().length === 2
  const picks = both
    ? ['HND', 'NRT'].flatMap((ap) => {
        const q = sorted.filter((q) => q.airport === ap).sort(cheapest)[0]
        return q ? [{ q, label: airports[ap] + 'の最安値' }] : []
      })
    : recommended(sorted)
  const hide = showSaved || picks.length < (both ? 2 : 3)
  $('picks').classList.toggle('pair-picks', !!both)
  $('pickTitle').textContent = both ? '空港別の最安値' : 'おすすめの帰省プラン'
  if (!hide) {
    const dates = sorted.map((q) => q.legs[0].date).sort()
    const months = dates.map((d) => d.slice(0, 4) + '年' + Number(d.slice(5, 7)) + '月')
    const period =
      months[0] +
      (months[0] === months.at(-1)
        ? ''
        : '〜' +
          (dates.at(-1).slice(0, 4) === dates[0].slice(0, 4)
            ? months.at(-1).split('年')[1]
            : months.at(-1)))
    const difference = both ? Math.abs(picks[0].q.total - picks[1].q.total) : 0
    let insight = ''
    if (both) {
      const [less, more] = picks.map((p) => p.q).sort(cheapest)
      const saving = less.leave - more.leave
      if (saving > 0)
        insight =
          airports[more.airport] +
          'なら、あと' +
          money(difference) +
          'で有給を' +
          saving +
          '日節約できます。'
      else if (difference)
        insight =
          airports[less.airport] +
          'の方が' +
          money(difference) +
          '安く、' +
          (saving ? '有給も' + -saving + '日少なくて済みます。' : '有給日数は同じです。')
      else insight = '両空港とも同じ料金です。'
    }
    const old = picks.some((p) => Date.now() - p.q.observedAt > 172800000)
    $('range').innerHTML =
      period +
      '出発 ・ 大人' +
      prefs.people +
      '名 ・ 往復税込' +
      (prefs.baggage || prefs.hk || prefs.hnd || prefs.nrt ? '・追加費用込み' : '') +
      '（参考価格）' +
      (insight ? '<em>' + insight + '</em>' : '') +
      (old ? '<em>48時間以上前の記録を含みます</em>' : '')
  }
  $('highlights').hidden = hide
  $('picks').innerHTML = hide ? '' : picks.map(card).join('')
  $('resultTitle').innerHTML =
    (showSaved ? 'お気に入り' : 'すべての航空券') + ` <small>${sorted.length}件</small>`
  $('filters').hidden = showSaved
  $('filters').classList.toggle('active', Object.values(filters).some(Boolean))
  const latest = sorted.reduce((max, q) => Math.max(max, q.observedAt), 0)
  const stale = sorted.some((q) => Date.now() - q.observedAt > 172800000)
  const extra = prefs.baggage || prefs.nrt || prefs.hnd || prefs.hk
  $('summary').innerHTML =
    `<button id="adjust">${icon('calc', 16)} 大人${prefs.people}名・往復税込${extra ? '・追加費用込み' : ''}</button>${latest ? `<span>最終取得 ${stamp(latest)}（香港時間）</span>` : ''}${stale ? '<em>48時間以上前の記録を含みます</em>' : ''}<button id="manual">＋ 運賃を入力</button>${depart && !showSaved ? `<button id="live" ${pending ? 'disabled' : ''}>${icon('refresh', 15)}${priceAction}</button>` : ''}`
  $('list').innerHTML =
    sorted.slice(0, limit).map(row).join('') ||
    `<div class="empty">${showSaved ? 'ハートを押すと、ここに航空券を保存できます。' : '条件に合う運賃の記録がありません。'}<br><button id="reset">${showSaved ? '一覧に戻る' : '条件をリセット'}</button></div>`
  $('more').innerHTML =
    sorted.length > limit
      ? `<button id="next">さらに${Math.min(8, sorted.length - limit)}件表示 ${icon('down', 17)}</button>`
      : ''
  renderCompare()
}
function renderCompare() {
  $('compareBar').hidden = !compare.size
  $('compareBar').innerHTML =
    `<button id="clear">選択解除</button>${compare.size} / 3 件<button class="primary" id="comparison" ${compare.size < 2 ? 'disabled' : ''}>比較する</button>`
}
let timer
function toast(msg) {
  $('toast').hidden = false
  $('toast').textContent = msg
  clearTimeout(timer)
  timer = setTimeout(() => ($('toast').hidden = true), 2700)
}
function modal(title, html) {
  $('dialogTitle').textContent = title
  $('panel').innerHTML = html
  if (!$('modal').open) $('modal').showModal()
  $('modal').scrollTop = 0
}
function close() {
  $('modal').close()
}
function reset() {
  showSaved = false
  depart = back = ''
  $('airport').value = ''
  $('leave').value = '99'
  filters = { ...blank }
  limit = 8
  $('status').innerHTML = ''
  render()
}
function change() {
  showSaved = false
  limit = 8
  $('status').innerHTML = ''
  render()
}
function enterResults() {
  $('finder').scrollIntoView({ block: 'start', behavior: 'smooth' })
}
async function live() {
  if (!depart) return
  if (pending) {
    toast('検索中です。終了後にもう一度お試しください。')
    return
  }
  const pair = { depart, back },
    targets = selectedAirports()
  const unchanged = () =>
    pair.depart === depart &&
    pair.back === back &&
    targets.join() === selectedAirports().join() &&
    !showSaved
  const links = targets.map((t) => external(t, depart, back)).join(' ')
  if (
    depart > add(hkDate(), 90) ||
    duration(depart, back) > 34 ||
    back >= '2027-12-31' ||
    staticSite
  ) {
    $('status').innerHTML = '指定日の最新運賃は比較サイトでご確認ください。 ' + links
    return
  }
  pending = true
  const messages = []
  try {
    for (const airport of targets) {
      if (!unchanged()) break
      render()
      $('status').innerHTML =
        `<span class="spin"></span>${messages.join('　')} ${airports[airport]}便の運賃と時刻表を確認中…（1〜2分程度） ${links}`
      try {
        let response
        const start = Date.now()
        do {
          if (!unchanged()) return
          if (Date.now() - start > 180000) throw Error()
          response = await fetch('/api/search?' + new URLSearchParams({ ...pair, airport }), {
            method: 'POST',
            headers: { 'X-Kisei': '1' },
            signal: AbortSignal.timeout(20000),
          })
          if ([202, 429].includes(response.status)) await new Promise((done) => setTimeout(done, 2500))
        } while ([202, 429].includes(response.status))
        if (!response.ok) throw Error()
        const rows = await response.json()
        if (!rows.length) throw Error()
        fares.push(...rows)
        save('recent', combine([...read('recent', []), ...rows]).slice(-350))
        messages.push(airports[airport] + ' ' + rows.length + '件を取得')
      } catch {
        messages.push(airports[airport] + 'は更新できませんでした。取得済みの記録のみ表示します。')
      }
    }
  } finally {
    pending = false
    render()
    if (unchanged()) $('status').innerHTML = messages.join('　') + ' ' + links
  }
}
const input = (name, title, value, type = 'number', attr = 'min="0" max="1000000" step="0.01" required') =>
  `<label>${title}<input name="${name}" type="${type}" value="${value}" ${attr}></label>`
function settings(kind) {
  let html, title
  const number = (name, label, attributes) => input(name, label, prefs[name], 'number', attributes)
  if (kind === 'work') {
    title = '勤務設定'
    html = `<p>香港時間で入力してください。土日・香港の祝日は休みとして計算します。</p>
   <div class="pair">${input('start', '始業', prefs.start, 'time', 'required')}${input('end', '終業', prefs.end, 'time', 'required')}</div>
   ${number('outbound', '会社を出てから離陸まで（分）', 'min="0" max="720" required')}
   <small>空港への移動と搭乗手続きの合計。初期値は75分＋120分です。</small>
   ${number('inbound', '香港着陸から出社まで（分）', 'min="0" max="720" required')}
   <small>入国審査、荷物の受け取り、会社までの移動を含めます。</small>`
  } else if (kind === 'budget') {
    title = '費用の設定'
    html = `<p>追加費用はすべて1名あたりの往復分です。航空券に含まれる分は0のままにしてください。</p>
   <div class="pair">${number('people', '大人（名）', 'min="1" max="8" required')}${number('rate', '1 HKD あたりの円', 'min="0.001" max="1000" step="0.001" required')}</div>
   <small>初期レートは <a href="https://api.frankfurter.dev/v1/2026-12-28?base=HKD&symbols=JPY" target="_blank" rel="noopener">2026/12/28 Frankfurter</a> の20.739円です。</small>
   <div class="pair">${number('hnd', '羽田からの交通費（円）')}${number('nrt', '成田からの交通費（円）')}</div>
   ${number('hk', '香港側の空港交通費（HK$）')}
   ${number('baggage', '追加の手荷物料金など（HK$）')}
   <small>複数名の見積もりは1名分の運賃に人数を掛けた概算です。</small>`
  } else {
    title = '絞り込み'
    html = `<label>航空会社<select name="op"><option value="">すべて</option>${[...new Set(base().map((q) => q.legs[0].op))].map((op) => `<option value="${op}" ${op === filters.op ? 'selected' : ''}>${airlines[op] || (op === 'XX' ? 'その他' : op)}</option>`).join('')}</select></label>
  ${input('minStay', '最低宿泊数', filters.minStay, 'number', 'min="0" max="34" placeholder="指定なし"')}
  ${input('budget', '合計金額の上限（HK$）', filters.budget, 'number', 'min="0" step="0.01" placeholder="指定なし"')}
  <label class="check"><input name="red" type="checkbox" ${filters.red ? 'checked' : ''}>深夜便を除く（翌日着・午前6時前の出発）</label>
  <label class="check"><input name="source" type="checkbox" value="TeaFlight" ${filters.source ? 'checked' : ''}>販売サイトで確認した価格のみ</label>`
  }
  modal(
    title,
    `<form class="settings" id="settings">${html}<p id="error" role="alert"></p><div class="buttons"><button type="button" id="restore">初期値に戻す</button><button class="primary">適用する</button></div></form>`,
  )
  $('restore').onclick = () => {
    for (const field of $('settings').elements) {
      if (!field.name) continue
      if (field.type === 'checkbox') field.checked = false
      else field.value = defaults[field.name] ?? ''
    }
  }
  $('settings').onsubmit = (e) => {
    e.preventDefault()
    const r = Object.fromEntries(new FormData(e.target))
    if (r.end && r.start >= r.end) {
      $('error').textContent = '終業は始業より後の時刻にしてください。'
      return
    }
    if (kind === 'filters') {
      filters = { ...blank, ...r }
      showSaved = false
    } else {
      for (const [k, v] of Object.entries(r)) prefs[k] = typeof defaults[k] === 'number' ? Number(v) : v
      save('prefs', prefs)
    }
    limit = 8
    close()
    render()
  }
}
function dates() {
  const today = hkDate(),
    minDate = add(today, 1)
  const groups = new Map()
  for (const q of base().sort(byDate)) {
    const k = dateKey(q)
    if (!groups.has(k)) groups.set(k, {})
    const g = groups.get(k)
    if (!g[q.airport] || q.total < g[q.airport].total) g[q.airport] = q
  }
  const rows = [...groups]
    .map(([pair, group]) => {
      const [a, b] = pair.split('/')
      return `<button type="button" data-dates="${pair}"><span>${day(a)} – ${day(b)}</span>${['HND', 'NRT'].map((ap) => `<span>${group[ap] ? money(group[ap].total) : '—'}</span>`).join('')}</button>`
    })
    .join('')
  modal(
    '往復の日付を選択',
    `<form id="when" class="settings">
  <div class="pair">${input('depart', '香港を出発', depart, 'date', `required min="${minDate}" max="2027-12-30"`)}${input('back', '東京を出発', back, 'date', `required min="${add(minDate, 1)}" max="2027-12-31"`)}</div>
  <small>${dateHint}</small>
  <div class="buttons"><button type="button" id="any">日付指定なし</button><button class="primary">日付を決定</button></div>
  <h3>取得済みの日程と最安値</h3>
  <div class="dates"><div><span>往路 – 復路</span><span>羽田</span><span>成田</span></div>${rows}</div></form>`,
  )
  const form = $('when')
  function set(a, b) {
    depart = a
    back = b
    close()
    change()
    if (staticSite && depart) live()
  }
  $('any').onclick = () => set('', '')
  form
    .querySelectorAll('[data-dates]')
    .forEach((btn) => (btn.onclick = () => set(...btn.dataset.dates.split('/'))))
  form.depart.onchange = () => {
    if (!form.depart.value) return
    form.back.min = add(form.depart.value, 1)
    if (form.back.value < form.back.min) form.back.value = ''
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    if (form.depart.value >= form.back.value) {
      form.back.min = add(form.depart.value, 1)
      form.reportValidity()
      return
    }
    set(form.depart.value, form.back.value)
  }
}
const item = (label, value) => `<div class="item"><span>${label}</span><strong>${value}</strong></div>`
function detail(q) {
  const [a, b] = q.legs
  const bags = q.bagInfo?.map((v) => v.split('/')[1])
  const info =
    bags && bags.every((v) => v !== '?')
      ? '預け荷物（往路・復路） ' + bags.join(' kg / ') + ' kg'
      : q.carryOn === 0
        ? '身の回り品のみ。機内持込手荷物・預け荷物は別料金です。'
        : '手荷物の条件は予約先でご確認ください。'
  modal(
    airports[q.airport] + '（' + q.airport + '）往復',
    `<div class="details">
  <div class="top">${logo(q)}${star(q)}</div>
  <div class="trip">${a.date.slice(0, 4)}年 ${trip(q)}</div>
  <div class="meta"><span>東京 ${q.nights}泊</span>${leave(q)}</div>
  <div class="stay">東京滞在 ${Math.floor(q.hours)}時間${Math.round(q.hours * 60) % 60 || ''}${Math.round(q.hours * 60) % 60 ? '分' : ''}（到着から出発まで）</div>
  ${q.hours < 12 ? '<p><em>短い滞在です。入国・出国手続きと空港からの移動時間をご確認ください。</em></p>' : ''}
  <div class="legs">${q.legs.map((l, i) => flight(l, i, q) + `<small>${date(l.date)} ${q.source === '手入力' ? '手入力' : l.number} ・ 直行便${l.date !== l.arrive ? ' ・ ' + day(l.arrive) + ' 着' : ''}</small>`).join('')}</div>
  <div class="amount">${price(q)}<span>${other(q)}</span></div>
  <small>大人${prefs.people}名の見積もり ｜ ${stampLabel(q)} · ${q.source}<br>${stamp(q.observedAt)} 取得（香港時間）</small>
  ${item('往復航空券（1名・税込）', money(q.price, 'HKD'))}
  ${q.base ? `<small>運賃 HK$${num(q.base)} ＋ 税金・手数料 HK$${num(q.taxes)}</small>` : ''}
  ${item('香港の交通費・手荷物等（1名）', money(prefs.hk + prefs.baggage, 'HKD'))}
  ${item(airports[q.airport] + 'の往復交通費（1名）', '¥' + num(q.local))}
  <small>${info} 1 HKD ≈ ${prefs.rate}円</small>
  <button id="editBudget">${icon('calc', 16)} 費用の設定</button>
  <h3>有給休暇 ${q.leave}日</h3>
  <p>香港での勤務時間は${prefs.start}〜${prefs.end}。${day(q.start)} ${q.required}までに会社を出発し、帰りは${day(q.finish)} ${q.ready}に出社できる想定です。</p>
  ${q.days.map((d) => item(date(d.date), d.kind === '有給休暇' ? '<em>有給休暇</em>' : d.kind)).join('')}
  ${q.provisional ? '<p>2028年の祝日は未反映です。</p>' : ''}
  <button id="editWork">${icon('settings', 16)} 勤務設定</button>
  <p>運賃・空席は変動します。予約先で便名、日付、手荷物、最終金額をご確認ください。</p>
  ${q.source === '手入力' ? '<button id="remove">入力した運賃を削除</button>' : ''}
  ${external(q.airport, a.date, b.date)}
  <button id="copyTrip">旅程と航空券代をコピー</button><textarea id="shareText" hidden readonly aria-label="旅程と航空券代"></textarea>
  <button id="recheck">${icon('refresh', 16)}${staticSite ? 'この日程で両空港を比較' : 'この日程で両空港を再検索'}</button>
 </div>`,
  )
  if ($('remove'))
    $('remove').onclick = () => {
      fares = fares.filter((x) => key(x) !== q.id || x.source !== '手入力')
      save(
        'custom',
        fares.filter((x) => x.source === '手入力'),
      )
      close()
      render()
    }
  $('copyTrip').onclick = async () => {
    const route = ['HKG', q.airport, 'HKG']
    const text = [
      '香港 ⇄ 東京・' + airports[q.airport] + ' ｜ ' + (airlines[a.op] || '直行便'),
      ...q.legs.map(
        (l, i) =>
          `${l.date} ${route[i]} ${l.dep} → ${route[i + 1]} ${l.arr}${l.date !== l.arrive ? '（翌日）' : ''} ${q.source === '手入力' ? '' : l.number}`,
      ),
      '往復税込・大人1名 ' +
        money(q.price, 'HKD') +
        '（' +
        q.source +
        '、' +
        stamp(q.observedAt) +
        ' 香港時間）',
      '最新価格・空席は予約先でご確認ください。',
    ].join('\n')
    const button = $('copyTrip'),
      area = $('shareText')
    try {
      await navigator.clipboard.writeText(text)
      button.textContent = 'コピーしました'
    } catch {
      area.value = text
      area.hidden = false
      area.select()
      button.textContent = '下の旅程を選択してコピーできます'
    }
  }
  $('editBudget').onclick = () => settings('budget')
  $('editWork').onclick = () => settings('work')
  $('recheck').onclick = () => {
    close()
    reset()
    depart = a.date
    back = b.date
    change()
    enterResults()
    live()
  }
}
function comparison() {
  const list = [...compare].map((id) => byId.get(id)).sort(cheapest)
  const first = list[0]
  modal(
    '航空券を比較',
    `<div class="compare">${list
      .map(
        (q) => `<div>
  <strong>${airports[q.airport]} ${trip(q)}</strong>${logo(q)}
  ${item('合計', money(q.total) + '（' + (q.total === first.total ? '最安' : '+' + money(q.total - first.total)) + '）')}
  ${item('有給休暇', q.leave + '日')}${item('東京滞在', q.nights + '泊・約' + Math.round(q.hours) + '時間')}
  ${q.legs.map((l) => item(q.source === '手入力' ? '手入力' : l.number, l.dep + ' – ' + l.arr + (l.date !== l.arrive ? ' +1' : ''))).join('')}
  <button data-detail="${q.id}">詳細を見る ${icon('right', 15)}</button></div>`,
      )
      .join('')}</div>`,
  )
}
function about() {
  modal(
    '計算方法とデータ',
    `<div class="details"><h3>運賃</h3>
 <p>大人1名の香港発・東京往復直行便（エコノミー、諸税込み）を比較します。往復とも同じ東京の空港を利用します。TeaFlight は販売ページで確認した金額、Skyscanner は検索結果の参考価格です。後者の便名は運航時刻表と航空会社・時刻が一意に一致したものです。</p>
 <p>取得日時は香港時間です。取得した範囲での比較で、現在の最安値や空席を保証するものではありません。サーバー版では日付を指定して「航空券を探す」を押すと、比較サイトの価格を更新します。直近5分以内の検索結果は再利用します。GitHub Pages 版とダウンロード版では比較サイトのリンクから最新運賃を確認できます。</p>
 <h3>合計金額</h3><p>航空券に香港・東京の往復交通費と手荷物等の追加費用を足し、人数を掛けます。初期設定では航空券のみです。宿泊費や食費は含みません。宿泊数は東京到着日から東京出発日までの日付の差です。</p>
 <h3>有給日数</h3><p>香港の月〜金の勤務時間に移動・滞在が少しでも重なると、1日分の有給を計上します。出発前の移動・手続きと到着後の移動も含みます。土日と<a target="_blank" rel="noopener" href="https://www.gov.hk/en/about/abouthk/holiday/2027.htm">香港の祝日（2027年末まで）</a>は除きます。</p>
 <h3>おすすめ</h3><p>異なる日程から、合計が最安の便、残りで有給日数が最少の便、残りで滞在1時間あたりの費用が最も安い便を選びます。</p>
 <p>設定とお気に入りはこのブラウザに保存します。運賃の検索時に送信するのは空港と日付のみです。</p></div>`,
  )
}
for (let n = 1; n <= 25; n++) $('leave').add(new Option(n + '日以内', n))
document.querySelector('.brand').onclick = (e) => {
  e.preventDefault()
  reset()
  window.scrollTo({ top: 0 })
}
$('airport').onchange = $('leave').onchange = change
$('sort').onchange = () => {
  limit = 8
  render()
}
$('dates').onclick = dates
$('currency').onchange = (e) => {
  currency = e.target.value
  save('currency', currency)
  render()
}
$('finder').onsubmit = (e) => {
  e.preventDefault()
  change()
  enterResults()
  if (depart) live()
}
$('saved').onclick = () => {
  showSaved = !showSaved
  limit = 8
  $('status').innerHTML = ''
  render()
  enterResults()
}
$('saved').setAttribute('aria-label', 'お気に入り')
$('work').setAttribute('aria-label', '勤務設定')
$('work').onclick = () => settings('work')
$('budget').onclick = () => settings('budget')
$('filters').onclick = () => settings('filters')
$('close').onclick = close
$('about').onclick = about
$('modal').addEventListener('click', (e) => {
  if (e.target !== $('modal')) return
  const box = $('modal').getBoundingClientRect()
  if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
    close()
})
document.addEventListener('change', (e) => {
  const id = e.target.dataset.compare
  if (!id) return
  if (compare.has(id)) compare.delete(id)
  else if (compare.size === 3) {
    e.target.checked = false
    toast('比較は3件までです')
  } else compare.add(id)
  renderCompare()
})
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button')
  if (btn) {
    const id = btn.dataset.fav
    if (id) {
      if (fav.has(id)) fav.delete(id)
      else fav.add(id)
      save('favorites', [...fav])
      render()
      btn.setAttribute('aria-pressed', fav.has(id))
      return
    }
    if (btn.dataset.detail) {
      detail(byId.get(btn.dataset.detail))
      return
    }
    switch (btn.id) {
      case 'next':
        limit += 8
        render()
        break
      case 'manual':
        manual()
        break
      case 'adjust':
        settings('budget')
        break
      case 'reset':
        reset()
        break
      case 'live':
        live()
        break
      case 'clear':
        compare.clear()
        render()
        break
      case 'comparison':
        comparison()
        break
    }
    return
  }
  const article = e.target.closest('[data-open]')
  if (article && !e.target.closest('input,label')) detail(byId.get(article.dataset.open))
})
async function init() {
  try {
    const stored = window.KISEI_OFFLINE || (await (await fetch('fares.json')).json())
    fares = [...stored, ...read('recent', []), ...read('custom', [])]
    render()
  } catch {
    $('status').textContent = 'データを読み込めませんでした。ページを再読み込みしてください。'
  }
}
init()
function manual() {
  const minDate = add(hkDate(), 1)
  modal(
    '運賃を入力',
    `<form class="settings" id="manualForm">
  <p>予約サイトで見つけた直行便を追加して、有給日数と費用を比較できます。時刻は現地時間で入力してください。</p>
  <div class="pair"><label>東京の空港<select name="airport"><option value="HND">羽田</option><option value="NRT">成田</option></select></label>
  <label>航空会社<select name="op">${Object.entries(airlines)
    .map(([code, name]) => `<option value="${code}">${name}</option>`)
    .join('')}<option value="XX">その他</option></select></label></div>
  ${input('price', '大人1名の往復税込運賃（HK$）', '', 'number', 'min="0.01" max="200000" required step="0.01"')}
  ${input('depart', '往路の出発日', depart, 'date', `required min="${minDate}" max="2027-12-30"`)}
  <div class="pair">${input('a', '香港発', '', 'time', 'required')}${input('b', '東京着', '', 'time', 'required')}</div>
  ${input('back', '復路の出発日', back, 'date', `required min="${add(minDate, 1)}" max="2027-12-31"`)}
  <div class="pair">${input('c', '東京発', '', 'time', 'required')}${input('d', '香港着', '', 'time', 'required')}</div>
  <p id="error" role="alert"></p><button class="primary">計算して保存</button></form>`,
  )
  const form = $('manualForm')
  form.elements.airport.value = $('airport').value || 'HND'
  form.onsubmit = (e) => {
    e.preventDefault()
    const v = Object.fromEntries(new FormData(form))
    const now = Date.now()
    const leg = (date, dep, arr, i) => ({
      op: v.op,
      number: v.op + 'M' + now + i,
      date,
      arrive: add(date, Number(arr < dep)),
      dep,
      arr,
    })
    const legs = [leg(v.depart, v.a, v.b, 0), leg(v.back, v.c, v.d, 1)]
    const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
    const ok = legs.every((l, i) => {
      const elapsed = minutes(l.arr) - minutes(l.dep) + duration(l.date, l.arrive) * 1440 + (i ? 60 : -60)
      return elapsed >= 150 && elapsed <= 410
    })
    if (!ok || v.depart >= v.back || (legs[0].arrive === v.back && v.b >= v.c)) {
      $('error').textContent =
        '直行便の所要時間と日付の前後関係をご確認ください。東京は香港より1時間進んでいます。'
      return
    }
    const q = { legs, airport: v.airport, price: Number(v.price), source: '手入力', observedAt: now }
    fares.push(q)
    save(
      'custom',
      fares.filter((x) => x.source === '手入力'),
    )
    reset()
    depart = v.depart
    back = v.back
    render()
    detail(byId.get(key(q)))
  }
}
