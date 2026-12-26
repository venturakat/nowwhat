// Added to the app's service worker (vite.config.ts importScripts). The server's push is empty:
// the reminder texts are read here, from the phone's own storage (src/push.ts writes them).
const REMINDERS = 'now-what-reminders'

const idb = (mode, run) => new Promise((ok, fail) => {
  const open = indexedDB.open('keyval-store')
  open.onupgradeneeded = () => open.result.createObjectStore('keyval')
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const db = open.result
    const tx = db.transaction('keyval', mode)
    let out
    run(tx.objectStore('keyval'), (v) => { out = v })
    tx.oncomplete = () => { db.close(); ok(out) }
    tx.onabort = tx.onerror = () => { db.close(); fail(tx.error) }
  }
})

// due reminders leave the list in the same transaction, so none shows twice
const takeDue = () => idb('readwrite', (store, done) => {
  const get = store.get(REMINDERS)
  get.onsuccess = () => {
    const all = get.result || []
    const now = Date.now() + 5000
    done(all.filter((r) => r.at <= now))
    store.put(all.filter((r) => r.at > now), REMINDERS)
  }
})

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    const due = await takeDue().catch(() => [])
    // iPhones switch notifications off if a push shows nothing
    const list = due.length ? due : [{ title: 'now what', body: '' }]
    await Promise.all(list.map((r) => self.registration.showNotification(r.title, { body: r.body, tag: r.id, icon: 'icon-192.png' })))
  })())
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (open.length) return open[0].focus()
    return self.clients.openWindow(self.registration.scope)
  })())
})
