import type { State } from './types'
import { addDays, eventDates, parse, timeSpan, today, ymd } from './lib'
import { tr } from './i18n'
import { useStore } from './store'
import { planReminders, type Reminder } from './push'

// What to remind about. Rebuilt whenever the data changes and each time the app opens, so moved or
// deleted things correct themselves; AHEAD = how long reminders keep coming if the app isn't opened.
const AHEAD = 60
const MAX = 250 // the server takes 300
const LATE = 12 * 3600e3 // one that was due while the phone was off may still come this much later

export const notifyBefore = (s: State['settings']) => s.notify?.events ?? 60 // minutes; -1 = off
export const notifyAt = (s: State['settings']) => s.notify?.at || '09:00' // for things without a time

const moment = (date: string, time: string, minusMin = 0) => {
  const d = parse(date)
  const [h, m] = time.split(':').map(Number)
  d.setHours(h, m - minusMin, 0, 0)
  return d.getTime()
}

export const buildReminders = (st: State, now = Date.now()): Reminder[] => {
  const out: Reminder[] = []
  const from = ymd(new Date(now - LATE))
  const before = notifyBefore(st.settings)
  if (before >= 0) for (const e of st.events ?? []) {
    if (e.kind === 'travel') continue
    for (const d of eventDates(e, from, addDays(from, AHEAD))) {
      const dayBefore = before === 1440
      const at = dayBefore ? moment(addDays(d, -1), e.time || notifyAt(st.settings)) : e.time ? moment(d, e.time, before) : moment(d, notifyAt(st.settings))
      const day = ymd(new Date(at)) < d ? tr('Tomorrow') : e.time ? '' : tr('Today')
      out.push({ id: `ev-${e.id}-${d}`, at, title: e.title, body: [day, timeSpan(e.time, e.end), e.note].filter(Boolean).join(' · ') })
    }
  }
  return out.filter((r) => r.at > now - LATE).sort((a, b) => a.at - b.at).slice(0, MAX)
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
