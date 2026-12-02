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
  return out;
}

export const PART_WEATHER = 'ok'; // END OF weather.ts
