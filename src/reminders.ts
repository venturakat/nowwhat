import type { State } from './types'
import { addDays, eventDates, parse, timeSpan, today, ymd } from './lib'
import { tr } from './i18n'
import { useStore } from './store'
import { planReminders, type Reminder } from './push'

// What to remind about. Rebuilt whenever the data changes and each time the app opens, so moved or
// deleted things correct themselves; AHEAD = how long reminders keep coming if the app isn't opened.
const AHEAD = 60
const CARRY = 14 // the same for unfinished tasks, which come back every day until ticked
const MAX = 250 // the server takes 300

// minutes before, several allowed; [] = off
export type NotifyKind = 'events' | 'tasks'
export const notifyBefore = (s: State['settings'], kind: NotifyKind): number[] => [s.notify?.[kind] ?? 60].flat().filter((n) => n >= 0)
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
const dayWord = (at: number, d: string, time?: string) => (ymd(new Date(at)) < d ? tr('Tomorrow') : time ? '' : tr('Today'))
const line = (...xs: (string | undefined)[]) => xs.filter(Boolean).join(' · ')

export const buildReminders = (st: State, now = Date.now()): Reminder[] => {
  const out: Reminder[] = []
  const from = ymd(new Date(now))
  const to = addDays(from, AHEAD)

  for (const e of st.events ?? []) {
    if (e.kind === 'travel') continue
    for (const d of eventDates(e, from, to)) for (const [n, at] of moments(st.settings, 'events', d, e.time))
      out.push({ id: `ev-${e.id}-${d}-${n}`, at, title: e.title, body: line(dayWord(at, d, e.time), timeSpan(e.time, e.end), e.note) })
  }

  // Parking lot: only tasks with a date. An unfinished one rolls on day by day, as in the calendar, and so do its reminders.
  // Those without a time come together, one notification a day.
  const tasks = (st.tasks ?? []).filter((x) => !x.doneAt && x.date)
  const before = notifyBefore(st.settings, 'tasks')
  // on later days: no "the day before" (it would double up with that day's own); if that's all that's on, at its time
  const again = (d: string, time?: string): [number, number][] => {
    if (!before.length) return []
    const same = moments(st.settings, 'tasks', d, time).filter(([n]) => n !== 1440)
    return same.length ? same : [[0, moment(d, time || notifyAt(st.settings))]]
  }
  for (let i = 0; i <= AHEAD; i++) {
    const d = addDays(from, i)
    const own = tasks.filter((x) => x.date === d)
    const late = i <= CARRY ? tasks.filter((x) => x.date! < d) : []
    for (const x of own) if (x.time) for (const [n, at] of moments(st.settings, 'tasks', d, x.time))
      out.push({ id: `task-${x.id}-${d}-${n}`, at, title: x.text, body: line(dayWord(at, d, x.time), timeSpan(x.time, x.end)) })
    for (const x of late) if (x.time) for (const [n, at] of again(d, x.time))
      out.push({ id: `task-${x.id}-${d}-${n}`, at, title: x.text, body: line(tr('overdue'), timeSpan(x.time, x.end)) })
    // no time: by moment, so today's and the carried ones share a notification
    const at: Record<number, { own: string[]; late: string[] }> = {}
    const ownNames = own.filter((x) => !x.time).map((x) => x.text), lateNames = late.filter((x) => !x.time).map((x) => x.text)
    if (ownNames.length) for (const [, t] of moments(st.settings, 'tasks', d)) (at[t] ??= { own: [], late: [] }).own = ownNames
    if (lateNames.length) for (const [, t] of again(d)) (at[t] ??= { own: [], late: [] }).late = lateNames
    for (const [k, g] of Object.entries(at)) {
      const t = +k, one = g.own.length + g.late.length === 1
      out.push({
        id: `tasks-${d}-${t}`, at: t, title: one ? [...g.own, ...g.late][0] : tr('Parking lot'),
        body: one ? (g.own.length ? dayWord(t, d) : tr('overdue')) : line(g.own.length ? `${dayWord(t, d)}: ${g.own.join(', ')}` : '', g.late.length ? `${tr('overdue')}: ${g.late.join(', ')}` : '')
      })
    }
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
