// Smokies Live: planes overhead, one small file.
// In Supabase: Edge Functions > Deploy a new function > Via Editor, name it exactly  planes
// paste all of this, then press Deploy. Then open the function's Details and turn OFF "Verify JWT"
// (anyone may read the planes; there is nothing private here).
// The last line must say END OF planes. If it doesn't, the paste got cut off: paste it again.
//
// Live airplane positions over the Smokies, from adsb.lol (free, open data under the ODbL licence:
// "Contains information from adsb.lol"). Browsers can't read adsb.lol directly, so this passes it
// through, trimmed to what the map needs, and shares one answer between everyone for 8 seconds so
// a busy evening costs adsb.lol (and our free plan) almost nothing.

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'GET, OPTIONS' };
const SRC = 'https://api.adsb.lol/v2/point/35.75/-83.55/90'; // 90 nautical miles around the park
let cache: { at: number; body: string } | null = null;
let pending: Promise<string> | null = null;

async function load(): Promise<string> {
  const r = await fetch(SRC, { headers: { 'user-agent': 'SmokiesLive/1.0 (community map; smokieslive.tech)' } });
  if (!r.ok) throw new Error('adsb.lol ' + r.status);
  const j = await r.json();
  const now = j.now ? Math.round(j.now / (j.now > 1e11 ? 1000 : 1)) : Math.round(Date.now() / 1000);
  // [hex, callsign, lng, lat, altitude ft (0 = on the ground), ground speed kt, track deg, climb ft/min, type, registration, seconds since seen, category]
  const ac = (j.ac ?? []).filter((a: any) => a.lat != null && a.lon != null && (a.seen_pos ?? 0) < 60).map((a: any) => [
    a.hex, String(a.flight ?? '').trim(), +a.lon.toFixed(4), +a.lat.toFixed(4),
    a.alt_baro === 'ground' ? 0 : Math.round(a.alt_geom ?? a.alt_baro ?? 0), Math.round(a.gs ?? 0), Math.round(a.track ?? a.true_heading ?? 0),
    Math.round(a.geom_rate ?? a.baro_rate ?? 0), a.t ?? '', a.r ?? '', Math.round(a.seen_pos ?? 0), a.category ?? '',
  ]);
  return JSON.stringify({ now, ac, src: 'adsb.lol (ODbL)' });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (cache && Date.now() - cache.at < 8000) return new Response(cache.body, { headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'public, max-age=8' } });
  try {
    pending ??= load().finally(() => { pending = null; });
    const body = await pending;
    cache = { at: Date.now(), body };
    return new Response(body, { headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'public, max-age=8' } });
  } catch (e) {
    if (cache) return new Response(cache.body, { headers: { ...CORS, 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { ...CORS, 'content-type': 'application/json' } });
  }
});
// END OF planes
