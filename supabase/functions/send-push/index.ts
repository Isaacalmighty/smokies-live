// Smokies Live: send notifications to phones and computers (Supabase Edge Function).
// Each device's topics hold its choices: 'alerts' = weather warnings on, 'no:like' etc. = that kind off.
//
// Three kinds of sender:
//   POST { notification_id }        from the database for likes, comments, messages, group posts, friend posts and events
//                                   (05_videos_messages.sql, 21_notify_1..3.sql)
//   POST { morning: true }          8 AM Eastern from the database (21_notify_1.sql): one "Good morning" note with the
//                                   likes and friend news that came in overnight (they wait quietly 10 PM to 7 AM)
//   POST { daily: true }            7 AM Eastern from the database (23_daily.sql): "Today in the Smokies" (weather + events)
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
//
// HOW IT'S SPLIT (so each file is small enough to paste from a phone): index.ts (this one), shared.ts,
// webpush.ts, delivery.ts, lines.ts, weather.ts and daily.ts. All seven live together in the send-push function.
// Every file ends with a line saying END OF <its name>; a cut-off paste makes Deploy fail with an error,
// so it can never go live half-pasted.
import { db, env, CORS, json, PART_SHARED } from './shared.ts';
import { getVapid, PART_WEBPUSH } from './webpush.ts';
import { deliver, type Dev, PART_DELIVERY } from './delivery.ts';
import { km, LINES, forNotification, morning, PART_LINES } from './lines.ts';
import { weatherAlerts, inShape, PART_WEATHER } from './weather.ts';
import { daily, PART_DAILY } from './daily.ts';
const PARTS = [PART_SHARED, PART_WEBPUSH, PART_DELIVERY, PART_LINES, PART_WEATHER, PART_DAILY];
if (PARTS.some(p => p !== 'ok')) throw new Error('send-push: a file is missing or cut off');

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
  if (m.daily) return json(await daily());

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
// END OF index.ts
