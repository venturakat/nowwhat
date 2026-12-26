import type { State } from './types'
import { addDays, eventDates, parse, timeSpan, today, ymd } from './lib'
import { tr } from './i18n'
import { useStore } from './store'
import { planReminders, type Reminder } from './push'

// What to remind about. Rebuilt whenever the data changes and each time the app opens, so moved or
// deleted things correct themselves; AHEAD = how long reminders keep coming if the app isn't opened.
const AHEAD = 60
const MAX = 250 // the server takes 300

// minutes before, several allowed; [] = off
export const notifyBefore = (s: State['settings']): number[] => [s.notify?.events ?? 60].flat().filter((n) => n >= 0)
export const notifyAt = (s: State['settings']) => s.notify?.at || '09:00' // for things without a time

const moment = (date: string, time: string, minusMin = 0) => {
  const d = parse(date)
  const [h, m] = time.split(':').map(Number)
  d.setHours(h, m - minusMin, 0, 0)
  return d.getTime()
}

export const buildReminders = (st: State, now = Date.now()): Reminder[] => {
  const out: Reminder[] = []
  const from = ymd(new Date(now))
  const before = notifyBefore(st.settings)
  if (before.length) for (const e of st.events ?? []) {
    if (e.kind === 'travel') continue
    for (const d of eventDates(e, from, addDays(from, AHEAD))) {
      const add = (min: number, at: number) => {
        const day = ymd(new Date(at)) < d ? tr('Tomorrow') : e.time ? '' : tr('Today')
        out.push({ id: `ev-${e.id}-${d}-${min}`, at, title: e.title, body: [day, timeSpan(e.time, e.end), e.note].filter(Boolean).join(' · ') })
      }
      const time = e.time || notifyAt(st.settings)
      if (before.includes(1440)) add(1440, moment(addDays(d, -1), time))
      const sameDay = before.filter((n) => n !== 1440)
      if (e.time) for (const n of sameDay) add(n, moment(d, time, n))
      else if (sameDay.length) add(0, moment(d, time)) // no time: once that day, however many are chosen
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
