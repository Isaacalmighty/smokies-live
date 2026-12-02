/* ---------- In the park: road and trail closures, bears, snow on the peaks, trailhead parking ----------
   Four "Show on map" switches, all off until someone turns them on:
     parkroads  every main park road colored open / caution / closed, and closed trails
     bears      the park's bear warnings and bear closures, plus neighbors' bear sightings
     snow       snow on the ground and snow coming tonight on the high peaks
     parking    how full the busy trailhead lots likely are right now, and when they fill
   Data: live/park.json (scripts/fetch_park.py, every 10 minutes from the Park Service, NOAA and
   the National Weather Service) and live/flow.json (TomTom road speeds). Parking is an estimate:
   the usual pattern for the month, day and hour, nudged by today's weather, holidays, closures and
   how slow the park roads are right now. Roads are drawn from the map's own road data, so the
   only download is one small JSON file. */
(() => {
  'use strict';
  const FEEDS = 'https://raw.githubusercontent.com/Isaacalmighty/smokies-live/feeds/live/';
  const TZ = 'America/New_York';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https:\/\//.test(u || '') ? u : '';
  const KEYS = ['parkroads', 'bears', 'snow', 'parking'];
  const S = { on: Object.fromEntries(KEYS.map(k => [k, false])), park: null, flow: null, markers: { parkroads: [], bears: [], snow: [], parking: [] }, loaded: 0 };
  try { const s = JSON.parse(localStorage.getItem('sl-show') || '{}'); KEYS.forEach(k => { if (s[k]) S.on[k] = true; }); } catch (e) { }
  const mapOf = () => window.__smokies && window.__smokies.map;

  /* ---------- the park's roads, as named in the map's road data ---------- */
  const ROAD_NAMES = {
    newfound: ['Newfound Gap Road North', 'Newfound Gap Road South', 'Newfound Gap Road'],
    cadescove: ['Cades Cove Loop Road'],
    littleriver: ['Little River Gorge Road', 'Little River Road'],
    fightingcreek: ['Fighting Creek Gap Road'],
    laurel: ['Laurel Creek Road'],
    kuwohi: ['Kuwohi Access Road', 'Kuwohi Road', 'Clingmans Dome Road'],
    roaringfork: ['Roaring Fork Motor Nature Trail'],
    cherokeeorchard: ['Cherokee Orchard Road'],
    foothills: ['Foothills Parkway', 'Foothills Parkway Access Road A', 'Foothills Parkway Access Road B', 'Foothills Parkway West Access Road'],
    bypass: ['Gatlinburg Bypass Road'],
    hq: ['Park Headquarters Road'],
    richmountain: ['Rich Mountain Road'],
    parsonbranch: ['Parson Branch Road'],
    heintooga: ['Heintooga Ridge Road'],
    balsam: ['Balsam Mountain Road'],
    cataloochee: ['Cataloochee Entrance Road', 'Cataloochee Creek Road'],
    elkmont: ['Elkmont Road'],
  };
  const BIG3 = ['newfound', 'cadescove', 'littleriver', 'kuwohi'];
  const SHORT = { newfound: 'Newfound Gap Rd', cadescove: 'Cades Cove Loop', littleriver: 'Little River Rd', fightingcreek: 'Fighting Creek Gap Rd', kuwohi: 'Kuwohi Rd', roaringfork: 'Roaring Fork', laurel: 'Laurel Creek Rd', cherokeeorchard: 'Cherokee Orchard Rd', foothills: 'Foothills Pkwy', bypass: 'Gatlinburg Bypass' };
  // only inside the park and its doorstep, so a same-named street in Knoxville never lights up
  const PARK_AREA = { type: 'Polygon', coordinates: [[[-84.06, 35.40], [-82.94, 35.40], [-82.94, 35.84], [-84.06, 35.84], [-84.06, 35.40]]] };
  const FLOW_OF = { newfound: 'newfound', kuwohi: 'kuwohi', laurel: 'laurel', cadescove: 'loop' };
  const STATUS = { open: ['Open', '#7fe08a'], caution: ['Delays', '#ffb547'], closed: ['Closed', '#ff5a4f'] };

  /* ---------- trailheads for the parking estimate ----------
     id, name, lng, lat, road key, flow id, spaces (about), how popular (1 = a busy lot), sunrise spot */
  const LOTS = [
    ['laurel', 'Laurel Falls', -83.5953, 35.6795, 'fightingcreek', null, 90, 1.3],
    ['alum', 'Alum Cave', -83.4511, 35.6290, 'newfound', 'newfound', 70, 1.25],
    ['chimney', 'Chimney Tops', -83.4750, 35.6363, 'newfound', 'newfound', 60, 1.1],
    ['newfoundgap', 'Newfound Gap overlook', -83.4255, 35.6111, 'newfound', 'newfound', 150, 1.0, true],
    ['kuwohi', 'Kuwohi (Clingmans Dome)', -83.4960, 35.5575, 'kuwohi', 'kuwohi', 300, 1.15, true],
    ['cades', 'Cades Cove loop entrance', -83.7737, 35.6037, 'cadescove', 'loop', 200, 1.15],
    ['abrams', 'Abrams Falls', -83.8526, 35.5911, 'cadescove', 'loop', 60, 1.05],
    ['rainbow', 'Rainbow Falls', -83.4985, 35.6747, 'cherokeeorchard', null, 80, 1.05],
    ['grotto', 'Grotto Falls (Trillium Gap)', -83.4633, 35.6803, 'roaringfork', null, 35, 1.0],
    ['sugarlands', 'Sugarlands Visitor Center', -83.5368, 35.6854, 'newfound', null, 250, 0.95],
    ['elkmont', 'Elkmont (Little River Trail)', -83.5806, 35.6563, 'elkmont', null, 60, 0.85],
    ['ramsey', 'Ramsey Cascades', -83.3576, 35.7029, 'greenbrier', null, 40, 0.8],
    ['oconaluftee', 'Oconaluftee Visitor Center', -83.3065, 35.5130, 'newfound', null, 200, 0.75],
    ['deepcreek', 'Deep Creek', -83.4337, 35.4647, null, null, 120, 0.8],
  ];
  const MONTH = [0.35, 0.4, 0.6, 0.75, 0.85, 1.0, 1.0, 0.85, 0.8, 1.05, 0.7, 0.5];
  const DOW = [0.9, 0.7, 0.6, 0.6, 0.65, 0.8, 1.0]; // Sunday .. Saturday
  const HOUR = [0, 0, 0, 0, 0, 0.03, 0.08, 0.18, 0.38, 0.62, 0.85, 0.97, 1, 1, 0.96, 0.86, 0.72, 0.55, 0.38, 0.22, 0.1, 0.04, 0.01, 0];
  const SUNRISE_HOUR = [0, 0, 0, 0, 0.05, 0.25, 0.55, 0.6, 0.45, 0.55, 0.8, 0.95, 1, 1, 0.95, 0.88, 0.8, 0.75, 0.8, 0.6, 0.25, 0.05, 0.01, 0];

  /* ---------- time in the Smokies ---------- */
  function local(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
  }
  function holiday(t) { // the busiest days of the year act like a big Saturday
    const nth = (m, wd, n) => { const f = new Date(Date.UTC(t.y, m - 1, 1)).getUTCDay(); return 1 + ((wd - f + 7) % 7) + (n - 1) * 7; };
    const last = (m, wd) => { const L = new Date(Date.UTC(t.y, m, 0)); return L.getUTCDate() - ((L.getUTCDay() - wd + 7) % 7); };
    const md = t.m * 100 + t.d, tg = nth(11, 4, 4), mem = last(5, 1), lab = nth(9, 1, 1);
    return md >= 1224 || md <= 101 || (md >= 701 && md <= 706) || (t.m === 11 && t.d >= tg && t.d <= tg + 3) || (t.m === 5 && t.d >= mem - 2 && t.d <= mem) || (t.m === 9 && t.d >= lab - 2 && t.d <= lab) || (t.m === 8 && t.d >= lab - 2 + 31);
  }
  function wxFactor(hourIdx) { // rain keeps people home; a cold snap too, unless it's snowing up high
    const w = window.Live && Live.st && Live.st.wx; if (!w || !w.hourly) return 1;
    const H = w.hourly, i = hourIdx; const p = (H.precipitation_probability || [])[i], tf = (H.temperature_2m || [])[i];
    let f = 1; if (p >= 70) f *= 0.65; else if (p >= 45) f *= 0.82;
    if (tf != null && tf < 32) f *= 0.8; if (tf != null && tf > 70 && tf < 88) f *= 1.05;
    return f;
  }
  function hourIndex(h) { // index into Open-Meteo's hourly list for today at hour h
    const w = window.Live && Live.st && Live.st.wx; if (!w || !w.hourly) return -1;
    const t = local(), key = `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`;
    return w.hourly.time.indexOf(key);
  }
  const roadOf = k => (S.park && S.park.roads || []).find(r => r.key === k);
  function roadStatus(k) { // the Park Service's word first, then the gate schedule and live traffic
    const r = roadOf(k); if (!k) return { status: 'open', why: [] };
    const out = r ? { ...r, why: [...(r.why || [])] } : { key: k, status: 'open', why: [] };
    if (k === 'cadescove' && out.status !== 'closed') {
      const w = window.Live && Live.st && Live.st.wx, t = local();
      if (w && w.daily) {
        const hm = s => { const m = String(s).match(/T(\d\d):(\d\d)/); return m ? +m[1] * 60 + +m[2] : null; };
        const now = t.h * 60 + t.min, up = hm(w.daily.sunrise[0]), down = hm(w.daily.sunset[0]);
        if (up != null && (now < up - 15 || now > down + 10)) { out.status = 'closed'; out.night = true; out.why.unshift(`The loop's gates are closed to cars from sunset to sunrise. Opens about ${fmtHM(up)}.`); }
      }
    }
    const fid = FLOW_OF[k], f = fid && S.flow && (S.flow.items || []).find(x => x.id === fid);
    if (f && f.closed && out.status !== 'closed') { out.status = 'closed'; out.live = true; out.why.unshift('Live traffic data shows the road closed right now.'); }
    if (f && !f.closed && out.status === 'open' && f.free && f.cur / f.free < 0.55) { out.status = 'caution'; out.slow = true; out.why.unshift(`Slow: about ${Math.round(f.cur)} mph where it's usually ${Math.round(f.free)}.`); }
    return out;
  }
  const fmtHM = m => { const h = Math.floor(m / 60), mm = m % 60; return `${(h % 12) || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const fmtH = h => h === 0 ? 'midnight' : h === 12 ? 'noon' : `${(h % 12) || 12} ${h < 12 ? 'AM' : 'PM'}`;

  /* ---------- parking estimate ---------- */
  function busy(lot, h, live) {
    const [, , , , road, fid, , pop, sunrise] = lot, t = local();
    const st = road ? roadStatus(road) : { status: 'open' };
    if (st.status === 'closed' && !st.night) return { v: 0, closed: true, why: st.why[0] || 'The road there is closed.' };
    let v = pop * MONTH[t.m - 1] * (holiday(t) ? 1.15 : DOW[t.dow]) * (sunrise ? SUNRISE_HOUR : HOUR)[h];
    const hi = hourIndex(h); if (hi >= 0) v *= wxFactor(hi);
    if (sunrise && window.Park && S.park && S.park.snow && S.park.snow.peaks) { const sp = S.park.snow.peaks.find(p => p.id === 'kuwohi'); if (sp && sp.depth_in >= 1 && t.m >= 11) v *= 1.15; } // fresh snow brings people up high
    if (live) { const f = fid && S.flow && (S.flow.items || []).find(x => x.id === fid); if (f && f.free) { const r = f.cur / f.free; if (r < 0.85) v += (0.85 - r) * 1.6; } }
    return { v: Math.max(0, Math.min(1.3, v)) };
  }
  const LEVEL = v => v >= 0.95 ? ['full', 'Likely full', 'Have a backup spot ready'] : v >= 0.75 ? ['high', 'Nearly full', 'Spots open up as people leave'] : v >= 0.45 ? ['mid', 'Filling up', 'You should find a spot'] : ['low', 'Plenty of room', 'Easy parking right now'];
  function lotNow(lot) {
    const t = local(), now = busy(lot, t.h, true);
    if (now.closed) return { lot, closed: true, why: now.why, v: 0 };
    const day = Array.from({ length: 24 }, (_, h) => busy(lot, h, false).v);
    const fills = day.findIndex(v => v >= 0.95), easy = day.findIndex((v, h) => h > Math.max(12, t.h) && v < 0.6 && h <= 18);
    return { lot, v: now.v, level: LEVEL(now.v), day, fills, easy, t };
  }
  const lotsNow = () => LOTS.map(lotNow);

  /* ---------- data ---------- */
  async function jget(u, ms = 12000) { const c = new AbortController(), k = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(k); } }
  // the feed is ours, but treat it like outside data: numbers must be numbers, lists must be lists
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : null; };
  const list = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
  const OK_ST = ['open', 'caution', 'closed', 'info'];
  function tidy(j) {
    const pt = x => ({ ...x, lng: num(x.lng), lat: num(x.lat), status: OK_ST.includes(x.status) ? x.status : 'info' });
    const sn = j.snow && typeof j.snow === 'object' ? j.snow : null;
    return {
      ...j, roads: list(j.roads).map(r => ({ ...pt(r), why: list([]).concat((Array.isArray(r.why) ? r.why : []).filter(w => typeof w === 'string')) })),
      trails: list(j.trails).map(pt), bears: list(j.bears).map(pt), bearnews: list(j.bearnews).map(pt), other: list(j.other).map(pt),
      snow: sn && { ...sn, tonight: !!sn.tonight, headline: typeof sn.headline === 'string' ? sn.headline : null,
        peaks: list(sn.peaks).map(p => ({ ...p, lng: num(p.lng), lat: num(p.lat), ft: num(p.ft) || 0, depth_in: num(p.depth_in) || 0, temp: num(p.temp), wind: num(p.wind), snow24_in: num(p.snow24_in) || 0, tonight_in: num(p.tonight_in) || 0, tonight: !!p.tonight, nws: p.nws && typeof p.nws === 'object' ? p.nws : null })).filter(p => p.lng != null && p.lat != null) },
    };
  }
  async function load() {
    const slot = Math.floor(Date.now() / 300e3);
    const [p, f] = await Promise.allSettled([jget(FEEDS + 'park.json?t=' + slot), jget(FEEDS + 'flow.json?t=' + slot)]);
    if (p.status === 'fulfilled' && p.value && typeof p.value === 'object') S.park = tidy(p.value);
    if (f.status === 'fulfilled' && Date.now() - new Date(f.value.updated) < 3 * 3600e3) S.flow = f.value;
    S.loaded = Date.now();
    redraw();
    try { window.dispatchEvent(new CustomEvent('smokies:park')); } catch (e) { }
    if (document.body.dataset.view === 'today' && window.UX) { const el = document.getElementById('sv-today'); if (el && !el.querySelector('.pktoday')) UX.render('today', el); } // fill Today in once the data arrives
  }

  /* ---------- map ---------- */
  const firstLabel = m => (m.getStyle().layers.find(l => l.id.startsWith('lbl-')) || {}).id;
  function roadFilter(keys) {
    const names = keys.flatMap(k => ROAD_NAMES[k] || []);
    return ['all', ['in', ['get', 'n'], ['literal', names.length ? names : ['-none-']]], ['within', PARK_AREA]];
  }
  function drawRoads(m) {
    const by = { open: [], caution: [], closed: [] };
    Object.keys(ROAD_NAMES).forEach(k => by[roadStatus(k).status === 'info' ? 'open' : roadStatus(k).status].push(k));
    const before = firstLabel(m);
    const add = (id, keys, paint, extra = {}) => {
      if (!m.getLayer(id)) m.addLayer({ id, type: 'line', source: 'vec', 'source-layer': 'roads', minzoom: 8, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { ...paint, 'line-opacity-transition': { duration: 600 } }, ...extra }, before);
      m.setFilter(id, roadFilter(keys));
    };
    const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 8, a, 15, b];
    add('pk-road-glow', [...by.closed, ...by.caution], { 'line-color': '#ff6a4f', 'line-width': w(5, 16), 'line-blur': 6, 'line-opacity': 0.35 });
    add('pk-road-open', by.open, { 'line-color': '#7fe08a', 'line-width': w(1.6, 5), 'line-opacity': 0.85 });
    add('pk-road-caution', by.caution, { 'line-color': '#ffb547', 'line-width': w(2.2, 6.5), 'line-opacity': 0.95 });
    add('pk-road-closed', by.closed, { 'line-color': '#ff5a4f', 'line-width': w(2.4, 7), 'line-dasharray': [1.4, 1.1], 'line-opacity': 0.95 });
  }
  function clearRoads(m) { ['pk-road-glow', 'pk-road-open', 'pk-road-caution', 'pk-road-closed'].forEach(id => m.getLayer(id) && m.removeLayer(id)); }
  function pin(m, k, lng, lat, cls, html, label, onclick, delay) {
    const el = document.createElement('button'); el.className = 'pkm ' + cls; el.setAttribute('aria-label', label);
    el.innerHTML = `<div class="pkm-in" style="animation-delay:${delay || 0}ms">${html}</div>`;
    el.onclick = e => { e.stopPropagation(); onclick(); };
    S.markers[k].push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(m));
  }
  function clearPins(k) { S.markers[k].forEach(x => x.remove()); S.markers[k] = []; }
  function redraw() {
    const m = mapOf(); if (!m || typeof maplibregl === 'undefined' || !m.getSource || !m.getSource('vec')) return;
    KEYS.forEach(clearPins);
    if (S.on.parkroads) {
      drawRoads(m); let n = 0;
      Object.keys(ROAD_NAMES).concat(['littlegreenbrier', 'straightfork', 'greenbrier', 'tremont', 'lakeview', 'bigcreek']).forEach(k => {
        const r = roadStatus(k), base = roadOf(k); if (!base) return;
        if (r.status === 'open' && !BIG3.includes(k)) return;
        const [word] = STATUS[r.status] || STATUS.open;
        pin(m, 'parkroads', base.lng, base.lat, 'pkm-road st-' + r.status + (BIG3.includes(k) || (r.status === 'closed' && !r.seasonal) ? '' : ' minor'), `<span class="pill"><i></i>${esc(SHORT[k] || base.name)}<b>${r.night ? 'Closed tonight' : r.seasonal && r.status === 'closed' ? 'Closed for winter' : word}</b></span>`, `${base.name}: ${word}`, () => roadCard(k), (n++ % 20) * 30);
      });
      (S.park && S.park.trails || []).filter(t => t.lng != null && t.status !== 'open' && t.status !== 'info').forEach((t, i) =>
        pin(m, 'parkroads', t.lng, t.lat, 'pkm-dot st-' + t.status, `<span class="dot">🥾<i>✕</i></span>`, `${t.name} ${t.status}`, () => trailCard(t), i * 40));
    } else clearRoads(m);
    if (S.on.bears) bearPins(m);
    if (S.on.snow) snowPins(m);
    if (S.on.parking) lotsNow().forEach((x, i) => pin(m, 'parking', x.lot[2], x.lot[3], 'pkm-lot ' + (x.closed ? 'lv-closed' : 'lv-' + x.level[0]), `<span class="lot"><b>P</b><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="v" cx="18" cy="18" r="15" style="stroke-dasharray:${Math.round(Math.min(1, x.v) * 94)} 94"/></svg></span><span class="cap">${esc(x.closed ? 'Closed' : x.level[1])}</span>`, `${x.lot[1]} parking: ${x.closed ? 'closed' : x.level[1]}`, () => lotCard(x.lot[0]), i * 35));
  }
  function bearItems() {
    const P = S.park || {}, out = [];
    (P.bears || []).forEach(b => out.push({ ...b, src: 'nps' }));
    (P.bearnews || []).forEach(b => out.push({ ...b, src: 'news' }));
    try {
      if (window.Locals && Locals.itemsOf) Locals.itemsOf('W').filter(x => x.cat === 'bear' && x.t && Date.now() - new Date(x.t) < 14 * 864e5).slice(0, 30)
        .forEach(x => out.push({ id: x.id, kind: 'sighting', title: 'Bear seen', text: x.text, place: x.name, lng: x.lng, lat: x.lat, date: x.t, who: x.who, img: x.img, src: 'people' }));
    } catch (e) { }
    return out;
  }
  function bearPins(m) {
    bearItems().filter(b => b.lng != null).forEach((b, i) => pin(m, 'bears', b.lng, b.lat, 'pkm-bear k-' + b.kind, `<span class="dot">🐻${b.kind === 'closure' ? '<i>✕</i>' : b.kind === 'warning' ? '<i>!</i>' : ''}</span>`, `${b.title}`, () => bearCard(b), i * 40));
  }
  function snowPins(m) {
    const sn = S.park && S.park.snow; if (!sn) return;
    sn.peaks.forEach((p, i) => {
      const d = p.depth_in, tn = p.tonight;
      const big = d >= 0.5 ? `${d >= 10 ? Math.round(d) : d.toFixed(d < 1 ? 1 : 0)}″` : 'No snow';
      pin(m, 'snow', p.lng, p.lat, 'pkm-snow' + (tn ? ' tonight' : '') + (d >= 0.5 ? ' has' : ''), `<span class="snow"><em>❄</em><b>${big}</b>${p.temp != null ? `<small>${p.temp}°</small>` : ''}</span>${tn ? `<span class="cap">Snow tonight${p.tonight_in >= 0.5 ? ` ~${Math.max(1, Math.round(p.tonight_in))}″` : ''}</span>` : ''}`, `${p.name}: ${big} of snow`, () => snowCard(p), i * 60);
    });
  }

  /* ---------- cards ---------- */
  function card(html) {
    let c = document.getElementById('pkcard'); if (!c) { c = document.createElement('div'); c.id = 'pkcard'; c.className = 'panel'; c.setAttribute('role', 'dialog'); document.body.appendChild(c); }
    const lc = document.getElementById('lcard2'); if (lc) lc.hidden = true;
    c.innerHTML = `<button class="x" aria-label="Close">✕</button>${html}`;
    c.hidden = false; c.classList.remove('in', 'out'); void c.offsetWidth; c.classList.add('in');
    c.querySelector('.x').onclick = closeCard;
    c.querySelectorAll('[data-fly]').forEach(b => b.onclick = () => { const [lng, lat, z] = b.dataset.fly.split(',').map(Number); const m = mapOf(); if (!isFinite(lng) || !isFinite(lat)) return; if (window.Social && document.body.dataset.view !== 'map') Social.setView('map'); m && m.flyTo({ center: [lng, lat], zoom: z || 13.2, pitch: 58, duration: 2600, essential: true }); });
    return c;
  }
  function closeCard() { const c = document.getElementById('pkcard'); if (!c || c.hidden) return; c.classList.remove('in'); c.classList.add('out'); setTimeout(() => { c.hidden = true; c.classList.remove('out'); }, 240); }
  const ago = iso => { if (!iso) return ''; const s = (Date.now() - new Date(iso)) / 1000; return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} hr ago` : new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }); };
  const src = (t, link) => `<div class="m">${esc(t)}${S.park && S.park.closures_at ? ` · checked ${ago(S.park.closures_at)}` : ''}${safeUrl(link) ? ` · <a href="${esc(link)}" target="_blank" rel="noopener">Park Service page ›</a>` : ''}</div>`;
  function roadCard(k) {
    const r = roadStatus(k), base = roadOf(k) || {}, [word] = STATUS[r.status] || STATUS.open;
    card(`<div class="k">🚧 Park road</div><h3>${esc(base.name || k)}</h3><div class="pkst st-${r.status}"><i></i>${r.night ? 'Closed tonight' : r.seasonal && r.status === 'closed' ? 'Closed for the winter' : word}</div>
      ${(r.why || []).length ? `<ul class="pkwhy">${r.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : `<p>No closures posted by the Park Service right now.</p>`}
      ${r.status === 'closed' && k === 'newfound' ? '<div class="tip">To cross the mountains while Newfound Gap Road is closed, the usual way around is I-40 through the Pigeon River Gorge.</div>' : ''}
      ${src('From the National Park Service' + (r.live ? ' and live TomTom traffic' : ''), base.link)}
      ${base.lng != null ? `<div class="acts"><button class="btn" data-fly="${base.lng},${base.lat},12">Fly there</button></div>` : ''}`);
  }
  function trailCard(t) {
    card(`<div class="k">🥾 Trail ${t.status === 'closed' ? 'closure' : 'notice'}</div><h3>${esc(t.name)}</h3><div class="pkst st-${t.status}"><i></i>${t.status === 'closed' ? 'Closed' : 'Heads up'}</div>
      <p><b>${esc(t.title)}</b></p><p>${esc(t.text)}</p>${t.bear ? '<div class="tip">Closed because of bears. Please don\'t go around the closure: it protects you and the bear.</div>' : ''}
      ${src('From the National Park Service', t.link)}<div class="acts"><button class="btn" data-fly="${t.lng},${t.lat},14">Fly there</button></div>`);
  }
  function bearSeason() {
    const m = local().m;
    return m === 12 || m <= 2 ? ['low', 'Most bears are denning now', 'Bears in the Smokies don\'t all sleep all winter. On warm days some wander, so keep food stored even now.']
      : m <= 4 ? ['mid', 'Bears are waking up hungry', 'Spring bears are thin and food is scarce. They will come to picnic areas and campsites.']
        : m <= 8 ? ['mid', 'Bears are active', 'Berries ripen through summer. Expect bears near trails and campgrounds, mostly early and late in the day.']
          : ['high', 'Peak bear season', 'In fall bears eat all day to fatten up for winter, and acorns pull them right next to roads and trails.'];
  }
  function bearCard(b) {
    const kind = { closure: '🐻 Bear closure', warning: '🐻 Bear warning', news: '🐻 From the park', sighting: '🐻 Bear seen by a neighbor' }[b.kind] || '🐻 Bears';
    card(`<div class="k">${kind}</div><h3>${esc(b.place || b.title)}</h3>${b.place ? `<p><b>${esc(b.title)}</b></p>` : ''}${safeUrl(b.img) ? `<img src="${esc(b.img)}" alt="">` : ''}<p>${esc(b.text || '')}</p>
      <div class="tip">Stay at least 50 yards (150 feet) from bears: it's the law in the park. Never feed them, store all food, and if one comes toward you, stand tall, make noise and back away slowly. Don't run.</div>
      ${b.src === 'people' ? `<div class="m">${esc(b.who || 'A neighbor')} · ${ago(b.date)}</div>` : src(b.src === 'news' ? `Park news release · ${ago(b.date)}` : 'From the National Park Service', b.link)}
      ${b.lng != null ? `<div class="acts"><button class="btn" data-fly="${b.lng},${b.lat},14">Fly there</button></div>` : ''}`);
  }
  function snowCard(p) {
    const n = p.nws || {}, d = p.depth_in;
    card(`<div class="k">❄️ Snow on the peaks</div><h3>${esc(p.name)} <small>${p.ft.toLocaleString()} ft</small></h3>
      <div class="pksnow"><div><b>${d >= 0.5 ? `${d >= 10 ? Math.round(d) : d.toFixed(d < 1 ? 1 : 0)}″` : 'None'}</b><small>on the ground</small></div><div><b>${p.temp != null ? p.temp + '°' : '–'}</b><small>now${p.wind != null ? `, wind ${p.wind} mph` : ''}</small></div><div><b>${p.snow24_in >= 0.1 ? p.snow24_in.toFixed(1) + '″' : 'None'}</b><small>next 24 hours</small></div></div>
      ${p.tonight ? `<div class="tip">❄️ Snow likely tonight${p.tonight_in >= 0.5 ? `: about ${Math.max(1, Math.round(p.tonight_in))}″ up here` : ''}. Newfound Gap Road often closes when it snows: check before you drive.</div>` : ''}
      ${n.text ? `<p><b>${esc(n.name || 'Tonight')}:</b> ${esc(n.text)}</p>` : ''}
      <div class="m">Snow depth and amounts from NOAA's weather models (GFS and HRRR), forecast wording from the National Weather Service${S.park.snow.at ? ` · updated ${ago(S.park.snow.at)}` : ''}. Estimates for the summit, not a measured stake.</div>
      <div class="acts"><button class="btn" data-fly="${p.lng},${p.lat},13">Fly there</button></div>`);
  }
  function lotCard(id) {
    const x = lotNow(LOTS.find(l => l[0] === id)), lot = x.lot;
    if (x.closed) return card(`<div class="k">🅿️ Trailhead parking</div><h3>${esc(lot[1])}</h3><div class="pkst st-closed"><i></i>Can't get there now</div><p>${esc(x.why)}</p><div class="acts"><button class="btn" data-fly="${lot[2]},${lot[3]},14">Fly there</button></div>`);
    const hrs = Array.from({ length: 14 }, (_, j) => j + 6);
    const bars = hrs.map(h => { const v = Math.min(1, x.day[h]), lv = LEVEL(x.day[h])[0]; return `<div class="${h === x.t.h ? 'now' : ''}"><i class="lv-${lv}" style="height:${Math.max(6, Math.round(v * 100))}%"></i><small>${h % 3 === 0 ? fmtH(h).replace(' ', '') : ''}</small></div>`; }).join('');
    const f = S.flow && lot[5] && (S.flow.items || []).find(i => i.id === lot[5]);
    card(`<div class="k">🅿️ Trailhead parking</div><h3>${esc(lot[1])}</h3><div class="pkst lv-${x.level[0]}"><i></i>${esc(x.level[1])} <span>· ${esc(x.level[2])}</span></div>
      <div class="pkbars" data-full="Full" aria-label="How full it usually gets today, hour by hour">${bars}</div>
      <ul class="pkwhy">${x.fills >= 0 ? `<li>Usually full by about <b>${fmtH(x.fills)}</b> on a day like today.</li>` : '<li>It doesn\'t usually fill up on a day like today.</li>'}${x.fills >= 0 && x.easy > 0 ? `<li>Easier after about <b>${fmtH(x.easy)}</b>.</li>` : ''}${f ? `<li>${esc(f.name)} right now: ${Math.round(f.cur)} mph (usually ${Math.round(f.free)}).</li>` : ''}<li>About ${lot[6]} spaces. Every car parked over 15 minutes needs a park parking tag.</li></ul>
      <div class="m">An estimate from the usual crowds for this month, day and hour, today's weather and live road speeds. Not a count of cars.</div>
      <div class="acts"><button class="btn" data-fly="${lot[2]},${lot[3]},14.5">Fly there</button></div>`);
  }

  /* ---------- Today page ---------- */
  function todayHTML() {
    if (!S.park) { if (!S.loaded) load(); return ''; }
    const rows = [];
    const main = ['newfound', 'cadescove', 'littleriver', 'kuwohi'].map(k => ({ k, r: roadStatus(k), b: roadOf(k) })).filter(x => x.b);
    rows.push(`<div class="pkroads">${main.map(({ k, r }) => `<button data-park="road" data-k="${k}" class="st-${r.status}"><i></i><b>${esc(SHORT[k])}</b><small>${r.night ? 'Closed tonight' : r.seasonal && r.status === 'closed' ? 'Closed for winter' : (STATUS[r.status] || STATUS.open)[0]}</small></button>`).join('')}</div>`);
    const otherClosed = (S.park.roads || []).filter(r => !main.some(x => x.k === r.key) && r.status === 'closed').length;
    const trailsClosed = (S.park.trails || []).filter(t => t.status === 'closed').length;
    if (otherClosed || trailsClosed) rows.push(`<button class="pkrow" data-park="go" data-k="parkroads"><span>🚧</span><div><b>${[otherClosed && `${otherClosed} more park road${otherClosed > 1 ? 's' : ''} closed`, trailsClosed && `${trailsClosed} trail${trailsClosed > 1 ? 's' : ''} closed`].filter(Boolean).join(', ')}</b><small>See them on the map</small></div><i>›</i></button>`);
    const sn = S.park.snow;
    if (sn && sn.peaks) {
      const top = sn.peaks.reduce((a, p) => p.depth_in > a.depth_in ? p : a, sn.peaks[0]);
      const line = sn.tonight ? sn.headline : top.depth_in >= 0.5 ? `${top.depth_in >= 10 ? Math.round(top.depth_in) : top.depth_in.toFixed(top.depth_in < 1 ? 1 : 0)}″ of snow on ${top.name}` : 'No snow on the peaks';
      const sub = sn.peaks.filter(p => p.ft > 4000).map(p => `${p.name.replace('Mount ', 'Mt ')} ${p.temp != null ? p.temp + '°' : ''}`).join(' · ');
      rows.push(`<button class="pkrow${sn.tonight ? ' hot' : ''}" data-park="go" data-k="snow"><span>❄️</span><div><b>${esc(line)}</b><small>${esc(sub)}</small></div><i>›</i></button>`);
    }
    const L = lotsNow().filter(x => !x.closed).sort((a, b) => b.v - a.v).slice(0, 3);
    const t = local();
    if (L.length && t.h >= 6 && t.h <= 20) rows.push(`<button class="pkrow" data-park="go" data-k="parking"><span>🅿️</span><div><b>${L[0].v >= 0.75 ? `${esc(L[0].lot[1])}: ${esc(L[0].level[1].toLowerCase())}` : 'Trailhead parking is easy right now'}</b><small>${L.map(x => `${esc(x.lot[1].replace(/ \(.*\)/, ''))}: ${esc(x.level[1].toLowerCase())}`).join(' · ')}</small></div><i>›</i></button>`);
    else if (L.length) { const tm = lotsNow().filter(x => !x.closed && x.fills >= 0).sort((a, b) => a.fills - b.fills)[0]; rows.push(`<button class="pkrow" data-park="go" data-k="parking"><span>🅿️</span><div><b>${tm ? `Going tomorrow? ${esc(tm.lot[1].replace(/ \(.*\)/, ''))} usually fills by ${fmtH(tm.fills)}` : 'Trailhead parking should be easy tomorrow'}</b><small>Estimated from the usual crowds and the forecast</small></div><i>›</i></button>`); }
    const B = bearItems().filter(b => b.kind === 'closure' || b.kind === 'warning');
    const bs = bearSeason();
    rows.push(`<button class="pkrow" data-park="go" data-k="bears"><span>🐻</span><div><b>${B.length ? esc(B[0].title) : esc(bs[1])}</b><small>${B.length > 1 ? `${B.length} bear notices from the park` : B.length ? 'From the Park Service' : esc(bs[2])}</small></div><i>›</i></button>`);
    return `<div class="pktoday">${rows.join('')}</div>`;
  }
  function urgentHTML() { // only snow coming tonight; road closures already show up top
    const sn = S.park && S.park.snow; if (!sn || !sn.tonight || !sn.headline) return '';
    const t = local(); if (t.h < 10) return ''; // a morning brief shouldn't say "tonight" about last night
    return `<button class="uxalert snowy" data-park="go" data-k="snow"><span>❄️</span><div><b>${esc(sn.headline)}</b><small>Newfound Gap Road and Kuwohi Road often close when it snows. Tap to see the peaks.</small></div></button>`;
  }

  /* ---------- switches ---------- */
  function setOn(k, on) {
    if (!KEYS.includes(k) || S.on[k] === !!on) { if (on && !S.park) load(); return; }
    S.on[k] = !!on;
    if (on && (!S.park || Date.now() - S.loaded > 5 * 60e3)) load(); else redraw();
    if (on) { const m = mapOf(); if (k === 'snow' && m && m.getZoom() > 12) m.easeTo({ zoom: 10.6, duration: 1400 }); }
  }
  function go(k) { // from Today: switch the layer on and show the map
    const m = mapOf();
    if (window.UX) UX.setLayer(k, true); else setOn(k, true);
    if (window.Social) Social.setView('map');
    const view = { parkroads: [-83.55, 35.63, 9.9], snow: [-83.45, 35.62, 10.2], parking: [-83.55, 35.65, 10.4], bears: [-83.53, 35.65, 10.2] }[k];
    if (m && view) setTimeout(() => m.flyTo({ center: [view[0], view[1]], zoom: view[2], pitch: 50, duration: 2400, essential: true }), 300);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-park]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (b.dataset.park === 'road') { roadCard(b.dataset.k); return; }
    if (b.dataset.park === 'go') go(b.dataset.k);
  }, true);

  window.Park = {
    S, load, setOn, on: k => !!S.on[k], todayHTML, urgentHTML, lotsNow, roadStatus, closeCard, go,
  };
  // first load once the map exists; then every 5 minutes while the app is open and something needs it
  const wait = setInterval(() => {
    const m = mapOf(); if (!m || !m.getSource || !m.getSource('vec')) return;
    clearInterval(wait); load();
    // how much to show depends on how far in you are: names and words only once there's room for them
    const zc = () => { const z = m.getZoom(), v = z < 10.8 ? 'lo' : z < 12.3 ? 'mid' : 'hi'; if (document.body.dataset.pkz !== v) document.body.dataset.pkz = v; };
    m.on('zoomend', zc); zc();
    setInterval(() => { if (!document.hidden && (KEYS.some(k => S.on[k]) || document.body.dataset.view === 'today')) load(); }, 5 * 60e3);
    setInterval(() => { if (!document.hidden && S.on.parking) redraw(); }, 10 * 60e3); // the hour moves on
  }, 400);
})();
