// Smokies Live send-push, file 6 of 7: weather.ts
// Weather warnings worth waking someone for (National Weather Service).
// In Supabase: this must be its own file named exactly weather.ts next to index.ts.
// The last line must say END OF weather.ts. If it doesn't, the paste got cut off: paste it again.
import { db } from './shared.ts';

// Weather warnings worth waking someone for. Watches and advisories stay in the app (no panic).
export const URGENT = /^(Tornado Warning|Tornado Watch|Severe Thunderstorm Warning|Flash Flood Warning|Flood Warning|Winter Storm Warning|Ice Storm Warning|Blizzard Warning|High Wind Warning|Red Flag Warning|Fire Warning|Extreme Cold Warning|Wind Chill Warning|Extreme Heat Warning|Excessive Heat Warning|Evacuation Immediate|Shelter In Place Warning|Civil Emergency Message|Law Enforcement Warning|Dam Break Warning|Hazardous Materials Warning)$/;
// Counties the app covers (FIPS codes as the weather service lists them).
export const COUNTIES = new Set(['047155', '047009', '047093', '047089', '047029', '047123', '047063', '047057', '047059', '047105', '047173',
  '037173', '037087', '037099', '037075', '037115', '037021', '037113', '037039']);
export const NWS = { 'user-agent': 'SmokiesLive/1.0 (smokies-live community app)', accept: 'application/geo+json' };
export const zoneCache = new Map<string, any>();
export async function zoneShape(url: string) {
  if (!zoneCache.has(url)) zoneCache.set(url, fetch(url, { headers: NWS }).then(r => r.ok ? r.json() : null).then(j => j?.geometry ?? null).catch(() => null));
  return zoneCache.get(url);
}
export function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inShape(x: number, y: number, g: any): boolean {
  if (!g) return false;
  if (g.type === 'Polygon') return inRing(x, y, g.coordinates[0]) && !g.coordinates.slice(1).some((h: number[][]) => inRing(x, y, h));
  if (g.type === 'MultiPolygon') return g.coordinates.some((p: number[][][]) => inShape(x, y, { type: 'Polygon', coordinates: p }));
  if (g.type === 'GeometryCollection') return g.geometries.some((s: any) => inShape(x, y, s));
  return false;
}
export const until = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' });
export async function weatherAlerts() {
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
  return out.concat(await auroraAlerts());
}

// Northern lights. Rare this far south (a few nights in a strong year), so when NOAA says the
// lights could reach us it's worth a heads-up: once in the afternoon if a big storm is forecast for
// tonight, and once if it's actually happening after dark. Goes to everyone in the area with
// weather alerts on.
const AREA = [{ type: 'Polygon', coordinates: [[[-84.8, 34.9], [-82.0, 34.9], [-82.0, 36.6], [-84.8, 36.6], [-84.8, 34.9]]] }];
function sunAlt(d: Date, lat = 35.65, lng = -83.5) { // degrees above the horizon, good to about a degree
  const R = Math.PI / 180, n = d.valueOf() / 864e5 - 10957.5, L = (280.46 + 0.9856474 * n) * R, g = (357.528 + 0.9856003 * n) * R;
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, eps = 23.439 * R, dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), gmst = (280.46061837 + 360.98564736629 * n) * R;
  const H = gmst + lng * R - ra;
  return Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(H)) / R;
}
async function auroraAlerts() {
  const out: any[] = [];
  try {
    const now = new Date(), dark = sunAlt(now) < -12;
    const night = new Date(now.valueOf() - 12 * 3600e3).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // the evening this night began
    const k1 = await fetch('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json').then(r => r.ok ? r.json() : []);
    const kpNow = Math.max(0, ...k1.slice(-10).map((x: any) => +x.estimated_kp || 0));
    const fc = await fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json').then(r => r.ok ? r.json() : []);
    const soon = fc.map((r: any) => Array.isArray(r) ? { t: r[0], kp: +r[1] } : { t: r.time_tag, kp: +r.kp })
      .filter((r: any) => r.t && r.t !== 'time_tag').filter((r: any) => { const t = new Date(r.t.replace(' ', 'T') + 'Z').valueOf(); return t > now.valueOf() - 3 * 3600e3 && t < now.valueOf() + 15 * 3600e3; });
    const kpSoon = Math.max(0, ...soon.map((r: any) => r.kp));
    const h = +now.toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
    const add = async (id: string, title: string, body: string) => {
      const { data: done } = await db.from('pushed_alerts').select('id').eq('id', id).maybeSingle();
      if (!done) out.push({ id, event: 'Aurora', shapes: AREA, msg: { title, body, url: '#sky', tag: 'aurora' } });
    };
    if (dark && kpNow >= 6.67) await add('aurora-now-' + night, 'Northern lights possible right now',
      `A strong solar storm is under way (Kp ${kpNow.toFixed(1)}). Get somewhere dark with a clear view north, like Newfound Gap or the Foothills Parkway, and try your phone camera: it picks up the glow before your eyes do.`);
    else if (h >= 12 && h < 21 && kpSoon >= 7) await add('aurora-watch-' + now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), 'Northern lights could reach the Smokies tonight',
      `NOAA expects a strong solar storm tonight (Kp ${kpSoon.toFixed(0)}). If the sky is clear, look low in the north after dark from a high, dark spot. Smokies Live will tell you if it starts.`);
  } catch (_) { /* space weather is a bonus; never block weather warnings */ }
  return out;
}

export const PART_WEATHER = 'ok'; // END OF weather.ts
