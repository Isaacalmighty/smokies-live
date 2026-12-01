// Smokies Live: send notifications to phones and computers (Supabase Edge Function).
// Each device's topics hold its choices: 'alerts' = weather warnings on, 'no:like' etc. = that kind off.
//
// Three kinds of sender:
//   POST { notification_id }        from the database for likes, comments, messages, group posts, friend posts and events
//                                   (05_videos_messages.sql, 21_notify_1..3.sql)
//   POST { morning: true }          8 AM Eastern from the database (21_notify_1.sql): one "Good morning" note with the
//                                   likes and friend news that came in overnight (they wait quietly 10 PM to 7 AM)
//   POST { check_alerts: true }     every 5 minutes from the database (08_web_push.sql): new National Weather Service
//                                   warnings go to everyone whose home is inside the warned area, once each
//   POST { title, body, url?, lng?, lat?, radius_km?, topic? } with header x-push-secret: <PUSH_SECRET>   (manual alerts)
// And two for the website:
//   GET  ?vapid                     the public key a browser needs to subscribe
//   POST { test: <endpoint> }       a "you're all set" notification to that one browser (only if it is registered)
//
// Website notifications (Chrome, Edge, Firefox, Android, iPhone home screen app) need no setup at all:
// the function makes its own signing keys the first time and keeps them in the push_config table.
// Phone app secrets (Supabase > Edge Functions > Secrets), only for the store apps:
//   FCM_SERVICE_ACCOUNT    Firebase service account JSON (Android app)
//   APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID   Apple push key (.p8 text) and its ids (iPhone app)
//   APNS_BUNDLE_ID         net.offnon.smokieslive    APNS_PRODUCTION  "true" for App Store / TestFlight builds
//   PUSH_SECRET            any long random string, for manual alerts
import { createClient } from 'npm:@supabase/supabase-js@2.79.0';
import { importPKCS8, SignJWT } from 'npm:jose@5.9.6';

const env = (k: string) => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
const SITE = env('SITE_URL') || 'https://smokieslive.tech/';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, apikey, x-client-info', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'content-type': 'application/json' } });

/* ---------------- phone apps (Firebase for Android, Apple for iPhone) ---------------- */
let fcmToken = { value: '', exp: 0 };
async function fcmAccess(sa: any) {
  if (fcmToken.exp > Date.now() + 60_000) return fcmToken.value;
  const key = await importPKCS8(sa.private_key, 'RS256');
  const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' }).setIssuer(sa.client_email).setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt().setExpirationTime('1h').sign(key);
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  const j = await r.json(); fcmToken = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return fcmToken.value;
}

let apnsJwt = { value: '', exp: 0 };
async function apnsAuth() {
  if (apnsJwt.exp > Date.now()) return apnsJwt.value;
  const key = await importPKCS8(env('APNS_KEY').replace(/\\n/g, '\n'), 'ES256');
  apnsJwt.value = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: env('APNS_KEY_ID') }).setIssuer(env('APNS_TEAM_ID')).setIssuedAt().sign(key);
  apnsJwt.exp = Date.now() + 40 * 60_000; return apnsJwt.value;
}

