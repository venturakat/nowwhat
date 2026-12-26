// Reminder server for the app: knows a phone's push address and a list of {at: time, data: text encrypted by that phone}.
// At each time it passes the data on; only the phone can decrypt it (src/webpush.ts, public/push-sw.js).
import { DurableObject } from 'cloudflare:workers'

const APP = 'https://venturakat.github.io'
// only real push services, so nobody can point the server at other sites
const PUSH_HOST = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/
const MAX_ITEMS = 300
const LATE = 12 * 3600e3 // older than this isn't worth sending any more
const MAX_AHEAD = 100 * 86400e3

const cors = { 'access-control-allow-origin': APP, 'access-control-allow-methods': 'GET, PUT, DELETE', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const short = async (text) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
const b64s = (o) => b64(new TextEncoder().encode(JSON.stringify(o)))

const readBody = (text) => {
  try {
    const { endpoint, items } = JSON.parse(text)
    const u = new URL(endpoint)
    if (u.protocol !== 'https:' || u.port || !PUSH_HOST.test(u.hostname) || endpoint.length > 2000) return null
    if (!Array.isArray(items) || items.length > MAX_ITEMS || !items.every((x) => Number.isSafeInteger(x?.at) && typeof x.data === 'string' && x.data.length < 5400 && /^[A-Za-z0-9+/]+=*$/.test(x.data))) return null
    const now = Date.now()
    return { endpoint, items: items.filter((x) => x.at > now - 60e3 && x.at < now + MAX_AHEAD).map(({ at, data }) => ({ at, data })).sort((a, b) => a.at - b.at) }
  } catch { return null }
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const path = new URL(req.url).pathname
    if (req.method === 'GET' && path === '/key') return reply({ key: await env.BOX.getByName('vapid').publicKey() })
    // the id is a long random string only that phone knows
    const id = path.match(/^\/d\/([0-9a-f]{32})$/)?.[1]
    if (!id) return reply({ error: 'not found' }, 404)
    const box = env.BOX.getByName('d:' + id)
    if (req.method === 'DELETE') { await box.clear(); return reply({ ok: true }) }
    if (req.method !== 'PUT') return reply({ error: 'method' }, 405)
    const text = await req.text()
    const body = text.length < 1e6 ? readBody(text) : null
    if (!body) return reply({ error: 'bad request' }, 400)
    await box.save(body)
    return reply({ ok: true, items: body.items.length })
  }
}

// one box per phone, plus one named "vapid" that makes and keeps the server's signing key
export class Box extends DurableObject {
  async keys() {
    return this.ctx.blockConcurrencyWhile(async () => {
      let k = await this.ctx.storage.get('vapid')
      if (!k) {
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
        k = { pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) }
        await this.ctx.storage.put('vapid', k)
      }
      return k
    })
  }

  async publicKey() { return (await this.keys()).pub }

  async sign(aud) {
    const { pub, jwk } = await this.keys()
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
    const head = b64s({ typ: 'JWT', alg: 'ES256' }) + '.' + b64s({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP })
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head))
    return `vapid t=${head}.${b64(sig)}, k=${pub}`
  }

  async save({ endpoint, items }) {
    // one that's due this very moment is still on its way out: keep it
    const now = Date.now()
    const due = ((await this.ctx.storage.get('items')) ?? []).filter((x) => x.at <= now && x.at > now - LATE)
    // ...and don't take it a second time from the new list (its text is encrypted anew, so only the time tells)
    const sentTo = (await this.ctx.storage.get('sentTo')) ?? 0
    const fresh = items.filter((x) => x.at > sentTo && !due.some((d) => d.at === x.at))
    await this.ctx.storage.delete('times') // the older format
    await this.store([...due, ...fresh], endpoint)
    await (await this.phone(endpoint)).claim(this.ctx.id.toString())
  }

  // one box per push address remembers which phone box is the current one, so a left-over box never sends as well
  async phone(endpoint) { return this.env.BOX.getByName('e:' + (await short(endpoint))) }
  async claim(id) { await this.ctx.storage.put('owner', id) }
  async owner() { return this.ctx.storage.get('owner') }

  async store(items, endpoint) {
    await this.ctx.storage.put(endpoint ? { endpoint, items } : { items })
    if (items.length) await this.ctx.storage.setAlarm(items[0].at)
    else await this.ctx.storage.deleteAlarm()
  }

  async clear() {
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  // throwing makes Cloudflare try again (up to 6 times, waiting longer each time)
  async alarm() {
    const { storage } = this.ctx
    for (;;) {
      const endpoint = await storage.get('endpoint')
      const items = (await storage.get('items')) ?? []
      const x = items[0]
      if (!endpoint || !x) return
      if (x.at > Date.now()) return storage.setAlarm(x.at)
      const me = this.ctx.id.toString()
      const owner = await (await this.phone(endpoint)).owner()
      if (owner && owner !== me) { console.log('left-over box cleared', me.slice(0, 6)); return this.clear() }
      if (x.at > Date.now() - LATE) {
        const authorization = await this.env.BOX.getByName('vapid').sign(new URL(endpoint).origin)
        const res = await fetch(endpoint, {
          method: 'POST', body: Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0)),
          headers: { authorization, ttl: '43200', urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream' }
        })
        console.log('push', res.status, 'box', me.slice(0, 6), 'phone', (await short(endpoint)).slice(0, 6), 'due', new Date(x.at).toISOString(), res.ok ? '' : (await res.text()).slice(0, 200))
        // the phone switched notifications off or removed the app
        if (res.status === 404 || res.status === 410) return this.clear()
        if (res.status === 429 || res.status >= 500) throw new Error('push service ' + res.status)
      }
      await storage.put('sentTo', x.at)
      // read again: the list may have been replaced while the push was on its way
      await this.store(((await storage.get('items')) ?? []).filter((y) => y.at !== x.at || y.data !== x.data))
    }
  }
}
