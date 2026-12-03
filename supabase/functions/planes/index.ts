// Smokies Live: planes overhead, one small file.
// In Supabase: Edge Functions > planes > Code, replace everything with this file, then press Deploy.
// ("Verify JWT" stays OFF: anyone may read the planes; there is nothing private here.)
// The last line must say END OF planes. If it doesn't, the paste got cut off: paste it again.
//
// Live airplane positions over the Smokies, from adsb.lol (free, open data under the ODbL licence:
// "Contains information from adsb.lol"). Browsers can't read adsb.lol directly, so this passes it
// through, trimmed to what the map needs.
//
// adsb.lol allows 500 requests a day from one server. So this asks at most every 30 seconds, and
// when the day's allowance runs low it spaces requests out so it never runs dry. Everyone shares
// the same answer; the app glides each plane along its heading between updates.

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'GET, OPTIONS' };
const SRC = 'https://api.adsb.lol/v2/point/35.75/-83.55/90'; // 90 nautical miles around the park
const MIN_GAP = 30e3; // never ask adsb.lol more than every 30 seconds
let cache: { at: number; ac: any[] } | null = null;
let nextAt = 0; // don't ask adsb.lol again before this time
let pending: Promise<void> | null = null;
let limited = false;

async function load(): Promise<void> {
  const r = await fetch(SRC, { headers: { 'user-agent': 'SmokiesLive/1.0 (community map; smokieslive.tech)' } });
  const left = Number(r.headers.get('x-ratelimit-remaining')), reset = Number(r.headers.get('x-ratelimit-reset')); // requests left today, seconds until the allowance resets
  if (r.status === 429) { limited = true; nextAt = Date.now() + (reset > 0 ? Math.min(reset, 6 * 3600) : 1800) * 1000; return; }
  if (!r.ok) { nextAt = Date.now() + 60e3; throw new Error('adsb.lol ' + r.status); }
  limited = false;
  // spread what's left of today's allowance over the hours until it resets (keeping 10% spare)
  const gap = left > 0 && reset > 0 ? Math.max(MIN_GAP, (reset / (left * 0.9)) * 1000) : MIN_GAP;
  nextAt = Date.now() + Math.min(gap, 10 * 60e3);
  const j = await r.json();
  // [hex, callsign, lng, lat, altitude ft (0 = on the ground), ground speed kt, track deg, climb ft/min, type, registration, seconds since seen, category]
  const ac = (j.ac ?? []).filter((a: any) => a.lat != null && a.lon != null && (a.seen_pos ?? 0) < 60).map((a: any) => [
    a.hex, String(a.flight ?? '').trim(), +a.lon.toFixed(4), +a.lat.toFixed(4),
    a.alt_baro === 'ground' ? 0 : Math.round(a.alt_geom ?? a.alt_baro ?? 0), Math.round(a.gs ?? 0), Math.round(a.track ?? a.true_heading ?? 0),
    Math.round(a.geom_rate ?? a.baro_rate ?? 0), a.t ?? '', a.r ?? '', Math.round(a.seen_pos ?? 0), a.category ?? '',
  ]);
  cache = { at: Date.now(), ac };
}

const reply = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'public, max-age=15' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (Date.now() >= nextAt) {
    pending ??= load().catch(() => { }).finally(() => { pending = null; });
    await pending;
  }
  // age: how many seconds old these positions are, so the app can move each plane forward to now
  if (cache && Date.now() - cache.at < 20 * 60e3) return reply({ age: Math.round((Date.now() - cache.at) / 1000), ac: cache.ac, next: Math.max(0, Math.round((nextAt - Date.now()) / 1000)), limited, src: 'adsb.lol (ODbL)' });
  return reply({ error: limited ? 'daily limit' : 'unavailable', limited, retry: Math.max(60, Math.round((nextAt - Date.now()) / 1000)) }, 503);
});
// END OF planes