/* ---------------- website notifications (Web Push: RFC 8291 encryption + RFC 8292 VAPID) ---------------- */
// WEBPUSH-BEGIN (tested by supabase/tests/webpush_test.mjs)
const te = new TextEncoder();
const cat = (...a: ArrayLike<number>[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const b64u = (b: ArrayBuffer | Uint8Array) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

type Vapid = { pub: string; key: CryptoKey };
async function vapidFromJwk(jwk: JsonWebKey): Promise<Vapid> {
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { pub: b64u(cat([4], unb64u(jwk.x!), unb64u(jwk.y!))), key };
}
async function newVapidJwk() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  return await crypto.subtle.exportKey('jwk', kp.privateKey);
}
async function vapidHeader(endpoint: string, v: Vapid, subject: string) {
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.key, te.encode(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.pub}`;
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function encryptPush(keys: { p256dh: string; auth: string }, plain: Uint8Array) {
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
async function webPushRequest(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, msg: unknown, v: Vapid, subject: string, urgent = false) {
  return {
    url: sub.endpoint,
    init: { method: 'POST', body: await encryptPush(sub.keys, te.encode(JSON.stringify(msg))),
      headers: { authorization: await vapidHeader(sub.endpoint, v, subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
        ttl: urgent ? '21600' : '86400', urgency: urgent ? 'high' : 'normal' } },
  };
}
// WEBPUSH-END

let vapid: Vapid | null = null;
async function getVapid() {
  if (vapid) return vapid;
  let { data } = await db.from('push_config').select('v').eq('k', 'vapid').maybeSingle();
  if (!data) { // first time ever: make the keys (if two calls race, the first one saved wins)
    await db.from('push_config').upsert({ k: 'vapid', v: JSON.stringify(await newVapidJwk()) }, { onConflict: 'k', ignoreDuplicates: true });
    ({ data } = await db.from('push_config').select('v').eq('k', 'vapid').maybeSingle());
  }
  if (!data) throw new Error('push_config table missing: run supabase/08_web_push.sql');
  return vapid = await vapidFromJwk(JSON.parse(data.v));
}

/* ---------------- who gets what ---------------- */
const km = (a: number, b: number, c: number, d: number) => {
  const R = 6371, r = Math.PI / 180, x = (c - a) * r * Math.cos(((b + d) / 2) * r), y = (d - b) * r; return R * Math.hypot(x, y);
};

// A like, comment, message or group post: the database hands us the new notification's id.
// No secret is needed for this: we look the notification up ourselves, send it only to the person
// it is for, and only once (pushed_at), so a stranger calling this can't send anything.
const LINES: Record<string, (who: string, n: number, t: string) => [string, string]> = {
  like: (w, n) => [n > 1 ? `${w} and ${n - 1} other${n > 2 ? 's' : ''} liked your post` : `${w} liked your post`, ''],
  comment: (w, _n, t) => [`${w} commented`, t],
  dm: (w, _n, t) => [w, t],
  group_post: (w, _n, t) => [`${w} posted in your group`, t],
  group_join: w => [`${w} joined your group`, ''],
  tag: (w, _n, t) => [`${w} tagged you in a group photo`, t],
  group_msg: (w, n, t) => [n > 1 ? `${w} and others in your group chat` : `${w} in your group chat`, t],
  friend_request: w => [`${w} wants to be friends`, 'Tap to say yes'],
  friend_accept: w => [`${w} is now your friend`, 'Tap to see their posts'],
  friend_post: (w, n, t) => [n > 1 ? `${w} and ${n - 1} other friend${n > 2 ? 's' : ''} posted` : `${w} shared a new post`, t],
  event_friends: (w, n, t) => [n > 1 ? `${w} and ${n - 1} other friend${n > 2 ? 's are' : ' are'} going` : `${w} is going`, `${t}. Want to go too?`],
  event_soon: (_w, _n, t) => [`Tomorrow: ${t}`, "You said you're going. Tap for the time and place."],
  repost: (w, n, t) => [n > 1 ? `${w} and ${n - 1} other${n > 2 ? 's' : ''} reposted your post` : `${w} reposted your post`, t],
  mention: (w, _n, t) => [`${w} mentioned you`, t],
  reply: (w, _n, t) => [`${w} replied to your comment`, t],
};
// short versions for the morning roundup
const SHORT: Record<string, (who: string, n: number, t: string) => string> = {
  like: (w, n) => n > 1 ? `${w} and ${n - 1} more liked your post` : `${w} liked your post`,
  friend_post: (w, n) => n > 1 ? `${w} and ${n - 1} more friends posted` : `${w} posted`,
  event_friends: (w, n, t) => `${n > 1 ? `${n} friends are` : `${w} is`} going to ${t}`,
  group_join: w => `${w} joined your group`,
  repost: w => `${w} reposted your post`,
};
const QUIET = Object.keys(SHORT);
const nyHour = () => Number(new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false })) % 24;
const blocked = async (a: string, b: string) => {
  const { data } = await db.from('blocks').select('blocker').or(`and(blocker.eq.${a},blocked.eq.${b}),and(blocker.eq.${b},blocked.eq.${a})`).limit(1);
  return !!data?.length;
};
const urlFor = (n: any) => n.kind === 'dm' ? `#dm=${n.thread_id}` : n.kind === 'group_msg' ? `#dm=g:${n.group_id}` : n.kind === 'friend_request' ? '#friends'
  : n.kind === 'friend_accept' ? `#u=${n.actor}` : (n.kind === 'event_friends' || n.kind === 'event_soon') && n.ref ? `#event=${encodeURIComponent(n.ref)}`
  : n.post_id ? `#post=s${n.post_id}` : '#activity';
async function forNotification(id: number) {
  const { data: n } = await db.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', id).is('pushed_at', null).is('read_at', null).select('id,user_id,actor,kind,n,text,post_id,thread_id,group_id,ref').maybeSingle();
  if (!n) return null;
  if (n.actor && await blocked(n.user_id, n.actor).catch(() => false)) return null; // the database checks too; this is a second lock
  const { data: a } = n.actor ? await db.from('profiles').select('name,handle').eq('id', n.actor).maybeSingle() : { data: null };
  const who = a?.name || a?.handle || 'Someone';
  const [title, body] = (LINES[n.kind] ?? ((w: string, _n: number, t: string) => [`${w} on Smokies Live`, t]))(who, n.n ?? 1, n.text ?? '');
  // one Friends switch covers requests and "said yes"; kinds this file doesn't know yet follow the Comments switch
  const topic = n.kind === 'friend_accept' ? 'friend_request' : n.kind in LINES ? n.kind : 'comment';
  return { title, body, url: urlFor(n), tag: n.kind === 'dm' ? `dm${n.thread_id}` : n.kind === 'group_msg' ? `gm${n.group_id}` : `n${n.id}`, user_ids: [n.user_id], topic };
}

// 8 AM: everything that waited overnight, one note per person ("Amy liked your post · Jo posted · and 3 more").
// Anyone can knock on this, so it only works in the 8 o'clock hour and only sends what hasn't been sent.
async function morning() {
  const h = nyHour();
  if (h < 8 || h > 10) return { skipped: 'not morning' };
  const { data: rows } = await db.from('notifications').update({ pushed_at: new Date().toISOString() })
    .is('pushed_at', null).is('read_at', null).in('kind', QUIET).gte('created_at', new Date(Date.now() - 14 * 3600e3).toISOString())
    .select('id,user_id,actor,kind,n,text,post_id,ref');
  if (!rows?.length) return { people: 0 };
  const actors = [...new Set(rows.map(r => r.actor).filter(Boolean))];
  const { data: ps } = actors.length ? await db.from('profiles').select('id,name,handle').in('id', actors) : { data: [] };
  const name = new Map((ps ?? []).map(p => [p.id, p.name || p.handle || 'Someone']));
  const byUser = new Map<string, any[]>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  const { data: devs } = await db.from('devices').select('token,platform,sub,lng,lat,topics,user_id').in('user_id', [...byUser.keys()]);
  let sent = 0;
  for (const [uid, list] of byUser) {
    for (const d of (devs ?? []).filter(d => d.user_id === uid)) {
      const mine = list.filter(r => !(d.topics ?? []).includes('no:' + r.kind));
      if (!mine.length) continue;
      const lines = mine.slice(0, 3).map(r => SHORT[r.kind](name.get(r.actor) ?? 'Someone', r.n ?? 1, r.text ?? 'an event'));
      const more = mine.length - lines.length;
      const r = await deliver([d], { title: 'Good morning from Smokies Live', body: lines.join(' · ') + (more > 0 ? ` · and ${more} more` : ''),
        url: mine.length === 1 ? urlFor(mine[0]) : '#activity', tag: 'morning' });
      sent += r.sent;
    }
  }
  return { people: byUser.size, sent };
}

// Weather warnings worth waking someone for. Watches and advisories stay in the app (no panic).
const URGENT = /^(Tornado Warning|Tornado Watch|Severe Thunderstorm Warning|Flash Flood Warning|Flood Warning|Winter Storm Warning|Ice Storm Warning|Blizzard Warning|High Wind Warning|Red Flag Warning|Fire Warning|Extreme Cold Warning|Wind Chill Warning|Extreme Heat Warning|Excessive Heat Warning|Evacuation Immediate|Shelter In Place Warning|Civil Emergency Message|Law Enforcement Warning|Dam Break Warning|Hazardous Materials Warning)$/;
// Counties the app covers (FIPS codes as the weather service lists them).
const COUNTIES = new Set(['047155', '047009', '047093', '047089', '047029', '047123', '047063', '047057', '047059', '047105', '047173',
  '037173', '037087', '037099', '037075', '037115', '037021', '037113', '037039']);
const NWS = { 'user-agent': 'SmokiesLive/1.0 (smokies-live community app)', accept: 'application/geo+json' };
const zoneCache = new Map<string, any>();
async function zoneShape(url: string) {
  if (!zoneCache.has(url)) zoneCache.set(url, fetch(url, { headers: NWS }).then(r => r.ok ? r.json() : null).then(j => j?.geometry ?? null).catch(() => null));
  return zoneCache.get(url);
}
function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inShape(x: number, y: number, g: any): boolean {
  if (!g) return false;
  if (g.type === 'Polygon') return inRing(x, y, g.coordinates[0]) && !g.coordinates.slice(1).some((h: number[][]) => inRing(x, y, h));
  if (g.type === 'MultiPolygon') return g.coordinates.some((p: number[][][]) => inShape(x, y, { type: 'Polygon', coordinates: p }));
  if (g.type === 'GeometryCollection') return g.geometries.some((s: any) => inShape(x, y, s));
  return false;
}
const until = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' });
async function weatherAlerts() {
  const feats: any[] = [];
  for (const area of ['TN', 'NC']) {
    const r = await fetch(`https://api.weather.gov/alerts/active?status=actual&message_type=alert&area=${area}`, { headers: NWS }).catch(() => null);
    if (r?.ok) feats.push(...((await r.json()).features ?? []));
  }
  const fresh = feats.filter(f => URGENT.test(f.properties?.event ?? '') && (f.properties.geocode?.SAME ?? []).some((c: string) => COUNTIES.has(c))
    && new Date(f.properties.ends || f.properties.expires) > new Date());
  const out = [];
  for (const f of fresh) {
    const p = f.properties;
    const { data: done } = await db.from('pushed_alerts').select('id').eq('id', p.id).maybeSingle();
    if (done) continue;
    const shapes = f.geometry ? [f.geometry] : (await Promise.all((p.affectedZones ?? []).slice(0, 60).map(zoneShape))).filter(Boolean);
    const words = String(p.instruction || p.description || '').replace(/\s+/g, ' ').replace(/^\* /, '').trim();
    out.push({
      id: p.id, event: p.event, shapes,
      msg: { title: `${p.event} for your area`, body: `Until ${until(p.ends || p.expires)}. ${words}`.slice(0, 240), url: '#today', tag: 'wx' + p.event.replace(/\W/g, ''), urgent: /Tornado Warning|Flash Flood Warning|Evacuation|Shelter|Civil|Dam Break|Fire Warning/.test(p.event) },
    });
  }
  return out;
}

/* ---------------- delivery ---------------- */
type Dev = { token: string; platform: string; sub: any; lng: number | null; lat: number | null; topics: string[] | null };
async function deliver(list: Dev[], m: any) {
  const data: Record<string, string> = {}; if (m.url) data.url = String(m.url); if (m.lng != null) { data.lng = String(m.lng); data.lat = String(m.lat); }
  const sa = env('FCM_SERVICE_ACCOUNT') ? JSON.parse(env('FCM_SERVICE_ACCOUNT')) : null;
  const apnsHost = env('APNS_PRODUCTION') === 'true' ? 'https://api.push.apple.com' : 'https://api.sandbox.push.apple.com';
  const v = list.some(d => d.platform === 'web') ? await getVapid() : null;
  const webMsg = { title: m.title, body: m.body ?? '', url: m.url ?? '', tag: m.tag ?? '' };
  const dead: string[] = []; let sent = 0;
  await Promise.all(list.map(async d => {
    try {
      if (d.platform === 'web' && v && d.sub) {
        const q = await webPushRequest(d.sub, webMsg, v, SITE, !!m.urgent);
        const r = await fetch(q.url, q.init);
        if (r.ok) sent++; else if (r.status === 404 || r.status === 410 || r.status === 403) dead.push(d.token);
      } else if (d.platform === 'android' && sa) {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, { method: 'POST',
          headers: { authorization: 'Bearer ' + await fcmAccess(sa), 'content-type': 'application/json' },
          body: JSON.stringify({ message: { token: d.token, notification: { title: m.title, body: m.body ?? '' }, data,
            android: { priority: 'high', notification: { channel_id: 'smokies', sound: 'smokies_chime', color: '#F2A65A' } } } }) });
        if (r.ok) sent++; else if (r.status === 404 || r.status === 400) dead.push(d.token);
      } else if (d.platform === 'ios' && env('APNS_KEY')) {
        const r = await fetch(`${apnsHost}/3/device/${d.token}`, { method: 'POST',
          headers: { authorization: 'bearer ' + await apnsAuth(), 'apns-topic': env('APNS_BUNDLE_ID') || 'net.offnon.smokieslive', 'apns-push-type': 'alert', 'apns-priority': '10' },
          body: JSON.stringify({ aps: { alert: { title: m.title, body: m.body ?? '' }, sound: 'default' }, ...data }) });
        if (r.ok) sent++; else if (r.status === 410 || r.status === 400) dead.push(d.token);
      }
    } catch (_) { /* one bad device never stops the rest */ }
  }));
  if (dead.length) await db.from('devices').delete().in('token', dead);
  return { matched: list.length, sent, removed: dead.length };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method === 'GET') {
    if (new URL(req.url).searchParams.has('vapid')) { try { return json({ key: (await getVapid()).pub }); } catch (e) { return json({ error: String(e) }, 500); } }
    return new Response('no', { status: 405, headers: CORS });
  }
  if (req.method !== 'POST') return new Response('no', { status: 405, headers: CORS });
  let m = await req.json().catch(() => ({}));
  const cols = 'token,platform,sub,lng,lat,topics';

  if (typeof m.test === 'string') { // "you're all set", only to a browser that is already registered
    // only a browser that registered in the last 10 minutes, so nobody can use this to pester a device
    const { data: d } = await db.from('devices').select(cols).eq('token', m.test).eq('platform', 'web').gte('seen_at', new Date(Date.now() - 10 * 60e3).toISOString()).maybeSingle();
    if (!d) return json({ error: 'not registered' }, 404);
    return json(await deliver([d], { title: 'Notifications are on', body: "We'll let you know about family posts, messages and weather warnings near home.", url: '#feed', tag: 'hello' }));
  }

  if (m.check_alerts) { // new weather warnings, to the people inside the warned area
    const alerts = await weatherAlerts();
    if (!alerts.length) return json({ alerts: 0 });
    const { data: devs } = await db.from('devices').select(cols).contains('topics', ['alerts']).not('lat', 'is', null)
      .gte('lat', 34.9).lte('lat', 36.6).gte('lng', -84.8).lte('lng', -82.0);
    const report = [];
    for (const a of alerts) {
      const { data: claimed } = await db.from('pushed_alerts').upsert({ id: a.id, event: a.event }, { onConflict: 'id', ignoreDuplicates: true }).select('id');
      if (!claimed?.length) continue; // another run already sent it
      const list = (devs ?? []).filter(d => a.shapes.some((g: any) => inShape(d.lng!, d.lat!, g)));
      const r = await deliver(list, a.msg);
      await db.from('pushed_alerts').update({ sent: r.sent }).eq('id', a.id);
      report.push({ event: a.event, ...r });
    }
    return json({ alerts: report });
  }

  if (m.morning) return json(await morning());

  if (m.notification_id != null) { m = await forNotification(Number(m.notification_id)); if (!m) return json({ skipped: true }); }
  else if (!env('PUSH_SECRET') || req.headers.get('x-push-secret') !== env('PUSH_SECRET')) return new Response('no', { status: 401, headers: CORS });
  if (!m.title) return new Response('title required', { status: 400, headers: CORS });
  let q = db.from('devices').select(cols);
  if (m.user_ids) q = q.in('user_id', m.user_ids);
  const { data: devs, error } = await q;
  if (error) return new Response(error.message, { status: 500, headers: CORS });
  // Likes, comments, messages and family posts are on unless the person switched that kind off ('no:<kind>'
  // under More → Notifications); weather and manual alerts go only to devices that keep 'alerts' on.
  const topic = m.topic || 'alerts';
  const wants = (d: Dev) => topic === '*' || (topic in LINES ? !(d.topics ?? []).includes('no:' + topic) : (d.topics ?? []).includes(topic));
  const list = (devs ?? []).filter(d => wants(d) &&
    (m.lng == null || m.lat == null || d.lng == null || km(m.lng, m.lat, d.lng, d.lat!) <= (m.radius_km ?? 40)));
  return json(await deliver(list, m));
});
