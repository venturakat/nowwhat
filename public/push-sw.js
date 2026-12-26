// Added to the app's service worker (vite.config.ts importScripts). The push carries its own text, encrypted by this phone
// beforehand (src/push.ts) and decrypted by the browser. Nothing is read from storage here: on iPhones that came back empty.
self.addEventListener('push', (e) => {
  let r = {}
  try { r = e.data ? e.data.json() : {} } catch { /* shown without text */ }
  // iPhones switch notifications off if a push shows nothing
  e.waitUntil(self.registration.showNotification(r.title || 'now what', { body: r.body || '', tag: r.id, icon: 'icon-192.png' }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (open.length) return open[0].focus()
    return self.clients.openWindow(self.registration.scope)
  })())
})
