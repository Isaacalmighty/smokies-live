// Smokies Live send-push, file 4 of 7: delivery.ts
// Delivery: sends one message to a list of phones and browsers, and removes ones that are gone.
// In Supabase: this must be its own file named exactly delivery.ts next to index.ts.
// The last line must say END OF delivery.ts. If it doesn't, the paste got cut off: paste it again.
import { db, env, SITE, fcmAccess, apnsAuth } from './shared.ts';
import { getVapid, webPushRequest } from './webpush.ts';

/* ---------------- delivery ---------------- */
export type Dev = { token: string; platform: string; sub: any; lng: number | null; lat: number | null; topics: string[] | null };
export async function deliver(list: Dev[], m: any) {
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

export const PART_DELIVERY = 'ok'; // END OF delivery.ts
