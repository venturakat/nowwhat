// Web Push message encryption (RFC 8291, aes128gcm), done on the phone for itself: the one-time key is thrown away
// and the phone's own secret never leaves it, so the server that stores the result can't read it.
const bytes = (...parts: (Uint8Array | string)[]) => {
  const all = parts.map((p) => (typeof p === 'string' ? new TextEncoder().encode(p) : p))
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of all) { out.set(p, i); i += p.length }
  return out
}

const hkdf = async (salt: Uint8Array, secret: Uint8Array, info: Uint8Array, len: number) => {
  const k = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8))
}

export const encryptPush = async (text: string, p256dh: Uint8Array, auth: Uint8Array): Promise<string> => {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  const mine = await crypto.subtle.generateKey(curve, true, ['deriveBits'])
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))
  const theirs = await crypto.subtle.importKey('raw', p256dh, curve, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256))
  const ikm = await hkdf(auth, shared, bytes('WebPush: info\0', p256dh, pub), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, bytes('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(salt, ikm, bytes('Content-Encoding: nonce\0'), 12)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes(text, new Uint8Array([2]))))
  // header: salt, record size 4096, key length, key
  return btoa(String.fromCharCode(...bytes(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, sealed)))
}
