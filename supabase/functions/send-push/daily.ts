// Smokies Live send-push, file 7 of 7: daily.ts
// "Today in the Smokies": one short morning note for everyone who keeps it on (weather near their home
// town, plus what's on today). Sent once a day; the "no:daily" switch turns it off.
// In Supabase: this must be its own file named exactly daily.ts next to index.ts.
// The last line must say END OF daily.ts. If it doesn't, the paste got cut off: paste it again.
import { db } from './shared.ts';
import { deliver, type Dev } from './delivery.ts';

const NWS = { 'user-agent': 'SmokiesLive/1.0 (smokies-live community app)', accept: 'application/geo+json' };
const FEEDS = 'https://raw.githubusercontent.com/Isaacalmighty/smokies-live/feeds/live/';
const HOME = { lng: -83.5649, lat: 35.8681 }; // Sevierville, for anyone without a home town
const DAYS = [0, 1, 2, 3, 4, 5, 6]; // Sunday = 0 (all week)

const nyNow = () => { const s = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short' });
  const [, wd, mo, d, y, h] = s.match(/(\w+), (\d+)\/(\d+)\/(\d+), (\d+)/) ?? [];
  return { day: `${y}-${mo}-${d}`, hour: Number(h) % 24, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd) }; };

// today's forecast for one spot: "High 52°, mostly sunny"
async function forecast(lng: number, lat: number) {
  try {
    const p = await fetch(`https://api.weather.gov/points/${lat.toFixed(3)},${lng.toFixed(3)}`, { headers: NWS }).then(r => r.ok ? r.json() : null);
    const f = p?.properties?.forecast && await fetch(p.properties.forecast, { headers: NWS }).then(r => r.ok ? r.json() : null);
    const day = (f?.properties?.periods ?? []).find((x: any) => x.isDaytime) ?? f?.properties?.periods?.[0];
    if (!day) return '';
    return `${day.isDaytime ? 'High' : 'Low'} ${day.temperature}°, ${String(day.shortForecast || '').toLowerCase()}`;
  } catch (_) { return ''; }
}

// what's starting today, from the same events list the app shows
async function eventsToday(day: string) {
  try {
    const j = await fetch(FEEDS + 'events.json').then(r => r.ok ? r.json() : null);
    const items = (j?.items ?? []).filter((e: any) => e.start === day || (e.start <= day && e.end === day));
    return items.map((e: any) => String(e.title || '').slice(0, 60)).filter(Boolean);
  } catch (_) { return []; }
}

export async function daily() {
  const t = nyNow();
  if (t.hour !== 7 || !DAYS.includes(t.wd)) return { skipped: 'not 7 AM' };
  // once a day, even if this gets knocked on again (a stranger can't make it send twice)
  const { data: claimed } = await db.from('pushed_alerts').upsert({ id: 'daily-' + t.day, event: 'daily' }, { onConflict: 'id', ignoreDuplicates: true }).select('id');
  if (!claimed?.length) return { skipped: 'already sent today' };
  const { data: devs } = await db.from('devices').select('token,platform,sub,lng,lat,topics');
  const list = ((devs ?? []) as Dev[]).filter(d => !(d.topics ?? []).includes('no:daily'));
  const ev = await eventsToday(t.day);
  const evLine = ev.length ? `Today: ${ev[0]}${ev.length > 1 ? ` and ${ev.length - 1} more` : ''}.` : 'Tap for roads, events and the sunrise forecast.';
  // one forecast per home area (about 15 km), at most 12 areas
  const groups = new Map<string, Dev[]>();
  for (const d of list) { const k = d.lat != null ? `${(Math.round(d.lat * 8) / 8).toFixed(3)},${(Math.round(d.lng! * 8) / 8).toFixed(3)}` : 'home'; groups.set(k, [...(groups.get(k) ?? []), d]); }
  let sent = 0, n = 0;
  for (const [k, ds] of groups) {
    const [lat, lng] = k === 'home' || n++ >= 12 ? [HOME.lat, HOME.lng] : k.split(',').map(Number);
    const wx = await forecast(lng, lat);
    const r = await deliver(ds, { title: wx ? `Today in the Smokies: ${wx}` : 'Today in the Smokies', body: evLine, url: '#today', tag: 'daily' });
    sent += r.sent;
  }
  await db.from('pushed_alerts').update({ sent }).eq('id', 'daily-' + t.day);
  return { devices: list.length, sent };
}

export const PART_DAILY = 'ok'; // END OF daily.ts
