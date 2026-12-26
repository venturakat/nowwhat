// Reminder server for the app: knows only a phone's push address and a list of times.
// At each time it sends an EMPTY push; the phone looks up the text in its own data (public/push-sw.js).
import { DurableObject } from 'cloudflare:workers'

const APP = 'https://venturakat.github.io'
// only real push services, so nobody can point the server at other sites
const PUSH_HOST = /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/
const MAX_TIMES = 300
const MAX_AHEAD = 100 * 86400e3

const cors = { 'access-control-allow-origin': APP, 'access-control-allow-methods': 'GET, PUT, DELETE', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const b64s = (o) => b64(new TextEncoder().encode(JSON.stringify(o)))

const readBody = (text) => {
  try {
    const { endpoint, times } = JSON.parse(text)
    const u = new URL(endpoint)
    if (u.protocol !== 'https:' || u.port || !PUSH_HOST.test(u.hostname) || endpoint.length > 2000) return null
    if (!Array.isArray(times) || times.length > MAX_TIMES || !times.every(Number.isSafeInteger)) return null
    const now = Date.now()
    return { endpoint, times: [...new Set(times)].filter((t) => t > now - 60e3 && t < now + MAX_AHEAD).sort((a, b) => a - b) }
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
    const body = text.length < 20000 ? readBody(text) : null
    if (!body) return reply({ error: 'bad request' }, 400)
    await box.save(body)
    return reply({ ok: true, times: body.times.length })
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

  async save({ endpoint, times }) {
    await this.ctx.storage.put({ endpoint, times })
    if (times.length) await this.ctx.storage.setAlarm(times[0])
    else await this.ctx.storage.deleteAlarm()
  }

  async clear() {
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  // throwing makes Cloudflare try again (up to 6 times, waiting longer each time)
  async alarm() {
    const { storage } = this.ctx
    const endpoint = await storage.get('endpoint')
    const times = (await storage.get('times')) ?? []
    if (!endpoint) return
    const now = Date.now()
    if (times.some((t) => t <= now)) {
      const authorization = await this.env.BOX.getByName('vapid').sign(new URL(endpoint).origin)
      const res = await fetch(endpoint, { method: 'POST', headers: { authorization, ttl: '43200', urgency: 'high' } })
      const why = res.ok ? '' : (await res.text()).slice(0, 200)
      console.log('push', res.status, why)
      // the phone switched notifications off or removed the app
      if (res.status === 404 || res.status === 410) return this.clear()
      if (res.status === 429 || res.status >= 500) throw new Error('push service ' + res.status)
    }
    // times may have been replaced while the push was on its way
    const left = ((await storage.get('times')) ?? []).filter((t) => t > now)
    await storage.put('times', left)
    if (left.length) await storage.setAlarm(left[0])
  }
}
