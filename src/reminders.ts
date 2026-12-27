import type { State } from './types'
import { addDays, classBatch, classDates, classEnd, creditSchedule, dayIn, diffDays, eventDates, fmtCur, fmtDay, fmtTax, monthsIn, parse, paysPerClass, subDate, taxPays, timeSpan, today, travelMeta, ymd } from './lib'
import { tr } from './i18n'
import { useStore } from './store'
import { planReminders, type Reminder } from './push'

// What to remind about. Rebuilt whenever the data changes and each time the app opens, so moved or
// deleted things correct themselves; AHEAD = how long reminders keep coming if the app isn't opened.
const AHEAD = 60
const CARRY = 14 // the same for unfinished tasks, which come back every day until ticked
const TRIP_LEAD = 180 // a trip's reminder on the day comes at least this many minutes before it leaves
const MAX = 250 // the server takes 300

// minutes before, several allowed; [] = off
export type NotifyKind = 'events' | 'tasks' | 'taxes' | 'payments' | 'classes' | 'trips' | 'selfcare' | 'birthdays'
const FIRST: Record<NotifyKind, number> = { events: 60, tasks: 60, taxes: 0, payments: 0, classes: 60, trips: 1440, selfcare: 60, birthdays: 0 } // until chosen
export const notifyBefore = (s: State['settings'], kind: NotifyKind): number[] => [s.notify?.[kind] ?? FIRST[kind]].flat().filter((n) => n >= 0)
export const notifyAt = (s: State['settings']) => s.notify?.at || '09:00' // for things without a time

const moment = (date: string, time: string, minusMin = 0) => {
  const d = parse(date)
  const [h, m] = time.split(':').map(Number)
  d.setHours(h, m - minusMin, 0, 0)
  return d.getTime()
}

// when to remind about something on day d: [minutes before, moment]
const moments = (s: State['settings'], kind: NotifyKind, d: string, time?: string): [number, number][] => {
  const before = notifyBefore(s, kind)
  const sameDay = before.filter((n) => n !== 1440)
  const t = time || notifyAt(s)
  return [
    ...(before.includes(1440) ? [[1440, moment(addDays(d, -1), t)] as [number, number]] : []),
    // no time: once that day, however many are chosen
    ...(time ? sameDay.map((n): [number, number] => [n, moment(d, t, n)]) : sameDay.length ? [[0, moment(d, t)] as [number, number]] : [])
  ]
}
// something unfinished, on a later day: no "the day before" (it would double up with that day's own); if that's all that's on, at its time
const again = (s: State['settings'], kind: NotifyKind, d: string, time?: string): [number, number][] => {
  if (!notifyBefore(s, kind).length) return []
  const same = moments(s, kind, d, time).filter(([n]) => n !== 1440)
  return same.length ? same : [[0, moment(d, time || notifyAt(s))]]
}
const dayWord = (at: number, d: string, time?: string) => {
  const n = diffDays(ymd(new Date(at)), d)
  return n > 1 ? fmtDay(d) : n === 1 ? tr('Tomorrow') : time ? '' : tr('Today')
}
// things with a day but never a time: how many days before, at the set hour
const dayMoments = (s: State['settings'], kind: NotifyKind, d: string): [number, number][] =>
  notifyBefore(s, kind).map((n) => [n, moment(addDays(d, -n / 1440), notifyAt(s))])
const line = (...xs: (string | undefined)[]) => xs.filter(Boolean).join(' · ')

