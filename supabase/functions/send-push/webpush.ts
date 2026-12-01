// Smokies Live send-push, file 3 of 6: webpush.ts
// Website notifications (Web Push: RFC 8291 encryption + RFC 8292 VAPID), tested by supabase/tests/webpush_test.mjs.
// In Supabase: this must be its own file named exactly webpush.ts next to index.ts.
// The last line must say END OF webpush.ts. If it doesn't, the paste got cut off: paste it again.
import { db } from './shared.ts';

// WEBPUSH-BEGIN (tested by supabase/tests/webpush_test.mjs)
export const te = new TextEncoder();
export const cat = (...a: ArrayLike<number>[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
export const b64u = (b: ArrayBuffer | Uint8Array) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

export type Vapid = { pub: string; key: CryptoKey };
export async function vapidFromJwk(jwk: JsonWebKey): Promise<Vapid> {
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { pub: b64u(cat([4], unb64u(jwk.x!), unb64u(jwk.y!))), key };
}
export async function newVapidJwk() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  return await crypto.subtle.exportKey('jwk', kp.privateKey);
}
export async function vapidHeader(endpoint: string, v: Vapid, subject: string) {
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.key, te.encode(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.pub}`;
}
export async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
export async function encryptPush(keys: { p256dh: string; auth: string }, plain: Uint8Array) {
  const ua = unb64u(keys.p256dh), auth = unb64u(keys.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(te.encode('WebPush: info\0'), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, cat(plain, [2])));
  const head = new Uint8Array(21); head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
  return cat(head, as, ct);
}
export async function webPushRequest(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, msg: unknown, v: Vapid, subject: string, urgent = false) {
  return {
    url: sub.endpoint,
    init: { method: 'POST', body: await encryptPush(sub.keys, te.encode(JSON.stringify(msg))),
      headers: { authorization: await vapidHeader(sub.endpoint, v, subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
        ttl: urgent ? '21600' : '86400', urgency: urgent ? 'high' : 'normal' } },
  };
}
// WEBPUSH-END

export let vapid: Vapid | null = null;
export async function getVapid() {
  if (vapid) return vapid;
  let { data } = await db.from('push_config').select('v').eq('k', 'vapid').maybeSingle();
  if (!data) { // first time ever: make the keys (if two calls race, the first one saved wins)
    await db.from('push_config').upsert({ k: 'vapid', v: JSON.stringify(await newVapidJwk()) }, { onConflict: 'k', ignoreDuplicates: true });
    ({ data } = await db.from('push_config').select('v').eq('k', 'vapid').maybeSingle());
  }
  if (!data) throw new Error('push_config table missing: run supabase/08_web_push.sql');
  return vapid = await vapidFromJwk(JSON.parse(data.v));
}

export const PART_WEBPUSH = 'ok'; // END OF webpush.ts
