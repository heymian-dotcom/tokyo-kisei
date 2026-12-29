'use strict'
// Date-only arithmetic. Travel dates are local to the departure airport, even
// for a browser outside Hong Kong. Never parse them as local midnight.
globalThis.kiseiCalendar = (() => {
  const iso = (t) => new Date(t).toISOString().slice(0, 10)
  const add = (d, n) => iso(Date.parse(d) + n * 86400000)
  const weekday = (d) => new Date(d).getUTCDay()
  const names = '日月火水木金土'
  const month = (d, n = 0) => iso(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1))
  const title = (d) => d.slice(0, 4) + '年' + Number(d.slice(5, 7)) + '月'
  const label = (d) => Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日 (' + names[weekday(d)] + ')'
  const clamp = (d, lo, hi) => (d < lo ? lo : d > hi ? hi : d)
  function limits(today) {
    return { min: add(today, 1), lastStart: add(today, 90), lastEnd: add(today, 124) }
  }
  // A drag can run in either direction. Two taps use the usual travel-site
  // convention: an earlier tap while choosing a return restarts the trip.
  function dragRange(anchor, tip, bounds) {
    const a = anchor < tip ? anchor : tip,
      b = anchor < tip ? tip : anchor
    if (a < bounds.min || a > bounds.lastStart || b > add(a, 34)) return null
    return [a, a === b ? '' : b]
  }
  function tapRange(start, end, day, bounds) {
    if (start && !end && day > start) return dragRange(start, day, bounds)
    return dragRange(day, day, bounds)
  }
  function monthDays(first, compact) {
    const offset = weekday(first),
      next = month(first, 1)
    const length = compact
      ? 42
      : Math.ceil((offset + (Date.parse(next) - Date.parse(first)) / 86400000) / 7) * 7
    return Array.from({ length }, (_, i) => {
      const d = add(first, i - offset)
      return compact || (d >= first && d < next) ? d : ''
    })
  }

  function mount(root, { today, change, describe, signal }) {
    const find = (id) => root.querySelector('#' + id)
    const grid = find('months'),
      prev = find('prevMonth'),
      next = find('nextMonth')
    const help = find('rangeHelp'),
      clear = find('clearRange')
    const narrow = window.matchMedia('(max-width: 760px)')
    let asOf,
      bounds,
      start = '',
      end = '',
      page,
      focusDay,
      days = []
    let pointer = null,
      edgeTimer,
      edge = 0
    const count = () => (narrow.matches ? 1 : 2)
    const minPage = () => month(bounds.min)
    // Avoid pages consisting entirely of unavailable days. Once a departure
    // is chosen its return can be up to 34 nights beyond the departure limit.
    function maxPage() {
      if (pointer || selected()) return month(add(pointer?.anchor || start, 34), 1 - count())
      const last = month(bounds.lastStart)
      return end && month(end, 1 - count()) > last ? month(end, 1 - count()) : last
    }
    const validStart = (d) => d >= bounds.min && d <= bounds.lastStart
    const selected = () => start && !end
    const selectable = (d) => (selected() && d > start ? d <= add(start, 34) : validStart(d))
    const inside = (a, b, d) => d === a || (!!b && d > a && d <= b)
    const cell = (d) => days.find((el) => el.dataset.day === d)
    const setText = (el, text) => {
      if (el.textContent !== text) el.textContent = text
    }
    function display(a = start, b = end) {
      setText(find('goLabel'), a ? label(a) : '往路を選択')
      setText(find('backLabel'), b ? label(b) : '復路を選択')
      describe(a, b)
      const picking = a && !b
      root.classList.toggle('waiting', !!picking)
      for (const el of days) {
        const d = el.dataset.day,
          first = d === a,
          last = d === b
        el.classList.toggle('firstDay', first)
        el.classList.toggle('lastDay', last)
        el.classList.toggle('inRange', !!b && d >= a && d <= b)
      }
    }
    function sync() {
      if (pointer) return
      if (page > maxPage()) {
        render()
        return
      }
      prev.disabled = page <= minPage()
      next.disabled = page >= maxPage()
      display()
      clear.disabled = !start
      setText(
        help,
        selected() ? '復路を選択してください（往路から34日以内）' : '往路と復路を順に選ぶか、ドラッグで指定',
      )
      // Keep one tab stop. The other dates are reachable with arrow keys.
      if (!cell(focusDay) || !selectable(focusDay))
        focusDay = days.find((el) => selectable(el.dataset.day))?.dataset.day
      for (const el of days) {
        const d = el.dataset.day
        el.setAttribute('aria-pressed', String(inside(start, end, d)))
        el.setAttribute('aria-disabled', String(!selectable(d)))
        el.tabIndex = d === focusDay ? 0 : -1
      }
    }
    function render() {
      page = clamp(page, minPage(), maxPage())
      const head = [...names].map((n) => '<span>' + n + '</span>').join('')
      const compact = narrow.matches
      grid.innerHTML = Array.from({ length: count() }, (_, i) => {
        const first = month(page, i),
          heading = title(first)
        const cells = monthDays(first, compact)
          .map((d) => {
            if (!d) return '<span class="pad"></span>'
            const other = d.slice(0, 7) !== first.slice(0, 7)
            const n = Number(d.slice(8)),
              number = other && n === 1 ? Number(d.slice(5, 7)) + '/1' : n
            return (
              '<button type="button" class="day' +
              (other ? ' adjacent' : '') +
              '" data-day="' +
              d +
              '" aria-label="' +
              d.slice(0, 4) +
              '年' +
              label(d) +
              '"><span>' +
              number +
              '</span></button>'
            )
          })
          .join('')
        return (
          '<div class="month" role="group" aria-label="' +
          heading +
          '"><h3>' +
          heading +
          '</h3><div class="weekdays" aria-hidden="true">' +
          head +
          '</div><div class="dayGrid">' +
          cells +
          '</div></div>'
        )
      }).join('')
      days = [...grid.querySelectorAll('[data-day]')]
      if (pointer) {
        for (const el of days) el.tabIndex = -1
        display(...pointer.preview)
      } else sync()
    }
    function stopEdge() {
      clearTimeout(edgeTimer)
      edge = 0
    }
    function cancel() {
      stopEdge()
      const id = pointer?.id
      pointer = null
      if (id != null && grid.hasPointerCapture(id)) grid.releasePointerCapture(id)
      grid.classList.remove('dragging')
      sync()
    }
    function set(a, b) {
      if (pointer) cancel()
      asOf = today()
      bounds = limits(asOf)
      start = a
      end = b
      focusDay = start || bounds.min
      page = month(focusDay)
      render()
    }
    function commit(pair, focus) {
      if (!pair) {
        sync()
        return
      }
      ;[start, end] = pair
      focusDay = focus || end || start
      sync()
      change(start, end)
    }
    function movePage(offset) {
      if (pointer) return
      page = month(page, offset)
      render()
    }
    prev.onclick = () => movePage(-1)
    next.onclick = () => movePage(1)
    clear.onclick = () => {
      commit(['', ''])
      cell(focusDay)?.focus({ preventScroll: true })
    }
    narrow.addEventListener(
      'change',
      () => {
        if (!page) return
        if (pointer) cancel()
        if (start && cell(start)) page = month(start)
        render()
      },
      { signal },
    )
    function preview(d) {
      if (d === pointer.day) return
      pointer.day = d
      const pair = dragRange(pointer.anchor, d, bounds)
      if (!pair) {
        pointer.preview = [pointer.anchor, '']
        setText(
          help,
          d < bounds.min || d > bounds.lastEnd
            ? '選択できる日付を指定してください'
            : '復路は往路から34日以内です',
        )
      } else {
        pointer.preview = pair
        setText(help, '離すと日付が確定します')
      }
      display(...pointer.preview)
    }
    // Hold just past the calendar's edge to reach another month without
    // lifting the finger. Capture stays on the grid while its cells change.
    function watchEdge(dir) {
      if (dir === edge) return
      stopEdge()
      if (!dir || (dir < 0 && page <= minPage()) || (dir > 0 && page >= maxPage())) return
      edge = dir
      edgeTimer = setTimeout(() => {
        edge = 0
        if (!pointer) return
        page = month(page, dir)
        render()
        const first = days.find((el) => dragRange(pointer.anchor, el.dataset.day, bounds))
        if (first) preview(first.dataset.day)
      }, 530)
    }
    const hit = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-day]')
      return el && grid.contains(el) ? el.dataset.day : null
    }
    grid.onpointerdown = (e) => {
      const target = e.target.closest('[data-day]'),
        d = target?.dataset.day
      if (pointer || !d || !e.isPrimary || e.button !== 0 || !selectable(d)) return
      e.preventDefault()
      pointer = { id: e.pointerId, anchor: d, day: d, drag: false, preview: [d, ''] }
      grid.setPointerCapture(e.pointerId)
      grid.classList.add('dragging')
    }
    // A browser can otherwise interpret a fast drag as a fling and discard
    // the very next tap, even on a grid with touch-action:none.
    grid.addEventListener(
      'touchmove',
      (e) => {
        if (pointer && e.cancelable) e.preventDefault()
      },
      { passive: false },
    )
    grid.onpointermove = (e) => {
      const d = hit(e)
      if (!pointer) {
        if (selected() && e.pointerType === 'mouse') {
          const pair = d && d > start && dragRange(start, d, bounds)
          display(...(pair || [start, end]))
        }
        return
      }
      if (pointer.id !== e.pointerId) return
      if (d && d !== pointer.anchor) pointer.drag = true
      if (!pointer.drag) return
      if (d) preview(d)
      const r = grid.getBoundingClientRect()
      watchEdge(e.clientY >= r.bottom - 6 ? 1 : e.clientY <= r.top + 40 ? -1 : 0)
    }
    grid.onpointerleave = () => {
      if (!pointer) display()
    }
    grid.onpointerup = (e) => {
      if (pointer?.id !== e.pointerId) return
      const d = hit(e),
        { anchor, drag } = pointer
      stopEdge()
      pointer = null
      grid.classList.remove('dragging')
      if (!d) {
        sync()
        return
      }
      const pair = drag || d !== anchor ? dragRange(anchor, d, bounds) : tapRange(start, end, d, bounds)
      if (pair) commit(pair, d)
      else {
        // Never leave a previous trip ready for submission after an
        // invalid drag. Keep a legal departure and wait for a new return.
        commit([validStart(anchor) ? anchor : start, ''])
        setText(
          help,
          d < bounds.min ? '明日以降を選択してください' : '復路を選択してください（往路から34日以内）',
        )
      }
    }
    grid.onpointercancel = grid.onlostpointercapture = (e) => {
      if (pointer?.id === e.pointerId) cancel()
    }
    grid.oncontextmenu = (e) => e.preventDefault()
    // Pointer clicks have already been handled on release. A click with
    // detail zero comes from the keyboard or assistive technology.
    grid.onclick = (e) => {
      const d = e.target.closest('[data-day]')?.dataset.day
      if (!e.detail && d && selectable(d)) commit(tapRange(start, end, d, bounds), d)
    }
    grid.onkeydown = (e) => {
      const d = e.target.closest('[data-day]')?.dataset.day
      if (!d || pointer) return
      const offsets = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7,
        Home: -weekday(d),
        End: 6 - weekday(d),
      }
      let dest
      if (Object.hasOwn(offsets, e.key)) dest = add(d, offsets[e.key])
      else if (e.key === 'PageUp' || e.key === 'PageDown') {
        const first = month(d, e.key === 'PageUp' ? -1 : 1)
        dest = clamp(add(first, Number(d.slice(8)) - 1), first, add(month(first, 1), -1))
      } else return
      e.preventDefault()
      focusDay = clamp(dest, bounds.min, selected() ? add(start, 34) : bounds.lastStart)
      if (!cell(focusDay)) {
        page = month(focusDay)
        render()
      } else sync()
      cell(focusDay)?.focus()
      if (selected() && focusDay > start) display(start, focusDay)
    }
    return {
      set,
      update(a, b) {
        if (today() !== asOf || a !== start || b !== end) set(a, b)
      },
      focus() {
        cell(focusDay)?.focus({ preventScroll: true })
      },
      cancel,
    }
  }
  // Dragging a fresh span selects a normal interval. Moving one handle past
  // the other selects a window across midnight. Native inputs stay editable
  // at one-minute precision and provide keyboard/screen reader operation.
  const minute = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  const clock = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
  const quarter = (f) => clamp(15 * Math.round(f * 96), 0, 1439)
  function timeRail(track, from, to, change) {
    let drag
    const current = () => [minute(from.value || '00:00'), minute(to.value || '23:59')]
    function sync() {
      const [a, b] = current()
      track.style.setProperty('--from', (a / 1439) * 100 + '%')
      track.style.setProperty('--to', (b / 1439) * 100 + '%')
      track.classList.toggle('overnight', a > b)
      track.classList.toggle('allDay', !a && b === 1439)
    }
    function update(e, release = false) {
      if (!drag || e.pointerId !== drag.id) return
      const { a, b, which, rect, x } = drag
      const t = quarter((e.clientX - rect.left) / rect.width),
        anchor = quarter((x - rect.left) / rect.width)
      const moved = Math.abs(e.clientX - x) > 4
      if (!release && !moved && !drag.moved) return
      if (moved) drag.moved = true
      const side = which ?? (drag.moved ? null : Math.abs(t - a) < Math.abs(t - b) ? 0 : 1)
      const lo = side === 0 ? t : side === 1 ? a : Math.min(anchor, t)
      const hi = side === 1 ? t : side === 0 ? b : Math.max(anchor, t)
      from.value = lo ? clock(lo) : ''
      to.value = hi === 1439 ? '' : clock(hi)
      change()
    }
    track.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0 || drag) return
      e.preventDefault()
      const [a, b] = current(),
        rect = track.getBoundingClientRect()
      const x = e.clientX,
        y = x - rect.left,
        da = Math.abs(y - (rect.width * a) / 1439),
        db = Math.abs(y - (rect.width * b) / 1439)
      const which =
        Math.min(da, db) > 14 ? null : da === db ? Number(y >= (rect.width * a) / 1439) : Number(da > db)
      drag = { id: e.pointerId, x, y: e.clientY, a, b, rect, which, from: from.value, to: to.value }
      track.setPointerCapture(e.pointerId)
    }
    track.addEventListener(
      'touchmove',
      (e) => {
        if (!drag || !e.cancelable || e.touches.length !== 1) return
        const t = e.touches[0]
        if (Math.abs(t.clientX - drag.x) > Math.abs(t.clientY - drag.y)) e.preventDefault()
      },
      { passive: false },
    )
    track.onpointermove = (e) => update(e)
    track.onpointerup = (e) => {
      if (drag?.id !== e.pointerId) return
      update(e, true)
      drag = null
    }
    track.onpointercancel = track.onlostpointercapture = (e) => {
      if (drag?.id !== e.pointerId) return
      from.value = drag.from
      to.value = drag.to
      drag = null
      change()
    }
    return sync
  }
  return Object.freeze({ limits, dragRange, tapRange, monthDays, mount, quarter, timeRail })
})()

