/* =====================================================================
   SKY AND SPACE
   "Can I see the mountains today?" (haze and air), tonight's stargazing score,
   the odds of northern lights, live lightning from a weather satellite, live
   planes flying overhead in 3D, and earthquakes as USGS reports them.

   Everything on the map is off until someone turns it on under "Show on map".
   Nothing here loads until it is needed: the Today card asks for a little
   weather, and each map layer fetches its own data only while it is on.

   Sources (all free and public):
     Open-Meteo forecast and air quality    haze, visibility, clouds by the hour
     National Park Service Look Rock station ozone, fine particles, air cams
     NOAA Space Weather Prediction Center   Kp index, aurora model, storm watches
     NOAA GOES-19 Lightning Mapper          flashes seen from space (live/sky.json)
     adsb.lol (ODbL)                        airplane positions (Supabase "planes")
     USGS                                    earthquakes
   ===================================================================== */
(() => {
  'use strict';
  const TZ = 'America/New_York';
  const FEEDS = 'https://raw.githubusercontent.com/Isaacalmighty/smokies-live/feeds/live/';
  const PLANES = 'https://uamuqhkpbszogmdusfqr.supabase.co/functions/v1/planes';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PHONE = matchMedia('(max-width:760px)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
  const EXAG = (window.__smokies && window.__smokies.EXAG) || 1.3;
  const store = { get(k, d) { try { const v = localStorage.getItem('sl-sky-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('sl-sky-' + k, JSON.stringify(v)); } catch (e) { } } };
  const S = { on: { lightning: false, planes: false, quakes: false, stars: false, views: false }, wx: null, wxAt: 0, aq: null, sky: null, skyAt: 0, quakes: null, qAt: 0, planes: [], pAt: 0, busy: {} };
  const map = () => window.__smokies && window.__smokies.map;
  const view = () => document.body.dataset.view;
  const mapOnScreen = () => !document.hidden && (!view() || view() === 'map');
  const toast = m => window.__smokies && window.__smokies.showToast ? window.__smokies.showToast(m) : console.log(m);
  const home = () => (window.Live && Live.home ? Live.home() : null) || { n: 'Gatlinburg', lat: 35.714, lng: -83.51 };
  const kmTo = (a, b) => { const R = Math.PI / 180, x = (b.lng - a.lng) * R * Math.cos((a.lat + b.lat) / 2 * R), y = (b.lat - a.lat) * R; return Math.hypot(x, y) * 6371; };
  const mi = km => Math.round(km * 0.621);
  const miles = km => { const n = mi(km); return n < 1 ? 'less than a mile' : n === 1 ? '1 mile' : n + ' miles'; };
  const hm = d => d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  const hr = d => d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric' });
  const ago = t => { const m = Math.max(0, (Date.now() - t) / 60e3); return m < 1.5 ? 'just now' : m < 60 ? Math.round(m) + ' min ago' : m < 36 * 60 ? Math.round(m / 60) + ' hr ago' : Math.round(m / 1440) + ' days ago'; };
  const getJSON = (u, ms = 15000) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return fetch(u, { signal: c.signal }).then(r => { clearTimeout(t); if (!r.ok) throw new Error(r.status); return r.json(); }); };

  /* ---------- sun and moon (same math as the map's real sky) ---------- */
  const RAD = Math.PI / 180, J1970 = 2440588, J2000 = 2451545, OBL = RAD * 23.4397;
  const toDays = d => d.valueOf() / 864e5 - 0.5 + J1970 - J2000;
  const raOf = (l, b) => Math.atan2(Math.sin(l) * Math.cos(OBL) - Math.tan(b) * Math.sin(OBL), Math.cos(l));
  const decOf = (l, b) => Math.asin(Math.sin(b) * Math.cos(OBL) + Math.cos(b) * Math.sin(OBL) * Math.sin(l));
  const sidereal = (d, lw) => RAD * (280.16 + 360.9856235 * d) - lw;
  const sunC = d => { const M = RAD * (357.5291 + 0.98560028 * d); const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)); const L = M + C + RAD * 102.9372 + Math.PI; return { dec: decOf(L, 0), ra: raOf(L, 0) }; };
  const moonC = d => { const L = RAD * (218.316 + 13.176396 * d), M = RAD * (134.963 + 13.064993 * d), F = RAD * (93.272 + 13.22935 * d); const l = L + RAD * 6.289 * Math.sin(M), b = RAD * 5.128 * Math.sin(F); return { ra: raOf(l, b), dec: decOf(l, b), dist: 385001 - 20905 * Math.cos(M) }; };
  const alt = (c, d, lat, lng) => { const H = sidereal(d, RAD * -lng) - c.ra, phi = RAD * lat; return Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H)) / RAD; };
  const sunAlt = (t, lat = 35.65, lng = -83.5) => { const d = toDays(t); return alt(sunC(d), d, lat, lng); };
  const moonAlt = (t, lat = 35.65, lng = -83.5) => { const d = toDays(t); return alt(moonC(d), d, lat, lng); };
  function moonIllum(t) {
    const d = toDays(t), s = sunC(d), m = moonC(d), sd = 149598000;
    const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
    const inc = Math.atan2(sd * Math.sin(phi), m.dist - sd * Math.cos(phi));
    const ang = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
    return { frac: (1 + Math.cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (ang < 0 ? -1 : 1) / Math.PI };
  }
  const moonName = p => ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][Math.round(p * 8) % 8];
  // tonight: from the end of twilight to the first light of dawn (or now, if it's already dark)
  function night(now = new Date()) {
    const step = 10 * 60e3; let a = null, b = null;
    for (let t = now.valueOf(); t < now.valueOf() + 30 * 3600e3; t += step) {
      const s = sunAlt(new Date(t));
      if (a == null && s < -15) a = t;
      if (a != null && s > -15) { b = t; break; }
    }
    return a == null ? null : { a: new Date(a), b: new Date(b || a + 10 * 3600e3) };
  }
  function moonSVG(phase, size = 34) { // a little moon drawn at its real phase
    const r = size / 2 - 1, k = Math.cos(phase * 2 * Math.PI), wax = phase < 0.5;
    const lit = `M${size / 2} ${size / 2 - r} A${r} ${r} 0 0 ${wax ? 1 : 0} ${size / 2} ${size / 2 + r} A${Math.abs(k) * r} ${r} 0 0 ${(wax ? k > 0 : k < 0) ? 0 : 1} ${size / 2} ${size / 2 - r}z`;
    return `<svg class="skymoon" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="#2a3340"/><path d="${lit}" fill="#f3ecd8"/></svg>`;
  }

  /* ---------- places ---------- */
  const P = {
    gat: { n: 'Gatlinburg', lat: 35.714, lng: -83.51, el: 390 },
    lec: { n: 'Mount Le Conte', lat: 35.654, lng: -83.437, el: 2010 },
  };
  // the best dark-sky spots people can actually reach at night
  const SPOTS = [
    { id: 'kuwohi', n: 'Kuwohi (Clingmans Dome)', lat: 35.563, lng: -83.498, el: 1900, bortle: 2, note: 'The darkest sky in the park, above the haze.', winter: 'The road is closed for winter (Dec to March).' },
    { id: 'nfg', n: 'Newfound Gap', lat: 35.611, lng: -83.425, el: 1538, bortle: 3, note: 'Big open sky on the state line. US-441 can close for ice.' },
    { id: 'cove', n: 'Cades Cove', lat: 35.594, lng: -83.841, el: 530, bortle: 3, note: 'Wide meadows ringed by ridges. The Loop Road closes to cars at sunset, so look up from the campground area.' },
    { id: 'lookrock', n: 'Foothills Parkway, Look Rock', lat: 35.633, lng: -83.941, el: 790, bortle: 4, note: 'Overlooks are open all night, with a wide view north for northern lights.' },
    { id: 'douglas', n: 'Douglas Lake', lat: 36.01, lng: -83.39, el: 305, bortle: 4, note: 'Open water and a low, wide horizon. Closest dark sky for Sevierville, Dandridge and Kodak.' },
  ];
  const winterNow = () => { const m = +new Date().toLocaleString('en-US', { timeZone: TZ, month: 'numeric' }); return m === 12 || m <= 3; };
  // the park's air quality cams (still photos the Park Service updates every 15 minutes)
  const CAMS = [
    { id: 'lookrock', n: 'Look Rock', d: 'Looking east over the park', lat: 35.633, lng: -83.941, url: 'https://www.nps.gov/featurecontent/ard/webcams/images/grsmlarge.jpg' },
    { id: 'purchase', n: 'Purchase Knob', d: 'Looking west from the North Carolina side', lat: 35.586, lng: -83.073, url: 'https://www.nps.gov/featurecontent/ard/webcams/images/grpklarge.jpg' },
  ];
  // the yearly meteor showers worth staying up for: [name, peak month, peak day, meteors per hour in a dark sky, tip]
  const SHOWERS = [
    ['Quadrantids', 1, 3, 80, 'A short, sharp peak before dawn. Look northeast.'],
    ['Lyrids', 4, 22, 18, 'Best after midnight. Now and then a bright fireball.'],
    ['Eta Aquariids', 5, 6, 15, 'Low in the southeast before dawn. Fast meteors.'],
    ['Delta Aquariids', 7, 30, 15, 'Faint and steady; best from the darkest spots.'],
    ['Perseids', 8, 12, 90, 'The big summer show. Warm night, lie back after midnight.'],
    ['Orionids', 10, 21, 20, 'Fast meteors from Halley\'s Comet. After midnight.'],
    ['Leonids', 11, 17, 15, 'Fast and bright, after midnight.'],
    ['Geminids', 12, 14, 120, 'The best shower of the year. Bright and slow, all night long.'],
    ['Ursids', 12, 22, 10, 'A quiet shower near the winter solstice. Look north.'],
  ];
  function nextShower(now = new Date()) {
    const y = +now.toLocaleString('en-US', { timeZone: TZ, year: 'numeric' });
    let best = null;
    for (const yr of [y - 1, y, y + 1]) for (const s of SHOWERS) {
      const peak = new Date(Date.UTC(yr, s[1] - 1, s[2], 8)); // early morning Eastern
      const days = (peak - now) / 864e5;
      if (days > -2.5 && (!best || days < best.days)) best = { n: s[0], peak, days, zhr: s[3], tip: s[4] };
    }
    return best;
  }

  /* ---------- weather for views and stars: one small request, kept 20 minutes ---------- */
  function loadWx() {
    if (S.wx && Date.now() - S.wxAt < 20 * 60e3) return Promise.resolve(S.wx);
    if (S.busy.wx) return S.busy.wx;
    const pts = [P.gat, P.lec, ...SPOTS];
    const q = k => pts.map(p => p[k]).join(',');
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${q('lat')}&longitude=${q('lng')}&elevation=${q('el')}&hourly=cloud_cover,cloud_cover_low,visibility,relative_humidity_2m,precipitation_probability&forecast_days=2&past_hours=1&timezone=GMT`;
    const a = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${P.gat.lat}&longitude=${P.gat.lng}&hourly=us_aqi,pm2_5,aerosol_optical_depth&forecast_days=2&past_hours=1&timezone=GMT`;
    S.busy.wx = Promise.all([getJSON(u), getJSON(a).catch(() => null), loadSky().catch(() => null)]).then(([w, aq]) => {
      const arr = Array.isArray(w) ? w : [w];
      const pack = j => { const h = j.hourly; return { t: h.time.map(x => Date.parse(x + 'Z')), cc: h.cloud_cover, low: h.cloud_cover_low, vis: h.visibility, rh: h.relative_humidity_2m, pp: h.precipitation_probability }; };
      S.wx = { gat: pack(arr[0]), lec: pack(arr[1]) }; SPOTS.forEach((s, i) => { if (arr[i + 2]) S.wx[s.id] = pack(arr[i + 2]); });
      if (aq && aq.hourly) S.aq = { t: aq.hourly.time.map(x => Date.parse(x + 'Z')), aqi: aq.hourly.us_aqi, pm: aq.hourly.pm2_5, aod: aq.hourly.aerosol_optical_depth };
      S.wxAt = Date.now(); return S.wx;
    }).finally(() => { S.busy.wx = null; });
    return S.busy.wx;
  }
  function loadSky(force) {
    if (!force && S.sky && Date.now() - S.skyAt < 90e3) return Promise.resolve(S.sky);
    if (S.busy.sky) return S.busy.sky;
    S.busy.sky = getJSON(FEEDS + 'sky.json?t=' + Math.floor(Date.now() / 60e3)).then(j => { S.sky = j; S.skyAt = Date.now(); return j; }).finally(() => { S.busy.sky = null; });
    return S.busy.sky;
  }
  const idx = (t, at) => { let i = 0; while (i < t.length - 1 && t[i + 1] <= at) i++; return i; };

  /* ---------- "Can I see the mountains?" ---------- */
  // How far you can see: from the haze in the air (aerosol optical depth, spread through the lowest
  // ~1.6 km), capped by fog or rain from the forecast. Peaks are "in the clouds" when the air at
  // Le Conte's summit is saturated.
  function viewAt(at) {
    const g = S.wx && S.wx.gat, l = S.wx && S.wx.lec; if (!g) return null;
    const i = idx(g.t, at), j = l ? idx(l.t, at) : 0;
    let aod = null, aqi = null, pm = null;
    if (S.aq) { const k = idx(S.aq.t, at); aod = S.aq.aod[k]; aqi = S.aq.aqi[k]; pm = S.aq.pm[k]; }
    const haze = 3.912 / ((aod == null ? 0.08 : Math.max(0.01, aod)) / 1.6 + 0.012); // km
    const fogKm = g.vis[i] == null ? 99 : g.vis[i] / 1000;
    let km = fogKm < 15 ? Math.min(haze, fogKm) : haze;
    const rh = g.rh[i] || 0; if (rh > 85) km *= 1 - (rh - 85) / 30; // damp air holds more haze
    const capped = l ? (l.rh[j] >= 97 && (l.cc[j] || 0) >= 60) || (g.low[i] >= 90 && l.rh[j] >= 92) : false;
    const rain = (g.pp[i] || 0) >= 70;
    const miles = Math.max(0.2, km * 0.621);
    let v; // 0 to 4
    if (capped) v = miles > 15 ? 1 : 0; else if (miles >= 50) v = 4; else if (miles >= 28) v = 3; else if (miles >= 12) v = 2; else v = 1;
    if (fogKm < 2) v = 0;
    return { miles, v, capped, rain, aqi, pm, fog: fogKm < 2, at };
  }
  const VIEW_WORDS = [
    ['Socked in', 'Fog or low cloud hides the mountains.'],
    ['Peaks in the clouds', 'The valleys are clear, but the high peaks are hidden.'],
    ['Hazy', 'The near ridges show; the far ones fade into blue.'],
    ['Mostly clear', 'Ridge after ridge, softening in the distance.'],
    ['Crystal clear', 'A rare clear day. You can see ridge after ridge.'],
  ];
  function viewBest() { // the best hour of daylight left today
    if (!S.wx) return null; const now = Date.now(); let best = null;
    for (let t = now + 3600e3; t < now + 14 * 3600e3; t += 3600e3) {
      if (sunAlt(new Date(t)) < 3) continue;
      const v = viewAt(t); if (v && (!best || v.v > best.v || (v.v === best.v && v.miles > best.miles + 5))) best = v;
    }
    return best;
  }
  // ridges that fade with the haze, and a cloud band over the peaks when they're hidden
  function ridges(v, small) {
    const n = v ? v.v : 3, fade = [1, 0.85, n >= 3 ? 0.65 : n === 2 ? 0.35 : 0.12, n >= 4 ? 0.55 : n === 3 ? 0.3 : 0.05];
    const sky = n >= 3 ? ['#9cc4e4', '#d9e8f2'] : n === 2 ? ['#b8c7d2', '#dfe4e6'] : ['#a9b1b8', '#cfd3d5'];
    const id = 'sr' + Math.random().toString(36).slice(2, 7);
    return `<svg class="skyridge${small ? ' sm' : ''}" viewBox="0 0 320 110" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
      <rect width="320" height="110" fill="url(#${id})"/>
      <path class="r4" opacity="${fade[3]}" fill="#8fa9bd" d="M0 58 L30 48 L62 52 L96 36 L128 44 L160 30 L196 42 L230 34 L262 46 L296 38 L320 44 V110 H0Z"/>
      <path class="r3" opacity="${fade[2]}" fill="#6f8ea6" d="M0 66 L40 54 L74 60 L112 46 L150 56 L186 44 L222 56 L258 48 L292 58 L320 52 V110 H0Z"/>
      <path class="r2" opacity="${fade[1]}" fill="#4d6c80" d="M0 78 L34 66 L70 74 L104 62 L142 72 L178 60 L214 72 L250 64 L286 74 L320 68 V110 H0Z"/>
      <path class="r1" opacity="${fade[0]}" fill="#2f4a3c" d="M0 92 L44 80 L86 88 L126 78 L168 90 L206 80 L248 90 L288 82 L320 88 V110 H0Z"/>
      ${v && (v.capped || v.fog) ? `<g class="skycap"><ellipse cx="90" cy="${v.fog ? 76 : 50}" rx="120" ry="${v.fog ? 34 : 16}" fill="#eef1f2" opacity=".85"/><ellipse cx="230" cy="${v.fog ? 72 : 46}" rx="130" ry="${v.fog ? 36 : 14}" fill="#e6eaec" opacity=".8"/></g>` : ''}
    </svg>`;
  }

  /* ---------- tonight's stars ---------- */
  function starsAt(spot, t, ill) {
    const w = S.wx && S.wx[spot.id]; if (!w) return null;
    const i = idx(w.t, t), cc = w.cc[i] ?? 50;
    const m = moonAlt(new Date(t), spot.lat, spot.lng);
    const moon = m > 0 ? 0.6 * ill.frac * Math.min(1, (m + 4) / 30) : 0;
    const dark = { 2: 1, 3: 0.94, 4: 0.8, 5: 0.65 }[spot.bortle] || 0.8;
    return 10 * Math.pow(1 - cc / 100, 1.5) * (1 - moon) * dark;
  }
  function tonight() {
    const nt = night(); if (!nt || !S.wx) return null;
    const ill = moonIllum(new Date((nt.a.valueOf() + nt.b.valueOf()) / 2));
    const out = SPOTS.map(sp => {
      const closed = sp.winter && winterNow();
      let best = null;
      for (let t = nt.a.valueOf(); t + 3600e3 <= nt.b.valueOf(); t += 3600e3) {
        const a = starsAt(sp, t, ill), b = starsAt(sp, t + 3600e3, ill); if (a == null || b == null) continue;
        const s = (a + b) / 2; if (!best || s > best.s + 0.3) best = { s, t };
      }
      return { sp, closed, s: best ? Math.round(best.s * 10) / 10 : null, t: best && best.t };
    });
    const open = out.filter(x => !x.closed && x.s != null).sort((a, b) => b.s - a.s);
    return { nt, ill, spots: out, best: open[0] || null };
  }
  const STAR_WORDS = s => s >= 8 ? 'Superb' : s >= 6 ? 'Good' : s >= 4 ? 'Fair' : s >= 2 ? 'Poor' : 'Clouded out';

  /* ---------- northern lights ---------- */
  const AURORA = [
    ['Not tonight', 'The sun is quiet. Northern lights only reach the Smokies in big solar storms.'],
    ['Unlikely', 'A solar storm is stirring, but the lights probably won\'t reach this far south.'],
    ['Possible', 'A strong storm. Your phone camera may catch a red or pink glow low in the north.'],
    ['Good chance', 'A severe storm. Get somewhere dark with a clear view north and look up.'],
  ];
  function auroraNote(a) {
    if (!a || !a.kp_3day) return '';
    const peak = a.kp_3day.reduce((b, r) => r[1] > (b ? b[1] : 0) ? r : b, null);
    if (!peak || peak[1] < 5) return '';
    const d = new Date(peak[0]);
    return `Kp ${Math.round(peak[1])} expected ${d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' })} around ${hr(d)}`;
  }

  /* ---------- earthquakes (USGS) ---------- */
  function loadQuakes() {
    if (S.quakes && Date.now() - S.qAt < 10 * 60e3) return Promise.resolve(S.quakes);
    if (S.busy.q) return S.busy.q;
    const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    S.busy.q = getJSON(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${since}&minlatitude=34.2&maxlatitude=37.4&minlongitude=-86.2&maxlongitude=-81.0&minmagnitude=1&orderby=time&limit=300`)
      .then(j => { S.quakes = (j.features || []).filter(f => f && f.properties && typeof f.properties.mag === 'number' && f.geometry && Array.isArray(f.geometry.coordinates)).map(f => ({ id: f.id, mag: f.properties.mag, place: String(f.properties.place || 'Unnamed location').slice(0, 120), t: f.properties.time, url: /^https:\/\/earthquake\.usgs\.gov\//.test(f.properties.url || '') ? f.properties.url : 'https://earthquake.usgs.gov/earthquakes/map/', felt: f.properties.felt, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2] })); S.qAt = Date.now(); return S.quakes; })
      .finally(() => { S.busy.q = null; });
    return S.busy.q;
  }
  const qWords = m => m >= 4.5 ? 'Strong enough to rattle dishes widely' : m >= 3.5 ? 'Felt by many people nearby' : m >= 2.5 ? 'Felt by some people close by' : 'Too small to feel; seismographs only';

  /* ---------- lightning (from live/sky.json) ---------- */
  const strikes = () => ((S.sky && S.sky.lightning && S.sky.lightning.strikes) || []);
  function nearStrike(maxAgeMin = 20) {
    const h = home(), cut = Date.now() / 1000 - maxAgeMin * 60; let best = null;
    for (const s of strikes()) { if (s[2] < cut) continue; const d = kmTo(h, { lng: s[0], lat: s[1] }); if (!best || d < best.d) best = { d, t: s[2] * 1000 }; }
    return best;
  }

  /* =====================================================================
     TODAY: one calm card, plus a heads-up for lightning or a felt quake nearby
     ===================================================================== */
  let renderQ = 0;
  function rerender() { clearTimeout(renderQ); renderQ = setTimeout(() => { if (view() === 'today' && window.UX) UX.render('today', $('#sv-today')); const sh = $('#uxsheet'); if (sh && !sh.hidden && sh.dataset.kind === 'sky') openSheet(true); }, 60); }
  function today() {
    const fresh = S.wx && Date.now() - S.wxAt < 20 * 60e3;
    if (!fresh && !S.wxErr) loadWx().then(rerender).catch(() => { S.wxErr = true; setTimeout(() => { S.wxErr = false; }, 5 * 60e3); rerender(); });
    if (!S.quakes || Date.now() - S.qAt > 10 * 60e3) loadQuakes().then(q => { if (q.some(x => Date.now() - x.t < 3 * 864e5 && x.mag >= 2.5)) rerender(); }).catch(() => { });
    if (!S.sky || Date.now() - S.skyAt > 3 * 60e3) loadSky().then(() => { if (nearStrike()) rerender(); }).catch(() => { });
    let heads = '';
    const ns = nearStrike();
    if (ns && ns.d < 40) heads += `<button class="uxalert skyhot" data-sky="lightning"><span>⚡</span><div><b>Lightning ${mi(ns.d) < 2 ? 'right around' : mi(ns.d) + ' miles from'} ${esc(home().n)}</b><small>The last strike was ${ago(ns.t)}. When thunder roars, go indoors. Tap to see strikes on the map.</small></button>`;
    const h = home(), q = (S.quakes || []).filter(x => Date.now() - x.t < 3 * 864e5 && x.mag >= 2.5 && kmTo(h, x) < 160).sort((a, b) => b.t - a.t)[0];
    if (q) heads += `<button class="uxalert skyquake" data-sky="quake" data-id="${esc(q.id)}"><span>🌐</span><div><b>Magnitude ${q.mag.toFixed(1)} earthquake, ${miles(kmTo(h, q))} away</b><small>${esc(q.place)} · ${ago(q.t)}. ${esc(qWords(q.mag))}.</small></div></button>`;
    if (!S.wx && S.wxErr) return heads;
    if (!S.wx) return `${heads}<div class="uxsec"><div class="uxeyebrow">The sky today</div><div class="skycard loading"><div class="uxspin"></div><span>Checking the haze and tonight's sky…</span></div></div>`;
    const now = Date.now(), v = viewAt(now), best = viewBest(), dayNow = sunAlt(new Date()) > 0;
    const tn = tonight(), a = S.sky && S.sky.aurora, al = a ? a.level || 0 : 0;
    const sh = nextShower(), showerSoon = sh && sh.days < 10;
    const viewLine = v ? (dayNow ? `${VIEW_WORDS[v.v][0]}${v.capped || v.fog ? '' : `: about ${Math.round(Math.min(v.miles, 90) / 5) * 5} miles`}` : 'After dark') : '';
    const bestLine = best && dayNow && best.v > (v ? v.v : 0) ? `Clearer around ${hr(new Date(best.at))}` : v && v.aqi != null ? `Air quality ${v.aqi <= 50 ? 'good' : v.aqi <= 100 ? 'moderate' : 'unhealthy for some'} (${v.aqi})` : '';
    return `${heads}<div class="uxsec"><div class="uxeyebrow">The sky today<button class="uxmore" data-sky="open">Sky details ›</button></div>
      <button class="skycard" data-sky="open">
        <div class="skyview">${ridges(dayNow ? v : best || v, true)}<div class="lbl"><small>Can I see the mountains?</small><b>${esc(dayNow ? viewLine : best ? 'Tomorrow: ' + VIEW_WORDS[best.v][0].toLowerCase() : 'Tomorrow')}</b><span>${esc(dayNow ? bestLine : best ? `Clearest around ${hr(new Date(best.at))}` : '')}</span></div></div>
        <div class="skynight">${moonSVG(tn ? tn.ill.phase : moonIllum(new Date()).phase, 30)}<div><small>Tonight's stars</small><b>${tn && tn.best ? `${STAR_WORDS(tn.best.s)} · ${Math.round(tn.best.s)}/10` : 'Clouded out'}</b><span>${tn && tn.best ? `Best at ${esc(tn.best.sp.n.split(' (')[0].split(',')[0])} from ${hm(new Date(tn.best.t))}` : ''}${tn ? ` · ${esc(moonName(tn.ill.phase).toLowerCase())}` : ''}</span></div></div>
        ${al >= 1 ? `<div class="skyaur lv${al}"><span>🌌</span><b>Northern lights: ${esc(AURORA[al][0].toLowerCase())}</b></div>` : ''}
        ${showerSoon ? `<div class="skyshow"><span>☄️</span><b>${esc(sh.n)} meteor shower ${sh.days < 0.6 && sh.days > -1.5 ? 'peaks tonight' : 'peaks ' + sh.peak.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' })}</b></div>` : ''}
      </button></div>`;
  }

  /* =====================================================================
     THE SKY SHEET: everything in one place
     ===================================================================== */
  function openSheet(refresh) {
    if (!window.UX || !UX.sheet) return;
    const keepScroll = refresh && $('#uxsheet') ? $('#uxsheet').scrollTop : 0;
    if (!refresh) { loadWx().then(rerender).catch(() => { }); loadSky(true).then(rerender).catch(() => { }); loadQuakes().then(rerender).catch(() => { }); }
    const v = S.wx ? viewAt(Date.now()) : null, best = viewBest(), tn = tonight(), a = S.sky && S.sky.aurora, al = a ? a.level || 0 : 0, sh = nextShower();
    const air = S.sky && S.sky.park_air, site = air && (air.sites || [])[0];
    const dayNow = sunAlt(new Date()) > 0;
    const sw = (k, ic, n) => `<button class="skysw" data-skysw="${k}" aria-pressed="${!!S.on[k]}"><span>${ic}</span>${esc(n)}<i></i></button>`;
    const kp = a && a.kp_3day ? a.kp_3day.slice(0, 16) : [];
    const kpBars = kp.length ? `<div class="skykp">${kp.map(r => { const d = new Date(r[0]); const night = sunAlt(new Date(d.valueOf() + 90 * 60e3)) < -12; return `<i class="${r[1] >= 7 ? 'g3' : r[1] >= 5 ? 'g1' : ''}${night ? ' n' : ''}" style="--h:${Math.max(6, (+r[1] || 0) / 9 * 100)}%" title="${esc(d.toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric' }))}: Kp ${+r[1] || 0}"></i>`; }).join('')}</div><div class="skykpx"><span>Now</span><span>2 days</span></div>` : '';
    const qs = (S.quakes || []).slice(0, 8);
    const ns = nearStrike(45), nStr = strikes().filter(s => s[2] > Date.now() / 1000 - 45 * 60).length;
    const s = UX.sheet('sky', `<header class="uxh"><div><b>Sky and space</b><small>Haze, stars, northern lights, lightning, planes and earthquakes, live.</small></div><button class="uxx" data-x aria-label="Close">✕</button></header>
      <div class="skysws">${sw('views', '🏔️', 'View cams')}${sw('stars', '🌌', 'Star spots')}${sw('lightning', '⚡', 'Lightning')}${sw('planes', '✈️', 'Planes')}${sw('quakes', '🌐', 'Quakes')}</div>

      <div class="uxsec"><div class="uxeyebrow">Can I see the mountains?</div>
        <div class="skybig">${ridges(dayNow ? v : best || v, false)}<div class="lbl"><b>${v ? esc(dayNow ? VIEW_WORDS[v.v][0] : 'Tomorrow: ' + VIEW_WORDS[(best || v).v][0].toLowerCase()) : 'Checking…'}</b><span>${v ? esc(VIEW_WORDS[(dayNow ? v : best || v).v][1]) : ''}</span></div></div>
        <div class="skyfacts">${v ? `<div><small>See about</small><b>${v.capped || v.fog ? '—' : Math.round(Math.min(v.miles, 90)) + ' mi'}</b></div>` : ''}${v && v.aqi != null ? `<div><small>Air quality</small><b class="aq${v.aqi <= 50 ? 1 : v.aqi <= 100 ? 2 : 3}">${v.aqi}</b></div>` : ''}${site && site.PM25 ? `<div><small>Look Rock PM2.5</small><b>${esc(site.PM25.NOWCAST || site.PM25.hourly)}</b></div>` : ''}${site && site.OZONE ? `<div><small>Ozone</small><b>${esc(site.OZONE.hourly)} ppb</b></div>` : ''}${best && dayNow ? `<div><small>Clearest</small><b>${hr(new Date(best.at))}</b></div>` : ''}</div>
        <div class="skycams">${CAMS.map(c => `<button data-skycam="${c.id}"><img loading="lazy" alt="${esc(c.n)} air quality camera" src="${c.url}?t=${Math.floor(Date.now() / 9e5)}"><span><b>${esc(c.n)}</b><small>${esc(c.d)}</small></span></button>`).join('')}</div>
        <p class="uxfine">Haze from Open-Meteo's air model and the Park Service's Look Rock station. Ozone and haze are worst on hot, still summer afternoons; the clearest days follow a cold front.</p></div>

      <div class="uxsec"><div class="uxeyebrow">Tonight's stars</div>
        ${tn ? `<div class="skytn">${moonSVG(tn.ill.phase, 44)}<div><b>${esc(moonName(tn.ill.phase))}, ${Math.round(tn.ill.frac * 100)}% lit</b><small>Dark from ${hm(tn.nt.a)} to ${hm(tn.nt.b)}</small></div></div>
        <div class="skyspots">${tn.spots.map(x => `<button data-skyspot="${x.sp.id}" class="${x.closed ? 'closed' : ''}"><span class="sc s${x.closed || x.s == null ? 0 : Math.min(5, Math.round(x.s / 2))}">${x.closed ? '—' : x.s == null ? '?' : Math.round(x.s)}</span><span class="t"><b>${esc(x.sp.n)}</b><small>${x.closed ? esc(x.sp.winter) : x.s == null ? 'No forecast yet' : `${STAR_WORDS(x.s)} from ${hm(new Date(x.t))}. ${esc(x.sp.note)}`}</small></span></button>`).join('')}</div>` : '<div class="skycard loading"><div class="uxspin"></div><span>Getting tonight\'s cloud forecast…</span></div>'}
        <p class="uxfine">Score out of 10 from the cloud forecast, the moon and how dark each spot is. Let your eyes adjust for 20 minutes and use a red light.</p></div>

      <div class="uxsec"><div class="uxeyebrow">Northern lights</div>
        <div class="skyaurbig lv${al}"><span class="g"></span><div><b>${esc(AURORA[al][0])}</b><small>${esc(AURORA[al][1])}</small>${a ? `<small class="k">Kp ${esc(a.kp_now ?? '?')} now${a.kp_tonight ? ` · up to ${esc(a.kp_tonight)} tonight` : ''}${auroraNote(a) ? ' · ' + esc(auroraNote(a)) : ''}</small>` : ''}${a && a.notice ? `<small class="k">NOAA ${esc(a.notice.kind.toLowerCase())}: ${esc(a.notice.text)}</small>` : ''}</div></div>
        ${kpBars}
        <p class="uxfine">Kp 7 or higher is when the Smokies get a chance. We send a notification if it starts after dark (turn on weather alerts under Notifications). Data from NOAA's Space Weather Prediction Center.</p></div>

      ${sh ? `<div class="uxsec"><div class="uxeyebrow">Next meteor shower</div><div class="skymet"><span>☄️</span><div><b>${esc(sh.n)}, ${sh.days < 0.6 && sh.days > -1.5 ? 'peaking tonight' : sh.days < 0 ? 'just past its peak' : 'peaks ' + sh.peak.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' })}</b><small>Up to ${sh.zhr} an hour from a dark spot. ${esc(sh.tip)}${moonIllum(sh.peak).frac > 0.6 ? ' A bright moon will wash out the faint ones.' : ''}</small></div></div></div>` : ''}

      <div class="uxsec"><div class="uxeyebrow">Lightning</div>
        <button class="skyrow" data-sky="lightning"><span>⚡</span><span class="t"><b>${nStr ? `${nStr} strike${nStr > 1 ? 's' : ''} in the last 45 minutes` : 'No lightning nearby'}</b><small>${ns ? `Closest: ${miles(ns.d)} from ${esc(home().n)}, ${ago(ns.t)}` : 'Across East Tennessee and western North Carolina, from the GOES-19 weather satellite.'}</small></span><i>›</i></button></div>

      <div class="uxsec"><div class="uxeyebrow">Planes overhead</div>
        <button class="skyrow" data-sky="planes"><span>✈️</span><span class="t"><b>See live flights in 3D</b><small>Tap a plane for its flight number, height and speed.</small></span><i>›</i></button></div>

      <div class="uxsec"><div class="uxeyebrow">Earthquakes, last 30 days</div>
        ${qs.length ? qs.map(q => `<button class="skyrow" data-sky="quake" data-id="${esc(q.id)}"><span class="mag m${q.mag >= 3.5 ? 3 : q.mag >= 2.5 ? 2 : 1}">${q.mag.toFixed(1)}</span><span class="t"><b>${esc(q.place)}</b><small>${ago(q.t)} · ${miles(kmTo(home(), q))} from ${esc(home().n)}</small></span><i>›</i></button>`).join('') : `<p class="uxfine" style="margin-top:0">${S.quakes ? 'None recorded nearby.' : 'Checking USGS…'}</p>`}
        <p class="uxfine">East Tennessee is one of the most active quake zones east of the Rockies, but most are too small to feel. From the U.S. Geological Survey.</p></div>`);
    if (keepScroll) s.scrollTop = keepScroll;
    sync();
  }
  function camView(id) {
    const c = CAMS.find(x => x.id === id); if (!c || !UX.sheet) return;
    UX.sheet('skycam', `<header class="uxh"><div><b>${esc(c.n)}</b><small>${esc(c.d)}. A new photo about every 15 minutes.</small></div><button class="uxx" data-x aria-label="Close">✕</button></header>
      <img class="skycamfull" alt="${esc(c.n)} camera" src="${c.url}?t=${Math.floor(Date.now() / 9e5)}"><button class="uxhz" data-sky="open">‹ Back to the sky</button><p class="uxfine">National Park Service air quality camera.</p>`);
  }

  /* =====================================================================
     MAP LAYERS
     ===================================================================== */
  const want = window.__skyWant || {};
  function set(k, on) {
    if (!(k in S.on)) return; on = !!on;
    if (S.on[k] === on) return; S.on[k] = on;
    const m = map(); if (m && (m.isStyleLoaded() || m.loaded())) apply(k); else setTimeout(() => S.on[k] === on && apply(k), 1500);
    sync();
  }
  function apply(k) {
    const m = map(); if (!m) return;
    try { ({ lightning: ltg, planes: planes, quakes: quakes, stars: stars, views: views })[k](S.on[k]); } catch (e) { console.warn('[sky]', k, e); }
  }
  function sync() { document.querySelectorAll('[data-skysw]').forEach(b => b.setAttribute('aria-pressed', !!S.on[b.dataset.skysw])); }
  function show(k) { // turn a layer on (through Show on map, so it's remembered) and go to the map
    if (window.UX && UX.setLayer) UX.setLayer(k, true); else set(k, true);
    if (window.UX) UX.closeSheet();
    if (view() !== 'map' && window.Social) Social.setView('map');
  }
  const fly = (c, z) => { const m = map(); if (!m) return; const f = window.__smokies && window.__smokies.fly; if (f) try { return f({ center: c, zoom: z }); } catch (e) { } m.flyTo({ center: c, zoom: z, duration: 1800 }); };

  /* ---------- lightning ---------- */
  let ltgTimer = 0, flashTimer = 0;
  function boltImage(m) {
    if (m.hasImage('sky-bolt')) return;
    const n = 48, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
    g.shadowColor = 'rgba(255,240,170,.95)'; g.shadowBlur = 8; g.fillStyle = '#fff6c8'; g.strokeStyle = '#4a3a00'; g.lineWidth = 1.5;
    g.beginPath(); [[27, 4], [13, 27], [23, 27], [18, 44], [36, 18], [25, 18], [31, 4]].forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); g.stroke();
    m.addImage('sky-bolt', g.getImageData(0, 0, n, n), { pixelRatio: 2 });
  }
  function ltgData() {
    const now = Date.now() / 1000;
    return { type: 'FeatureCollection', features: strikes().filter(s => now - s[2] < 45 * 60).map(s => ({ type: 'Feature', properties: { age: Math.max(0, (now - s[2]) / 60), e: s[3] || 1 }, geometry: { type: 'Point', coordinates: [s[0], s[1]] } })) };
  }
  function ltg(on) {
    const m = map();
    clearInterval(ltgTimer); clearTimeout(flashTimer);
    const ids = ['sky-ltg-glow', 'sky-ltg-dot', 'sky-ltg-bolt', 'sky-ltg-flash'];
    if (!on) { ids.forEach(id => m.getLayer(id) && m.removeLayer(id)); ['sky-ltg', 'sky-ltg-f'].forEach(id => m.getSource(id) && m.removeSource(id)); return; }
    boltImage(m);
    if (!m.getSource('sky-ltg')) m.addSource('sky-ltg', { type: 'geojson', data: ltgData() });
    if (!m.getSource('sky-ltg-f')) m.addSource('sky-ltg-f', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const ageCol = ['interpolate', ['linear'], ['get', 'age'], 0, '#fffbe0', 5, '#ffe066', 15, '#ff9f3a', 30, '#e0503a', 45, '#8a2f3a'];
    if (!m.getLayer('sky-ltg-flash')) m.addLayer({ id: 'sky-ltg-flash', type: 'circle', source: 'sky-ltg-f', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 40, 12, 140], 'circle-color': '#f4f1ff', 'circle-blur': 1, 'circle-opacity': 0, 'circle-opacity-transition': { duration: 0 }, 'circle-pitch-alignment': 'map' } });
    if (!m.getLayer('sky-ltg-glow')) m.addLayer({ id: 'sky-ltg-glow', type: 'circle', source: 'sky-ltg', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 12, 16], 'circle-color': ageCol, 'circle-blur': 0.9, 'circle-opacity': ['interpolate', ['linear'], ['get', 'age'], 0, 0.75, 45, 0.15] } });
    if (!m.getLayer('sky-ltg-dot')) m.addLayer({ id: 'sky-ltg-dot', type: 'circle', source: 'sky-ltg', filter: ['>=', ['get', 'age'], 8], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 1.6, 12, 3.5], 'circle-color': ageCol, 'circle-opacity': ['interpolate', ['linear'], ['get', 'age'], 8, 0.95, 45, 0.35] } });
    if (!m.getLayer('sky-ltg-bolt')) m.addLayer({ id: 'sky-ltg-bolt', type: 'symbol', source: 'sky-ltg', filter: ['<', ['get', 'age'], 8], layout: { 'icon-image': 'sky-bolt', 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.55, 12, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    const refresh = () => loadSky(true).then(() => { const src = m.getSource('sky-ltg'); if (src) src.setData(ltgData()); }).catch(() => { });
    refresh(); ltgTimer = setInterval(() => { if (!document.hidden) refresh(); }, 120e3);
    const n = strikes().filter(s => s[2] > Date.now() / 1000 - 45 * 60).length;
    toast(n ? `⚡ ${n} lightning strike${n > 1 ? 's' : ''} in the last 45 minutes` : '⚡ No lightning around the Smokies right now');
    // flashes: now and then, a recent strike lights up the mountains around it
    const flash = () => {
      flashTimer = setTimeout(flash, 1400 + Math.random() * 2600);
      if (!S.on.lightning || !mapOnScreen()) return;
      const recent = strikes().filter(s => s[2] > Date.now() / 1000 - 15 * 60); if (!recent.length) return;
      const b = m.getBounds(), inView = recent.filter(s => b.contains([s[0], s[1]])); if (!inView.length) return;
      const s = inView[Math.random() * inView.length | 0], src = m.getSource('sky-ltg-f'); if (!src || !m.getLayer('sky-ltg-flash')) return;
      src.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s[0], s[1]] } }] });
      m.setPaintProperty('sky-ltg-flash', 'circle-opacity-transition', { duration: 0 }); m.setPaintProperty('sky-ltg-flash', 'circle-opacity', 0.75);
      setTimeout(() => { if (!m.getLayer('sky-ltg-flash')) return; m.setPaintProperty('sky-ltg-flash', 'circle-opacity-transition', { duration: 650 }); m.setPaintProperty('sky-ltg-flash', 'circle-opacity', 0); }, 90);
    };
    flash();
  }

  /* ---------- earthquakes ---------- */
  let qPulse = 0;
  function quakes(on) {
    const m = map(); clearInterval(qPulse);
    const ids = ['sky-eq-pulse', 'sky-eq', 'sky-eq-lbl'];
    if (!on) { ids.forEach(id => m.getLayer(id) && m.removeLayer(id)); m.getSource('sky-eq') && m.removeSource('sky-eq'); return; }
    loadQuakes().then(list => {
      if (!S.on.quakes) return;
      const now = Date.now();
      const data = { type: 'FeatureCollection', features: list.map(q => ({ type: 'Feature', properties: { id: q.id, mag: q.mag, days: (now - q.t) / 864e5, lbl: q.mag.toFixed(1) }, geometry: { type: 'Point', coordinates: [q.lng, q.lat] } })) };
      if (m.getSource('sky-eq')) m.getSource('sky-eq').setData(data); else m.addSource('sky-eq', { type: 'geojson', data });
      const size = ['interpolate', ['exponential', 1.6], ['get', 'mag'], 1, 4, 3, 11, 5, 26];
      const col = ['interpolate', ['linear'], ['get', 'days'], 0, '#ff5a3c', 2, '#ff9a3c', 8, '#f5d36b', 30, '#c9c6b8'];
      if (!m.getLayer('sky-eq-pulse')) m.addLayer({ id: 'sky-eq-pulse', type: 'circle', source: 'sky-eq', filter: ['<', ['get', 'days'], 1], paint: { 'circle-radius': size, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ff5a3c', 'circle-stroke-width': 2, 'circle-stroke-opacity': 0.9, 'circle-radius-transition': { duration: 1400 }, 'circle-stroke-opacity-transition': { duration: 1400 }, 'circle-pitch-alignment': 'map' } });
      if (!m.getLayer('sky-eq')) m.addLayer({ id: 'sky-eq', type: 'circle', source: 'sky-eq', paint: { 'circle-radius': size, 'circle-color': col, 'circle-opacity': ['interpolate', ['linear'], ['get', 'days'], 0, 0.85, 30, 0.45], 'circle-stroke-color': 'rgba(20,14,10,.7)', 'circle-stroke-width': 1.2 } });
      if (!m.getLayer('sky-eq-lbl')) m.addLayer({ id: 'sky-eq-lbl', type: 'symbol', source: 'sky-eq', filter: ['>=', ['get', 'mag'], 2], layout: { 'text-field': ['get', 'lbl'], 'text-font': ['Noto'], 'text-size': 11, 'text-offset': [0, 1.5], 'text-allow-overlap': false }, paint: { 'text-color': '#fff3e4', 'text-halo-color': 'rgba(20,14,10,.85)', 'text-halo-width': 1.4 } });
      // fresh quakes (last day) send out a slow ripple
      if (list.some(q => now - q.t < 864e5)) {
        let big = false, n = 0; // a few slow ripples, then still: each ripple keeps the whole map redrawing
        qPulse = setInterval(() => {
          if (!m.getLayer('sky-eq-pulse') || !mapOnScreen() || m.isMoving()) return;
          if (++n > 8) { clearInterval(qPulse); m.setPaintProperty('sky-eq-pulse', 'circle-radius', size); m.setPaintProperty('sky-eq-pulse', 'circle-stroke-opacity', 0.9); return; }
          big = !big;
          m.setPaintProperty('sky-eq-pulse', 'circle-radius', big ? ['*', size, 2.6] : size);
          m.setPaintProperty('sky-eq-pulse', 'circle-stroke-opacity', big ? 0 : 0.9);
        }, 1500);
      }
      const recent = list.filter(q => now - q.t < 7 * 864e5).length;
      toast(`🌐 ${list.length} earthquake${list.length === 1 ? '' : 's'} in the last 30 days${recent ? `, ${recent} this week` : ''}`);
    }).catch(() => { toast('Could not reach USGS. Try again in a minute.'); });
  }

  /* ---------- stargazing spots and view cams (a few simple markers) ---------- */
  const marks = { stars: [], views: [] };
  function clearMarks(k) { marks[k].forEach(x => x.remove()); marks[k] = []; }
  function stars(on) {
    clearMarks('stars'); if (!on) return;
    loadWx().then(() => {
      if (!S.on.stars) return; clearMarks('stars');
      const tn = tonight();
      SPOTS.forEach(sp => {
        const x = tn && tn.spots.find(y => y.sp.id === sp.id), closed = x && x.closed, s = x && x.s;
        const el = document.createElement('button'); el.className = 'skypin star' + (closed ? ' closed' : '');
        el.innerHTML = `<span class="sc s${closed || s == null ? 0 : Math.min(5, Math.round(s / 2))}">${closed ? '✕' : s == null ? '?' : Math.round(s)}</span><b>${esc(sp.n.split(' (')[0].split(',')[0])}</b>`;
        el.setAttribute('aria-label', `${sp.n}: ${closed ? 'closed' : 'stargazing score ' + Math.round(s || 0) + ' out of 10'}`);
        el.onclick = e => { e.stopPropagation(); card(`<div class="skyc-h"><span class="sc s${closed || s == null ? 0 : Math.min(5, Math.round(s / 2))}">${closed ? '✕' : Math.round(s || 0)}</span><div><b>${esc(sp.n)}</b><small>${closed ? esc(sp.winter) : `Tonight: ${STAR_WORDS(s || 0)}${x && x.t ? `, best from ${hm(new Date(x.t))}` : ''}`}</small></div></div><p>${esc(sp.note)}</p><div class="skyc-a"><a href="https://www.google.com/maps/dir/?api=1&destination=${sp.lat},${sp.lng}" target="_blank" rel="noopener">Directions</a><button data-sky="open">Tonight's sky ›</button></div>`); };
        marks.stars.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([sp.lng, sp.lat]).addTo(map()));
      });
    }).catch(() => toast('Could not get tonight\'s cloud forecast.'));
  }
  function views(on) {
    clearMarks('views'); if (!on) return;
    CAMS.forEach(c => {
      const el = document.createElement('button'); el.className = 'skypin cam';
      el.innerHTML = `<img alt="" loading="lazy" src="${c.url}?t=${Math.floor(Date.now() / 9e5)}"><b>${esc(c.n)}</b>`;
      el.setAttribute('aria-label', `${c.n} air quality camera`);
      el.onclick = e => { e.stopPropagation(); camView(c.id); };
      marks.views.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([c.lng, c.lat]).addTo(map()));
    });
    loadWx().then(() => { const v = viewAt(Date.now()); if (v && sunAlt(new Date()) > 0) toast(`🏔️ ${VIEW_WORDS[v.v][0]}${v.capped || v.fog ? '' : `: about ${Math.round(Math.min(v.miles, 90) / 5) * 5} miles of visibility`}`); }).catch(() => { });
  }

  /* ---------- planes: live positions, drawn in 3D at their real height ---------- */
  const Planes = {
    id: 'sky-planes', type: 'custom', renderingMode: '3d', list: [], screen: [], mesh: null,
    onAdd(m, gl) {
      const vs = `precision highp float; uniform mat4 u_m; uniform float u_ps; attribute vec3 a_p; attribute vec4 a_c; varying vec4 v_c;
        void main(){ gl_Position = u_m * vec4(a_p, 1.0); gl_PointSize = u_ps; v_c = a_c; }`;
      const fs = `precision mediump float; uniform float u_pt; varying vec4 v_c;
        void main(){ float a = 1.0; if (u_pt > 0.5) { vec2 d = gl_PointCoord - 0.5; a = smoothstep(0.5, 0.1, length(d)); } gl_FragColor = vec4(v_c.rgb * v_c.a * a, v_c.a * a); }`;
      const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const p = this.prog = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      this.loc = { u_m: gl.getUniformLocation(p, 'u_m'), u_ps: gl.getUniformLocation(p, 'u_ps'), u_pt: gl.getUniformLocation(p, 'u_pt'), a_p: gl.getAttribLocation(p, 'a_p'), a_c: gl.getAttribLocation(p, 'a_c') };
      this.buf = gl.createBuffer();
      const O = maplibregl.MercatorCoordinate.fromLngLat([-83.5, 35.7], 0); this.o = [O.x, O.y]; this.mpu = O.meterInMercatorCoordinateUnits();
      this.mesh = planeMesh(); this.heli = heliMesh();
    },
    onRemove(m, gl) { gl.deleteBuffer(this.buf); gl.deleteProgram(this.prog); },
    render(gl, args) {
      const m = map(); if (!this.list.length || !m) return;
      const M = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args.modelViewProjectionMatrix || args;
      const Mm = new Float32Array(16); for (let i = 0; i < 16; i++) Mm[i] = M[i];
      for (let i = 0; i < 4; i++) Mm[12 + i] = M[i] * this.o[0] + M[4 + i] * this.o[1] + M[12 + i];
      const now = Date.now(), z = m.getZoom(), lat0 = m.getCenter().lat;
      const mpp = 40075016.686 * Math.cos(lat0 * RAD) / (512 * Math.pow(2, z)); // meters per screen pixel
      const scale = Math.max(1, (PHONE ? 40 : 44) * mpp / 40); // the model is 40 m long; keep it ~40 px on screen
      const night = sunAlt(new Date()) < -4, blink = (now % 1300) < 110;
      const list = this.list, spin = (now / 1000 * 2 * Math.PI * (PHONE ? 1.15 : 2.6)) % (2 * Math.PI); // rotor turns (slowed on phones so 8 frames a second still reads as spinning)
      const nT = Math.max(this.mesh.length, this.heli.length + 24 * 7) / 7;
      const need = list.length * (nT + 2 + 4) * 7;
      if (!this.arr || this.arr.length < need) this.arr = new Float32Array(need * 1.5 | 0);
      const A = this.arr; let o = 0;
      const W = this.mpu, screen = [], cw = m.getCanvas().clientWidth, ch = m.getCanvas().clientHeight;
      const tri0 = 0; let lines0, pts0;
      const pos = list.map(p => {
        const dt = Math.min(240, (now - p.at) / 1000 + p.seen);
        const d = p.gs * 0.514444 * dt, tr = p.trk * RAD;
        let lat = p.lat + d * Math.cos(tr) / 111320, lng = p.lng + d * Math.sin(tr) / (111320 * Math.cos(p.lat * RAD));
        let ft = Math.max(0, p.alt + p.rate / 60 * dt);
        const k = Math.max(0, 1 - (now - p.at) / 1500); lat += p.dl[0] * k; lng += p.dl[1] * k; ft += p.dl[2] * k; // ease out of a correction
        p.r = [lat, lng, ft];
        const c = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
        return { p, x: c.x - this.o[0], y: c.y - this.o[1], zz: ft * 0.3048 * EXAG * W };
      });
      const HK = 2.3; // a helicopter model is ~16 m long; draw it a bit smaller than a plane on screen
      for (const q of pos) { // bodies
        const s = Math.sin(q.p.trk * RAD), c = Math.cos(q.p.trk * RAD), heli = q.p.heli, k = scale * W * (heli ? HK : 1);
        const body = night ? [0.32, 0.34, 0.4] : heli ? [0.9, 0.91, 0.93] : [0.93, 0.95, 0.97], tail = q.p.col, T = heli ? this.heli : this.mesh;
        const put = (lx, ly, lz, sh, col) => { // rotate: local +y is the nose. Map x is east, mercator y grows to the south.
          A[o++] = q.x + (lx * c + ly * s) * k; A[o++] = q.y - (-lx * s + ly * c) * k; A[o++] = q.zz + lz * k;
          A[o++] = col[0] * sh; A[o++] = col[1] * sh; A[o++] = col[2] * sh; A[o++] = 1;
        };
        for (let i = 0; i < T.length; i += 7) put(T[i], T[i + 1], T[i + 2], T[i + 3], T[i + 4] ? tail : body);
        if (heli) { // two main rotor blades and a small tail rotor, turning
          const blade = night ? [0.15, 0.16, 0.18] : [0.22, 0.23, 0.26], H = 2.15, L = 6.2, Wd = 0.32;
          for (const a0 of [spin, spin + Math.PI / 2]) {
            const bx = Math.cos(a0), by = Math.sin(a0), px = -by * Wd, py = bx * Wd;
            const p1 = [-bx * L + px, -by * L + py], p2 = [bx * L + px, by * L + py], p3 = [bx * L - px, by * L - py], p4 = [-bx * L - px, -by * L - py];
            [p1, p2, p3, p1, p3, p4].forEach(v => put(v[0], v[1], H, 1, blade));
          }
          const tr = spin * 2.3, ty = -8.6, R = 1.2, cz = 1.1, a = Math.cos(tr) * R, b = Math.sin(tr) * R;
          [[0.55, ty + a, cz + b], [0.55, ty - a, cz - b], [0.55, ty - b * 0.15 + 0.15, cz + a * 0.15]].forEach(v => put(v[0], v[1], v[2], 1, blade));
          [[0.55, ty - b, cz + a], [0.55, ty + b, cz - a], [0.55, ty + 0.15, cz + 0.15]].forEach(v => put(v[0], v[1], v[2], 1, blade));
        }
      }
      lines0 = o / 7;
      for (const q of pos) { // a faint line straight down, so you can tell where each plane is over the ground
        A[o++] = q.x; A[o++] = q.y; A[o++] = q.zz; A[o++] = 1; A[o++] = 1; A[o++] = 1; A[o++] = 0.35;
        A[o++] = q.x; A[o++] = q.y; A[o++] = 0; A[o++] = 1; A[o++] = 1; A[o++] = 1; A[o++] = 0.0;
      }
      pts0 = o / 7;
      for (const q of pos) { // wingtip lights: red on the left, green on the right, a white strobe on the tail
        const s = Math.sin(q.p.trk * RAD), c = Math.cos(q.p.trk * RAD), heli = q.p.heli, k = scale * W * (heli ? HK : 1);
        const put = (lx, ly, r, g, b, a, lz = 0.5) => { A[o++] = q.x + (lx * c + ly * s) * k; A[o++] = q.y - (-lx * s + ly * c) * k; A[o++] = q.zz + lz * k; A[o++] = r; A[o++] = g; A[o++] = b; A[o++] = a; };
        if (heli) { put(-1.3, 0.5, 1, 0.2, 0.2, night ? 1 : 0.7, 0); put(1.3, 0.5, 0.2, 1, 0.35, night ? 1 : 0.7, 0); put(0, -1, 1, 0.15, 0.1, blink ? 1 : 0.25, 1.9); put(0, -9.6, 1, 1, 1, night ? 0.9 : 0.5, 1.6); }
        else { put(-19, -7, 1, 0.2, 0.2, night ? 1 : 0.7); put(19, -7, 0.2, 1, 0.35, night ? 1 : 0.7); put(0, -20, 1, 1, 1, blink ? 1 : 0); }
        // where it is on screen, for taps
        const X = q.x, Y = q.y, Z = q.zz, w = Mm[3] * X + Mm[7] * Y + Mm[11] * Z + Mm[15];
        if (w > 0) screen.push({ p: q.p, x: ((Mm[0] * X + Mm[4] * Y + Mm[8] * Z + Mm[12]) / w * 0.5 + 0.5) * cw, y: (1 - ((Mm[1] * X + Mm[5] * Y + Mm[9] * Z + Mm[13]) / w * 0.5 + 0.5)) * ch });
      }
      this.screen = screen;
      gl.useProgram(this.prog); gl.uniformMatrix4fv(this.loc.u_m, false, Mm);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, A.subarray(0, o), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.loc.a_p); gl.vertexAttribPointer(this.loc.a_p, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(this.loc.a_c); gl.vertexAttribPointer(this.loc.a_c, 4, gl.FLOAT, false, 28, 12);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(this.loc.u_pt, 0);
      gl.drawArrays(gl.TRIANGLES, tri0, lines0 - tri0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.drawArrays(gl.LINES, lines0, pts0 - lines0);
      gl.uniform1f(this.loc.u_pt, 1); gl.uniform1f(this.loc.u_ps, (PHONE ? 7 : 6) * (window.devicePixelRatio || 1));
      gl.drawArrays(gl.POINTS, pts0, o / 7 - pts0);
      gl.disableVertexAttribArray(this.loc.a_p); gl.disableVertexAttribArray(this.loc.a_c);
      gl.depthMask(true);
    },
  };
  function planeMesh() { // a simple airliner, 40 m nose to tail. [x, y, z, shade, isTail, 0, 0] per corner
    const out = [];
    const tri = (a, b, c, tail = 0) => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
      const sh = 0.55 + 0.45 * Math.abs(n[2] / l);
      [a, b, c].forEach(p => out.push(p[0], p[1], p[2], sh, tail, 0, 0));
    };
    const quad = (a, b, c, d, tail) => { tri(a, b, c, tail); tri(a, c, d, tail); };
    const R = 2.1, ring = y => [[0, y, R], [R, y, 0], [0, y, -R], [-R, y, 0]];
    const nose = [0, 20, -0.3], tailP = [0, -20, 0.8], f = ring(13), b = ring(-13);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(nose, f[i], f[j]); quad(f[i], b[i], b[j], f[j]); tri(b[i], tailP, b[j]); }
    for (const sx of [-1, 1]) {
      quad([sx * 1.8, 6, -0.6], [sx * 19, -5, 0.4], [sx * 19, -8.5, 0.4], [sx * 1.8, -4, -0.6]); // wings, swept back
      quad([sx * 1, -14, 0.6], [sx * 7.5, -18.5, 0.8], [sx * 7.5, -20.5, 0.8], [sx * 1, -19, 0.6], 1); // tailplane
    }
    tri([0, -12, 1.8], [0, -20.5, 1.8], [0, -21, 9], 1); tri([0, -12, 1.8], [0, -21, 9], [0, -17, 9], 1); // tail fin
    return new Float32Array(out);
  }
  function heliMesh() { // a small helicopter, ~16 m nose to tail rotor, with skids. Same corner layout as planeMesh
    const out = [];
    const tri = (a, b, c, tail = 0) => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
      const sh = 0.55 + 0.45 * Math.abs(n[2] / l);
      [a, b, c].forEach(p => out.push(p[0], p[1], p[2], sh, tail, 0, 0));
    };
    const quad = (a, b, c, d, tail) => { tri(a, b, c, tail); tri(a, c, d, tail); };
    const ring = (y, rx, rz, z0 = 0) => [[0, y, z0 + rz], [rx * 0.75, y, z0 + rz * 0.7], [rx, y, z0], [rx * 0.75, y, z0 - rz * 0.7], [0, y, z0 - rz], [-rx * 0.75, y, z0 - rz * 0.7], [-rx, y, z0], [-rx * 0.75, y, z0 + rz * 0.7]];
    const nose = [0, 4.6, -0.2], c1 = ring(3, 1.15, 1.2, 0.1), c2 = ring(0.5, 1.35, 1.6, 0.2), c3 = ring(-2, 0.9, 1.1, 0.4), boom = ring(-2.6, 0.3, 0.32, 0.6), end = ring(-8.6, 0.18, 0.2, 0.8);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      tri(nose, c1[i], c1[j], 1); quad(c1[i], c2[i], c2[j], c1[j], i >= 6 || i <= 1 ? 0 : 1); quad(c2[i], c3[i], c3[j], c2[j]);
      quad(c3[i], boom[i], boom[j], c3[j]); quad(boom[i], end[i], end[j], boom[j], 1);
    }
    tri([0, -8.2, 0.8], [0, -9.4, 0.8], [0, -9.6, 2.6], 1); tri([0, -8.2, 0.8], [0, -9.4, 0.8], [0, -9.2, -0.6], 1); // tail fin
    quad([-1.5, -7.6, 0.8], [1.5, -7.6, 0.8], [1.5, -8.3, 0.8], [-1.5, -8.3, 0.8], 1); // small stabilizer
    quad([-0.25, 0.9, 1.8], [0.25, 0.9, 1.8], [0.25, 0.1, 2.15], [-0.25, 0.1, 2.15]); // rotor mast
    for (const sx of [-1, 1]) { // skids and struts
      quad([sx * 1.05, 3.2, -2.05], [sx * 1.25, 3.2, -2.05], [sx * 1.25, -2.4, -2.05], [sx * 1.05, -2.4, -2.05]);
      quad([sx * 0.7, 1.8, -1.2], [sx * 1.15, 1.8, -2.05], [sx * 1.15, 1.5, -2.05], [sx * 0.7, 1.5, -1.2]);
      quad([sx * 0.7, -1.0, -1.1], [sx * 1.15, -1.0, -2.05], [sx * 1.15, -1.3, -2.05], [sx * 0.7, -1.3, -1.1]);
    }
    return new Float32Array(out);
  }
  // ADS-B category A7 is a rotorcraft; some helicopters don't send a category, so the aircraft type catches those
  const HELI_TYPES = /^(R22|R44|R66|EC\d\d|H\d{3}|H25B|H60|H47|AS\d\d|AS3B|B06T?|B47G|B2\d\d|B4\d\d|B505|BK17|S61|S64|S70|S76|S92|A1(?:09|19|29|39|49|69|89)|MD52|MD60|MD90|EN28|EN48|S300|H269|UH1|CH47|NH90|G2CA|AW09|EH10|ALO\d)$/;
  const isHeli = (cat, type) => cat === 'A7' || HELI_TYPES.test(String(type || '').toUpperCase());
  const CAT_COLOR = c => /A[45]/.test(c) ? [0.2, 0.45, 0.85] : /A3/.test(c) ? [0.25, 0.55, 0.9] : /A7/.test(c) ? [0.9, 0.3, 0.25] : /A1|A2/.test(c) ? [0.95, 0.72, 0.2] : [0.6, 0.65, 0.7];
  let planeTimer = 0, planeLoop = 0, planeFails = 0, planeWait = 0;
  function pullPlanes() {
    if (!S.on.planes || document.hidden) return;
    if (Date.now() < planeWait) return;
    fetch(PLANES).then(r => r.json().catch(() => ({ error: 'bad reply' }))).then(j => {
      if (j.error || !Array.isArray(j.ac)) {
        if (j.limited || j.retry) planeWait = Date.now() + Math.min(3600, Math.max(60, +j.retry || 300)) * 1000; // the free flight data has a daily limit; wait instead of asking again and again
        if (j.limited && !Planes.list.length && S.on.planes && !S.limitSaid) { S.limitSaid = true; toast(`✈️ Planes are taking a break: the free flight data hit its daily limit. Back by ${hm(new Date(planeWait))}.`); }
        throw new Error(j.error || 'no planes');
      }
      planeFails = 0; S.limitSaid = false;
      const age = Math.max(0, Math.min(1200, +j.age || 0)); // how old the server's copy is, so each plane is moved forward to now
      const at = Date.now(), old = new Map(Planes.list.map(p => [p.hex, p]));
      Planes.list = (j.ac || []).filter(a => a[4] > 150).map(a => {
        const p = { hex: a[0], call: a[1], lng: a[2], lat: a[3], alt: a[4], gs: a[5], trk: a[6], rate: a[7], type: a[8], reg: a[9], seen: (a[10] || 0) + age, cat: a[11] || '', at, dl: [0, 0, 0] };
        p.heli = isHeli(p.cat, p.type); p.col = CAT_COLOR(p.heli ? 'A7' : p.cat);
        const q = old.get(p.hex);
        if (q && q.r) { // start from where it was drawn, then glide to the new spot
          const dt = Math.min(240, p.seen), d = p.gs * 0.514444 * dt, tr = p.trk * RAD;
          const nl = p.lat + d * Math.cos(tr) / 111320, ng = p.lng + d * Math.sin(tr) / (111320 * Math.cos(p.lat * RAD));
          const dl = [q.r[0] - nl, q.r[1] - ng, q.r[2] - p.alt];
          if (Math.abs(dl[0]) < 0.05 && Math.abs(dl[1]) < 0.05) p.dl = dl;
        }
        return p;
      });
      S.planes = Planes.list; S.pAt = at;
      if (!S.planesSaid) { S.planesSaid = true; const h = Planes.list.filter(p => p.heli).length, n = Planes.list.length - h; toast(`✈️ ${n} plane${n === 1 ? '' : 's'}${h ? ` and ${h} helicopter${h === 1 ? '' : 's'}` : ''} in the sky around the Smokies`); }
      const m = map(); if (m && mapOnScreen()) m.triggerRepaint();
    }).catch(() => {
      if (++planeFails === 2 && S.on.planes && !S.limitSaid) toast('Live planes aren\'t available right now. We\'ll keep trying.');
    });
  }
  function planes(on) {
    const m = map(); clearInterval(planeTimer); clearTimeout(planeLoop); S.planesSaid = false;
    if (!on) { if (m.getLayer(Planes.id)) m.removeLayer(Planes.id); Planes.list = []; return; }
    if (!m.getLayer(Planes.id)) m.addLayer(Planes);
    pullPlanes(); planeTimer = setInterval(pullPlanes, 20e3);
    // keep them moving: a light redraw loop only while planes are on and the map is showing
    const fps = PHONE ? 8 : 20;
    // Each redraw repaints the whole 3D map, so only animate while a plane is actually in view, and not
    // while the map is already moving (it redraws then anyway). With none in view, look again every 2 s.
    let quiet = 0;
    const tick = () => {
      planeLoop = setTimeout(tick, 1000 / fps);
      if (!S.on.planes || !Planes.list.length || !mapOnScreen() || m.isMoving()) return;
      const c = m.getCanvas(), w = c.clientWidth + 60, h = c.clientHeight + 60;
      const seen = Planes.screen.some(s => s.x > -60 && s.y > -60 && s.x < w && s.y < h);
      if (seen || ++quiet * 1000 / fps >= 2000) { quiet = 0; m.triggerRepaint(); }
    };
    tick();
  }
  function planeCard(p) {
    const up = p.rate > 400 ? 'climbing' : p.rate < -400 ? 'descending' : 'level';
    const med = p.heli && /^(LIFE|LSTR|LFST|MEDX|MED\d|AIRMED|AMED|EVAC|AEV|ANGEL|CARE|MTN|HEMS)/i.test(p.call || '');
    card(`<div class="skyc-h"><span class="skyc-ic">${p.heli ? '🚁' : '✈️'}</span><div><b>${esc(p.call || p.reg || (p.heli ? 'Helicopter' : 'Unknown flight'))}</b><small>${esc([p.heli ? 'Helicopter' : '', p.type, p.reg && p.reg !== p.call ? p.reg : ''].filter(Boolean).join(' · ') || 'Aircraft')}</small></div></div>
      <div class="skyc-f"><div><small>Height</small><b>${Math.round(p.r ? p.r[2] : p.alt).toLocaleString()} ft</b></div><div><small>Speed</small><b>${Math.round(p.gs * 1.15078)} mph</b></div><div><small>Heading</small><b>${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(p.trk / 45) % 8]}</b></div></div>
      <p>${p.heli ? (med ? 'Probably a medical helicopter' : p.gs < 25 ? 'Hovering or nearly still' : 'Flying low over the area') : p.alt > 25000 ? 'Cruising high over the mountains' : p.alt > 8000 ? 'Up over the ridges' : 'Low, probably near an airport'}, ${up}.</p>
      <div class="skyc-a"><a href="https://globe.adsb.lol/?icao=${encodeURIComponent(p.hex)}" target="_blank" rel="noopener">Track this flight</a></div><p class="skyc-src">Positions from adsb.lol, open data (ODbL).</p>`);
  }

  /* ---------- a small card for things tapped on the map ---------- */
  function card(html) {
    let c = $('#skycard');
    if (!c) { c = document.createElement('div'); c.id = 'skycard'; c.className = 'panel'; c.setAttribute('role', 'dialog'); document.body.appendChild(c); }
    c.innerHTML = `<button class="uxx skyc-x" aria-label="Close">✕</button>${html}`;
    c.hidden = false; c.classList.remove('out'); void c.offsetWidth; c.classList.add('in');
    c.querySelector('.skyc-x').onclick = closeCard;
  }
  function closeCard() { const c = $('#skycard'); if (!c || c.hidden) return; c.classList.remove('in'); c.classList.add('out'); setTimeout(() => { if (c.classList.contains('out')) c.hidden = true; }, 240); }
  function quakeCard(q) {
    if (!q) return;
    card(`<div class="skyc-h"><span class="mag m${q.mag >= 3.5 ? 3 : q.mag >= 2.5 ? 2 : 1}">${q.mag.toFixed(1)}</span><div><b>Magnitude ${q.mag.toFixed(1)} earthquake</b><small>${esc(q.place)}</small></div></div>
      <div class="skyc-f"><div><small>When</small><b>${esc(ago(q.t))}</b></div><div><small>Depth</small><b>${mi(q.depth)} mi</b></div><div><small>From ${esc(home().n)}</small><b>${mi(kmTo(home(), q))} mi</b></div></div>
      <p>${esc(qWords(q.mag))}.${q.felt ? ` ${q.felt} ${q.felt === 1 ? 'person' : 'people'} reported feeling it.` : ''}</p>
      <div class="skyc-a"><a href="${esc(q.url)}" target="_blank" rel="noopener">USGS details</a>${q.mag >= 2 ? `<a href="${esc(q.url)}/tellus" target="_blank" rel="noopener">Did you feel it?</a>` : ''}</div>`);
  }
  function hookMap(m) {
    m.on('click', e => {
      if (S.on.planes && Planes.screen.length) {
        let best = null, bd = PHONE ? 34 : 26;
        for (const s of Planes.screen) { const d = Math.hypot(s.x - e.point.x, s.y - e.point.y); if (d < bd) { bd = d; best = s; } }
        if (best) return planeCard(best.p);
      }
      if (S.on.quakes && m.getLayer('sky-eq')) {
        const f = m.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ['sky-eq'] })[0];
        if (f) return quakeCard((S.quakes || []).find(q => q.id === f.properties.id));
      }
      if (S.on.lightning && m.getLayer('sky-ltg-glow')) {
        const f = m.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ['sky-ltg-glow'] })[0];
        if (f) { const ll = f.geometry.coordinates, h = home(); return card(`<div class="skyc-h"><span class="skyc-ic">⚡</span><div><b>Lightning strike</b><small>${Math.round(f.properties.age) < 1 ? 'Just now' : Math.round(f.properties.age) + ' minutes ago'} · ${miles(kmTo(h, { lng: ll[0], lat: ll[1] }))} from ${esc(h.n)}</small></div></div><p>Seen from space by NOAA's GOES-19 weather satellite, which spots every flash across the Americas. If you can hear thunder, you're close enough to be struck: head indoors.</p>`); }
      }
      closeCard();
    });
    // a style reload (season change, night mode) drops custom layers; put ours back
    m.on('styledata', () => { if (S.on.planes && !m.getLayer(Planes.id)) try { m.addLayer(Planes); } catch (e) { } });
  }

  /* ---------- taps anywhere in the app ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-sky],[data-skysw],[data-skyspot],[data-skycam]'); if (!t) return;
    e.preventDefault(); e.stopPropagation();
    if (t.dataset.skysw) { const k = t.dataset.skysw, on = !S.on[k]; if (window.UX && UX.setLayer) UX.setLayer(k, on); else set(k, on); sync(); return; }
    if (t.dataset.skycam) return camView(t.dataset.skycam);
    if (t.dataset.skyspot) { const sp = SPOTS.find(x => x.id === t.dataset.skyspot); show('stars'); if (sp) setTimeout(() => fly([sp.lng, sp.lat], 11.5), 400); return; }
    const k = t.dataset.sky;
    if (k === 'open') { closeCard(); return openSheet(); }
    if (k === 'lightning') { show('lightning'); const ns = nearStrike(45); if (ns) { const s = strikes().filter(x => x[2] > Date.now() / 1000 - 45 * 60).sort((a, b) => kmTo(home(), { lng: a[0], lat: a[1] }) - kmTo(home(), { lng: b[0], lat: b[1] }))[0]; if (s) setTimeout(() => fly([s[0], s[1]], 9.5), 400); } return; }
    if (k === 'planes') { show('planes'); return; }
    if (k === 'quake') { const q = (S.quakes || []).find(x => x.id === t.dataset.id); show('quakes'); if (q) setTimeout(() => { fly([q.lng, q.lat], 9); setTimeout(() => quakeCard(q), 1200); }, 400); }
  }, true);
  // a tapped northern lights notification opens here
  function route() { if (decodeURIComponent(location.hash || '') === '#sky') { history.replaceState(null, '', location.pathname + location.search); const go = () => window.UX && UX.sheet ? (window.Social && Social.setView('today'), setTimeout(openSheet, 300)) : setTimeout(go, 500); go(); } }
  addEventListener('hashchange', route);

  /* ---------- start ---------- */
  const boot = setInterval(() => {
    const m = map(); if (!m || !window.UX) return;
    clearInterval(boot);
    hookMap(m);
    Object.keys(want).forEach(k => want[k] && set(k, true));
    setTimeout(route, 1500);
  }, 400);

  window.Sky = { today, open: openSheet, set, on: k => !!S.on[k], S, viewAt, tonight, nextShower };
})();