export const buildReminders = (st: State, now = Date.now()): Reminder[] => {
  const out: Reminder[] = []
  const from = ymd(new Date(now))
  const to = addDays(from, AHEAD)

  for (const e of st.events ?? []) {
    if (e.kind === 'travel') {
      // each way on its own; "on the day" comes earlier when it leaves early
      for (const [n, usual] of dayMoments(st.settings, 'trips', e.date)) {
        const at = n === 0 && e.time ? Math.min(usual, moment(e.date, e.time, TRIP_LEAD)) : usual
        out.push({ id: `trip-${e.id}-${e.date}-${n}`, at, title: e.title, body: line(dayWord(at, e.date), timeSpan(e.time, e.end), travelMeta(e)) })
      }
      continue
    }
    for (const d of eventDates(e, from, to)) for (const [n, at] of moments(st.settings, 'events', d, e.time))
      out.push({ id: `ev-${e.id}-${d}-${n}`, at, title: e.title, body: line(dayWord(at, d, e.time), timeSpan(e.time, e.end), e.note) })
  }

  // cancelled classes are left out, moved ones are at their new time
  for (const c of st.classes ?? []) for (const d of classDates(c, from, to)) {
    const own = c.times?.[d], start = own?.start ?? c.time
    for (const [n, at] of moments(st.settings, 'classes', d, start))
      out.push({ id: `class-${c.id}-${d}-${n}`, at, title: c.name, body: line(dayWord(at, d, start), timeSpan(start, own ? own.end : classEnd(c)), tr('Class')) })
  }

  // Selfcare: only the next time of each is known; not done by then = every day until it's done or moved
  for (const x of st.selfcare ?? []) if (!x.paused && x.next) {
    if (x.next >= from && x.next <= to) for (const [n, at] of moments(st.settings, 'selfcare', x.next, x.time))
      out.push({ id: `care-${x.id}-${x.next}-${n}`, at, title: x.name, body: line(dayWord(at, x.next, x.time), timeSpan(x.time, x.endTime), tr('Selfcare')) })
    for (let i = 0; i <= CARRY; i++) {
      const d = addDays(from, i)
      if (d > x.next) for (const [n, at] of again(st.settings, 'selfcare', d, x.time))
        out.push({ id: `care-${x.id}-${d}-${n}`, at, title: x.name, body: line(tr('Selfcare'), tr('overdue')) })
    }
  }

  // birthdays: every year (29 Feb falls on the 28th in other years, as in the calendar)
  for (const b of st.birthdays ?? []) for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    const d = dayIn(`${y}-${b.md.slice(0, 2)}`, +b.md.slice(3))
    if (d >= from && d <= to) for (const [n, at] of dayMoments(st.settings, 'birthdays', d))
      out.push({ id: `bd-${b.id}-${d}-${n}`, at, title: tr('{name}’s birthday', { name: b.name }), body: line(dayWord(at, d), b.year && y > b.year ? tr('Turns {n}', { n: y - b.year }) : '') })
  }

  // Parking lot: only tasks with a date. An unfinished one rolls on day by day, as in the calendar, and so do its reminders.
  // Those without a time come together, one notification a day.
  const tasks = (st.tasks ?? []).filter((x) => !x.doneAt && x.date)
  for (let i = 0; i <= AHEAD; i++) {
    const d = addDays(from, i)
    const own = tasks.filter((x) => x.date === d)
    const late = i <= CARRY ? tasks.filter((x) => x.date! < d) : []
    for (const x of own) if (x.time) for (const [n, at] of moments(st.settings, 'tasks', d, x.time))
      out.push({ id: `task-${x.id}-${d}-${n}`, at, title: x.text, body: line(dayWord(at, d, x.time), timeSpan(x.time, x.end)) })
    for (const x of late) if (x.time) for (const [n, at] of again(st.settings, 'tasks', d, x.time))
      out.push({ id: `task-${x.id}-${d}-${n}`, at, title: x.text, body: line(tr('overdue'), timeSpan(x.time, x.end)) })
    // no time: by moment, so today's and the carried ones share a notification
    const at: Record<number, { own: string[]; late: string[] }> = {}
    const ownNames = own.filter((x) => !x.time).map((x) => x.text), lateNames = late.filter((x) => !x.time).map((x) => x.text)
    if (ownNames.length) for (const [, t] of moments(st.settings, 'tasks', d)) (at[t] ??= { own: [], late: [] }).own = ownNames
    if (lateNames.length) for (const [, t] of again(st.settings, 'tasks', d)) (at[t] ??= { own: [], late: [] }).late = lateNames
    for (const [k, g] of Object.entries(at)) {
      const t = +k, one = g.own.length + g.late.length === 1
      out.push({
        id: `tasks-${d}-${t}`, at: t, title: one ? [...g.own, ...g.late][0] : tr('Parking lot'),
        body: one ? (g.own.length ? dayWord(t, d) : tr('overdue')) : line(g.own.length ? `${dayWord(t, d)}: ${g.own.join(', ')}` : '', g.late.length ? `${tr('overdue')}: ${g.late.join(', ')}` : '')
      })
    }
  }
  // Deliveries: on their day, late ones every day until ticked (as in the calendar); one notification a day.
  // Switched off per shipment, not in Settings.
  const parcels = (st.shipments ?? []).filter((x) => !x.deliveredAt && x.eta && x.remind !== false)
  for (let i = 0; i <= AHEAD; i++) {
    const d = addDays(from, i)
    const own = parcels.filter((x) => x.eta === d), late = i <= CARRY ? parcels.filter((x) => x.eta! < d) : []
    const all = [...own, ...late], names = (xs: typeof all) => xs.map((x) => x.name).join(', ')
    if (!all.length) continue
    out.push({
      id: `parcels-${d}`, at: moment(d, notifyAt(st.settings)), title: all.length > 1 ? tr('Deliveries') : all[0].name,
      body: all.length > 1 ? line(own.length ? `${tr('Today')}: ${names(own)}` : '', late.length ? `${tr('overdue')}: ${names(late)}` : '')
        : line(all[0].courier, own.length ? tr('arrives today') : tr('expected {d}', { d: fmtDay(all[0].eta!) }))
    })
  }

  // Taxes: what's still unpaid, on its pay day; plus the deadline itself if it's still unpaid then
  const s = st.settings
  if (notifyBefore(s, 'taxes').length) for (const mk of monthsIn(from, to)) for (const x of taxPays(st, mk)) {
    if (x.paid || x.left <= 0) continue
    const what = [tr('for {x}', { x: x.forName }), fmtTax(s, x.left, true)]
    for (const [n, at] of dayMoments(s, 'taxes', x.pay)) out.push({ id: `tax-${x.pay}-${n}`, at, title: tr('Pay {x}', { x: x.leftName }), body: line(dayWord(at, x.pay), ...what) })
    if (x.due !== x.pay) out.push({ id: `taxdl-${x.pay}`, at: moment(x.due, notifyAt(s)), title: tr('Tax deadline'), body: line(x.leftName, ...what) })
  }

  // Payments: subscriptions, credits, classes paid by the month. Those reminded about at one moment for one day share a notification.
  const pays: { d: string; name: string; alone: string; kind: string; sum: string }[] = []
  if (notifyBefore(s, 'payments').length) {
    for (const mk of monthsIn(from, to)) {
      for (const x of st.subscriptions ?? []) {
        const d = x.paused ? undefined : subDate(x, mk)
        if (d) pays.push({ d, name: x.name, alone: x.name, kind: tr('Subscription'), sum: fmtCur(x.amount, x.currency) })
      }
      for (const c of st.classes ?? []) {
        const b = paysPerClass(c) ? undefined : classBatch(st, c, today(), mk)
        if (b) pays.push({ d: b.due, name: c.name, alone: tr('Pay for {x}', { x: c.name }), kind: '', sum: fmtCur(b.total, c.currency) })
      }
    }
    for (const c of st.credits ?? []) for (const x of creditSchedule(c)) if (x.date >= from && x.date <= to) pays.push({ d: x.date, name: c.name, alone: c.name, kind: tr('Credit payment'), sum: fmtCur(x.amount, c.currency) })
  }
  for (const d of new Set(pays.filter((x) => x.d <= to).map((x) => x.d))) {
    const xs = pays.filter((x) => x.d === d)
    for (const [n, at] of dayMoments(s, 'payments', d)) out.push({
      id: `pay-${d}-${n}`, at, title: xs.length > 1 ? tr('Payments') : xs[0].alone,
      body: xs.length > 1 ? `${dayWord(at, d)}: ${xs.map((x) => `${x.name} ${x.sum}`).join(', ')}` : line(dayWord(at, d), xs[0].kind, xs[0].sum)
    })
  }

  return out.filter((r) => r.at > now).sort((a, b) => a.at - b.at).slice(0, MAX)
}

export const refreshReminders = () => planReminders(() => buildReminders(useStore.getState().st), today())

export const startReminders = () => {
  let timer = 0
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => refreshReminders().catch(() => {}), 200) }
  soon()
  useStore.subscribe(soon)
  // offline before: try again when back
  window.addEventListener('online', soon)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon() })
}
