import { del, get, set } from 'idb-keyval'
import { encryptPush } from './webpush'

// Notifications: the server (worker/) knows this phone's push address, WHEN to send, and the texts
// only as encrypted by this phone (webpush.ts), which it can't read; public/push-sw.js shows them.
// Everything here is per phone, so it's kept outside the app's state (and out of backups).
export const PUSH_URL: string = 'https://nowwhat-push.venturakat.workers.dev'

export type Reminder = { id: string; at: number; title: string; body: string }
const TEST = 'now-what-push-test'
const LIST = 'now-what-reminders' // plain texts kept here before; only removed now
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
const send = async (list: Reminder[], day: string) => {
  const [sub, id, test] = await Promise.all([subscription(), get<string>(ID), get<Reminder>(TEST)])
  if (!sub || !id) throw new Error('not subscribed')
  const now = Date.now()
  const all = [...(test ? [test] : []), ...list].filter((r) => r.at > now)
  const plain = day + sub.endpoint + JSON.stringify(all)
  if (sent === plain) return
  const p256dh = new Uint8Array(sub.getKey('p256dh')!), auth = new Uint8Array(sub.getKey('auth')!)
  const items = await Promise.all(all.map(async ({ id, at, title, body }) => ({ at, data: await encryptPush(JSON.stringify({ id, title: title.slice(0, 200), body: body.slice(0, 500) }), p256dh, auth) })))
  const body = JSON.stringify({ endpoint: sub.endpoint, items })
  // keepalive: finishes even if the app is closed straight away (browsers allow it up to 64 KB)
  await call('/d/' + id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < 60000 })
  sent = plain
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
  await send(build(), day)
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
  return 'on'
}

export const pushOff = async () => {
  const id = await get<string>(ID)
  await (await subscription())?.unsubscribe()
  await Promise.all([del(ID), del(LIST), del(TEST)])
  // if this fails, the server drops the phone itself after its next push is refused
  if (id) await call('/d/' + id, { method: 'DELETE' }).catch(() => {})
}

export const pushTest = (title: string, body: string) => set(TEST, { id: 'test', at: Date.now() + 60e3, title, body })
