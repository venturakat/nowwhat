import { del, get, set, update } from 'idb-keyval'

// Notifications: the server (worker/) knows only this phone's push address and WHEN to nudge it;
// the texts stay in this phone's storage and are read by public/push-sw.js.
// Everything here is per phone, so it's kept outside the app's state (and out of backups).
export const PUSH_URL: string = 'https://nowwhat-push.nowwhathub.workers.dev'

export type Reminder = { id: string; at: number; title: string; body: string }
const LIST = 'now-what-reminders'
const ID = 'now-what-push-id'

export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'none'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null

export const pushState = async (): Promise<PushState> => {
  // on iPhones push exists only in the app opened from the Home Screen
  if (!supported()) return isIos() ? 'install' : 'none'
  if (Notification.permission === 'denied') return 'blocked'
  return Notification.permission === 'granted' && (await subscription()) && (await get(ID)) ? 'on' : 'off'
}

const call = async (path: string, init?: RequestInit) => {
  const res = await fetch(PUSH_URL + path, init)
  if (!res.ok) throw new Error('push server ' + res.status)
  return res.json()
}

// what the server was last told, so it's only called when something changed (and once a day / app start)
let sent = ''
const sync = async (day = '') => {
  const [sub, id] = await Promise.all([subscription(), get<string>(ID)])
  if (!sub || !id) throw new Error('not subscribed')
  const list = (await get<Reminder[]>(LIST)) ?? []
  const body = JSON.stringify({ endpoint: sub.endpoint, times: [...new Set(list.map((r) => r.at))] })
  if (day && sent === day + body) return
  await call('/d/' + id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body, keepalive: true })
  if (day) sent = day + body
}

// one at a time, so an older list never overwrites a newer one
let queue: Promise<unknown> = Promise.resolve()
const inTurn = <T,>(job: () => Promise<T>) => {
  const p = queue.then(job, job)
  queue = p.catch(() => {})
  return p
}

export const planReminders = (build: () => Reminder[], day: string) => inTurn(async () => {
  if (!PUSH_URL || (await pushState()) !== 'on') return
  const fresh = build()
  const now = Date.now()
  // past ones stay only if they were waiting and haven't been shown yet (push-sw.js takes shown ones off the list)
  await update<Reminder[]>(LIST, (old = []) => [
    ...old.filter((r) => r.id === 'test'),
    ...fresh.filter((r) => r.at > now || old.some((o) => o.id === r.id && o.at === r.at))
  ])
  await sync(day)
})

export const pushOn = async (): Promise<PushState> => {
  // must come first: iPhones only show the question straight after a tap
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  const { key } = (await call('/key')) as { key: string }
  const reg = await navigator.serviceWorker.ready
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  if (!(await get(ID))) await set(ID, [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''))
  sent = ''
  await sync()
  return 'on'
}

export const pushOff = async () => {
  const id = await get<string>(ID)
  await (await subscription())?.unsubscribe()
  await Promise.all([del(ID), del(LIST)])
  // if this fails, the server drops the phone itself after its next push is refused
  if (id) await call('/d/' + id, { method: 'DELETE' }).catch(() => {})
}

export const pushTest = (title: string, body: string) => inTurn(async () => {
  await update<Reminder[]>(LIST, (old = []) => [...old.filter((r) => r.id !== 'test'), { id: 'test', at: Date.now() + 60e3, title, body }])
  await sync()
})