globalThis.kiseiTimes = (() => {
  const clock = (s) => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)
  const valid = (r) =>
    Array.isArray(r) &&
    r.length === 4 &&
    r.some(Boolean) &&
    r.every(
      (s) =>
        s === '' || (typeof s === 'string' && s.length === 11 && s[5] === '-' && s.split('-').every(clock)),
    )
  function pack(fields) {
    if (!Array.isArray(fields) || fields.length !== 8 || fields.some((s) => s !== '' && !clock(s)))
      throw Error('time')
    const values = Array.from({ length: 4 }, (_, i) => {
      const from = fields[i * 2] || '00:00',
        to = fields[i * 2 + 1] || '23:59'
      return from === '00:00' && to === '23:59' ? '' : from + '-' + to
    })
    return values.some(Boolean) ? values : undefined
  }
  function within(t, bounds) {
    if (!clock(t)) return false
    if (!bounds) return true
    const [from, to] = bounds.split('-')
    return from <= to ? t >= from && t <= to : t >= from || t <= to
  }
  const fits = (times, r) =>
    r === undefined || (valid(r) && times.length === 4 && times.every((t, i) => within(t, r[i])))
  const matches = (legs, r) =>
    r === undefined ||
    fits(
      legs.flatMap((l) => [l.dep, l.arr]),
      r,
    )
  return Object.freeze({ pack, matches })
})()
