/* Outdoors: synchronous fireflies, spring wildflowers, a fishing score for the
   mountain streams, and Dollywood ride waits.
   The numbers come from one small file (live/outdoors.json, about 8 KB) that the
   10-minute feed job writes (scripts/fetch_outdoors.py). Nothing downloads until
   Today shows one of these cards or one of the map switches is turned on.
   Today asks for the cards with Outdoors.todayHTML(part); the "Show on map" sheet
   turns layers on and off with Outdoors.setLayer(k, on). */
(() => {
  'use strict';
  const FEED = 'https://raw.githubusercontent.com/Isaacalmighty/smokies-live/feeds/live/outdoors.json';
  const TZ = 'America/New_York';
  const KEY = 'sl-outdoors';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { d: null, t: 0, loading: null, layers: { fish: false, bloom: false, dolly: false }, markers: [], timer: null };
  try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && c.d) { S.d = c.d; S.t = c.t; } } catch (e) { }

  /* ---------- data ---------- */
  function load(force) {
    if (S.loading) return S.loading;
    if (!force && S.d && Date.now() - S.t < 4 * 60e3) return Promise.resolve(S.d);
    S.loading = fetch(FEED + '?t=' + Math.floor(Date.now() / 120e3), { cache: 'no-store' })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(d => { S.d = d; S.t = Date.now(); try { localStorage.setItem(KEY, JSON.stringify({ t: S.t, d })); } catch (e) { } redraw(); return d; })
      .catch(e => { console.warn('[outdoors]', e); return S.d; })
      .finally(() => { S.loading = null; });
    return S.loading;
  }
  function keepFresh() { // only while something on screen uses it
    clearInterval(S.timer);
    S.timer = setInterval(() => { if (document.visibilityState === 'visible' && (anyLayer() || document.body.dataset.view === 'today')) load(); }, 5 * 60e3);
  }
  const anyLayer = () => Object.values(S.layers).some(Boolean);
  function redraw() {
    drawMarkers();
    const c = document.getElementById('odcard'); if (c && !c.hidden && c.dataset.k) open(c.dataset.k, true);
    if (document.body.dataset.view === 'today' && window.UX && UX.render) UX.render('today', document.getElementById('sv-today'));
  }

  /* ---------- dates ---------- */
  const etDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ });
  const daysTo = iso => Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse(etDay() + 'T12:00:00Z')) / 864e5);
  const md = iso => iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '';
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60e3); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' hr ago'; };
  const clean = s => String(s || '').replace(/\s*[®™]/g, '').trim();

  /* ---------- fireflies + wildflowers ---------- */
  function fireflyState() {
    const f = S.d && S.d.fireflies; if (!f || !f.peak) return null;
    const start = f.start || f.usual_start, peak = f.peak || f.usual_peak, end = addDays(peak, 7);
    const toStart = daysTo(start), toPeak = daysTo(peak), toEnd = daysTo(end);
    let phase = toStart > 0 ? 'before' : toEnd >= 0 ? 'on' : 'after';
    return { f, start, peak, end, toStart, toPeak, toEnd, phase, pct: Math.max(0, Math.min(1, (f.gdd || 0) / f.need_peak)) };
  }
  function fireflyCard(compact) {
    const s = fireflyState(); if (!s) return '';
    const { f } = s, firm = f.peak_firm ? 'Forecast' : 'Estimate';
    let big, line;
    if (s.phase === 'before') { big = `<b class="odbig">${s.toPeak}</b><span class="odunit">day${s.toPeak === 1 ? '' : 's'}</span>`; line = `to the peak at Elkmont, about <b>${md(s.peak)}</b>. First flashes about ${md(s.start)}.`; }
    else if (s.phase === 'on') { big = '<b class="odbig">Now</b>'; line = s.toPeak > 0 ? `The fireflies are out at Elkmont. Peak about <b>${md(s.peak)}</b>.` : `Peak nights at Elkmont, through about ${md(s.end)}.`; }
    else { big = '<b class="odbig">✓</b>'; line = `This year's display is over. Next year's count starts March 1.`; }
    const bar = f.counting && s.phase === 'before' ? `<div class="odbar" role="img" aria-label="${Math.round(s.pct * 100)}% of the warmth they need"><i style="width:${(s.pct * 100).toFixed(1)}%"></i><em style="left:${(f.need_start / f.need_peak * 100).toFixed(1)}%"></em></div><small class="odfine">${Math.round(f.gdd)} of ${f.need_peak} warm degree-days since March 1</small>`
      : !f.counting ? `<small class="odfine">The warm-weather count starts March 1. Until then this is the usual date from the last ${f.past.length} years.</small>` : '';
    return `<button class="odcard odff" data-od="ff"><span class="odglow" aria-hidden="true">${'<i></i>'.repeat(7)}</span>
      <div class="odhead"><span class="odic">✨</span><div><b>Synchronous fireflies</b><small>${firm} · Elkmont</small></div></div>
      <div class="odcount">${big}<p>${line}</p></div>${compact ? '' : bar}</button>`;
  }
  function bloomCard() {
    const b = S.d && S.d.blooms; if (!b || !b.usual_start) return '';
    const started = b.started, first = started || b.usual_start, peak = started ? addDays(started, 35) : b.usual_peak;
    const toFirst = daysTo(first), toPeak = daysTo(peak);
    const now = b.soil_week != null ? `Cove soil is ${Math.round(b.soil_week)}°F this week; the first blooms wait for about ${b.need}°F.` : '';
    let line;
    if (toFirst > 0) line = `First spring wildflowers in about <b>${toFirst} day${toFirst === 1 ? '' : 's'}</b> (${md(first)}), trillium peak about ${md(peak)}.`;
    else if (toPeak >= -14) line = toPeak > 0 ? `Early wildflowers are opening in the low coves. Trillium peak about <b>${md(peak)}</b>.` : 'Peak wildflower time in the coves. Higher trails bloom into May.';
    else line = 'Spring ephemerals are done for now. Summer flowers and rhododendron take over on the high trails.';
    return `<button class="odcard odbl" data-od="bloom"><div class="odhead"><span class="odic">🌸</span><div><b>Spring wildflowers</b><small>${started ? 'This spring' : 'Estimate'} · from soil warmth</small></div></div><p>${line}</p>${toFirst > 0 && now ? `<small class="odfine">${esc(now)}</small>` : ''}</button>`;
  }

  /* ---------- fishing ---------- */
  const fishList = () => ((S.d && S.d.fishing && S.d.fishing.items) || []).filter(x => x.score != null);
  const scoreColor = n => n >= 8 ? '#5fc27e' : n >= 6 ? '#b7d35a' : n >= 4 ? '#f2c14e' : '#e8775a';
  const scoreWord = n => n >= 8 ? 'Great' : n >= 6 ? 'Good' : n >= 4 ? 'Fair' : 'Poor';
  const flowWord = x => x.ratio == null ? (x.rise > 1.3 ? 'rising fast' : 'flow normal for here unknown') : x.ratio > 2.5 ? 'high and muddy' : x.ratio > 1.6 ? 'running high' : x.ratio < 0.45 ? 'very low' : x.ratio < 0.7 ? 'a little low' : 'normal flow';
  function ring(n) { n = Math.max(0, Math.min(10, Math.round(Number(n) || 0))); const c = 2 * Math.PI * 15, p = Math.max(0.04, n / 10); return `<span class="odring" style="--c:${scoreColor(n)}"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" style="stroke-dasharray:${(c * p).toFixed(1)} ${c.toFixed(1)}"/></svg><b>${n}</b></span>`; }
  function fishRow(x, i) {
    return `<button class="odfish" data-od="fish:${esc(x.id)}" style="animation-delay:${i * 60}ms">${ring(x.score)}<span class="t"><b>${esc(x.name)}</b><small>${x.tempF != null ? `${x.tempFrom ? 'about ' : ''}${Math.round(x.tempF)}°F water · ` : ''}${esc(flowWord(x))}</small></span><i>${scoreWord(x.score)}</i></button>`;
  }
  function fishCard(n = 3) {
    const L = fishList(); if (!L.length) return '';
    const top = [...L].sort((a, b) => b.score - a.score).slice(0, n);
    const best = top[0];
    return `<div class="odfishes">${top.map(fishRow).join('')}</div><button class="uxlink odmore" data-od="fishall">${best.score >= 6 ? 'All streams' : 'All streams and tips'} ›</button>`;
  }

  /* ---------- Dollywood ---------- */
  function dolly() {
    const d = S.d && S.d.dollywood; if (!d || !d.rides) return null;
    const fresh = Date.now() - Date.parse(d.t) < 45 * 60e3;
    const open = d.rides.filter(r => r.open), live = fresh && open.length > 0;
    return { d, live, open, waits: [...open].sort((a, b) => (b.w || 0) - (a.w || 0)) };
  }
  const waitTag = w => (w = Math.max(0, Math.round(Number(w) || 0)), `<span class="odwait" style="--c:${w >= 45 ? '#e8775a' : w >= 20 ? '#f2c14e' : '#5fc27e'}">${w ? w + ' min' : 'Walk on'}</span>`);
  function dollyCard(alwaysShow) {
    const x = dolly(); if (!x) return '';
    if (!x.live) return alwaysShow ? `<button class="odcard odcl" data-od="dolly"><div class="odhead"><span class="odic">🎢</span><div><b>Dollywood</b><small>Closed right now · waits show when the park opens</small></div></div></button>` : '';
    const avg = Math.round(x.open.reduce((s, r) => s + (r.w || 0), 0) / x.open.length);
    return `<button class="odcard odd" data-od="dolly"><div class="odhead"><span class="odic">🎢</span><div><b>Dollywood is open</b><small>${x.open.length} rides running · average wait ${avg} min · ${ago(x.d.t)}</small></div></div>
      <div class="odrides">${x.waits.slice(0, 4).map(r => `<div><span>${esc(clean(r.n))}</span>${waitTag(r.w)}</div>`).join('')}</div>
      <small class="odfine">Wait times ${esc(x.d.credit)}</small></button>`;
  }

  /* ---------- for the Today page ---------- */
  function todayHTML(part) {
    if (!S.d || Date.now() - S.t > 10 * 60e3) { load(); keepFresh(); }
    if (!S.d) return '';
    try {
      if (part === 'fireflies') return fireflyCard(false) + bloomCard();
      if (part === 'fishing') return fishCard(3);
      if (part === 'dolly') return dollyCard(false);
      if (part === 'dolly-any') return dollyCard(true);
    } catch (e) { console.warn('[outdoors] today', part, e); }
    return '';
  }

  /* ---------- the detail card ---------- */
  function cardEl() {
    let c = document.getElementById('odcard');
    if (!c) {
      c = document.createElement('div'); c.id = 'odcard'; c.className = 'panel'; c.hidden = true; c.setAttribute('role', 'dialog');
      document.body.appendChild(c);
      c.addEventListener('click', e => { if (e.target.closest('.x')) close(); });
    }
    return c;
  }
  function close() { const c = document.getElementById('odcard'); if (!c || c.hidden) return; c.classList.remove('in'); c.classList.add('out'); setTimeout(() => { c.hidden = true; c.classList.remove('out'); c.dataset.k = ''; }, 240); }
  function open(k, quiet) {
    const c = cardEl(); let h = '';
    if (k === 'ff') {
      const s = fireflyState(); if (!s) return;
      h = `<div class="k">✨ Synchronous fireflies · Elkmont</div><h3>${s.phase === 'on' ? 'Out now' : `Peak about ${md(s.peak)}`}</h3>
        <p>Thousands of fireflies at Elkmont flash together in waves for about two weeks each spring. They come out when the ground has stored enough warmth since March 1, so we count that warmth from Elkmont's weather and fill in the rest with the forecast and the last few years.</p>
        <div class="odtable"><div><span>First flashes</span><b>${md(s.start)}</b></div><div><span>Peak nights</span><b>${md(addDays(s.peak, -3))} to ${md(addDays(s.peak, 3))}</b></div><div><span>Usual peak</span><b>${md(s.f.usual_peak)}</b></div></div>
        <div class="odpast">${s.f.past.map(p => `<span>${esc(p.year)}<b>${md(p.peak)}</b></span>`).join('')}</div>
        <div class="tip">Seeing them at Elkmont takes a parking pass from the Park Service's lottery on Recreation.gov, usually held in late April. Red light only, stay on the trail, and no flash photos.</div>
        <div class="m">Model: Faust and Weston (2009), 15 years of Elkmont records. Weather: Open-Meteo. ${s.f.peak_firm ? 'The date is inside the 16-day forecast.' : 'An estimate: it firms up as spring goes on.'}</div>
        <div class="acts"><button class="btn" data-odfly="ff">See Elkmont on the map</button></div>`;
    } else if (k === 'bloom') {
      const b = S.d.blooms;
      h = `<div class="k">🌸 Spring wildflowers</div><h3>${b.started ? `Started ${md(b.started)}` : `First blooms about ${md(b.usual_start)}`}</h3>
        <p>Hepatica and bloodroot open first, as soon as the soil in the low coves warms. Trillium, trout lily and spring beauty peak about five weeks later, and the flowers climb the mountains into May.</p>
        <div class="odtable"><div><span>Cove soil this week</span><b>${b.soil_week != null ? Math.round(b.soil_week) + '°F' : '—'}</b></div><div><span>First blooms</span><b>${md(b.started || b.usual_start)}</b></div><div><span>Trillium peak</span><b>${md(b.started ? addDays(b.started, 35) : b.usual_peak)}</b></div></div>
        <div class="tip">Best low trails: Porters Creek, Little River at Elkmont, and the Cove Hardwood loop at Chimneys. Please stay on the path; they're easy to step on.</div>
        <div class="m">Soil warmth from Open-Meteo at Greenbrier. An estimate from the last ${b.past.length} springs.</div>
        <div class="acts"><button class="btn" data-odfly="bloom">Wildflower trails on the map</button></div>`;
    } else if (k === 'fishall' || k.startsWith('fish:')) {
      const L = fishList(), one = k.startsWith('fish:') && L.find(x => x.id === k.slice(5));
      if (one) {
        h = `<div class="k">🎣 Fishing · ${esc(one.kind)}</div><h3>${esc(one.name)}</h3><div class="odone">${ring(one.score)}<div><b>${scoreWord(one.score)} fishing</b><small>${esc((one.why || []).join(', '))}</small></div></div>
          <div class="odtable"><div><span>Water</span><b>${one.tempF != null ? Math.round(one.tempF) + '°F' : '—'}</b></div><div><span>Flow</span><b>${Math.round(one.cfs).toLocaleString()} cfs</b></div><div><span>Usual today</span><b>${one.median ? Math.round(one.median).toLocaleString() + ' cfs' : '—'}</b></div></div>
          ${one.tempFrom ? `<div class="m">This gauge has no thermometer; water temperature is from ${esc(one.tempFrom)}.</div>` : ''}
          <div class="tip">${tip(one)}</div><div class="m">USGS gauge ${esc(one.id)} · ${one.t ? ago(one.t) : ''}. A Tennessee or North Carolina fishing license is needed; in the park, single hook artificial lures only.</div>
          <div class="acts"><button class="btn" data-odfly="${esc(k)}">Show on the map</button><button class="btn ghost" data-od="fishall">All streams</button></div>`;
      } else {
        h = `<div class="k">🎣 Fishing right now</div><h3>Stream by stream</h3><p>A 0 to 10 score from live water temperature and how full each stream is compared to normal for today.</p>
          <div class="odfishes">${[...L].sort((a, b) => b.score - a.score).map(fishRow).join('')}</div>
          <div class="m">From USGS stream gauges, every 20 minutes.</div><div class="acts"><button class="btn" data-odfly="fish">Show streams on the map</button></div>`;
      }
    } else if (k === 'dolly') {
      const x = dolly(); if (!x) return;
      const lands = {}; x.d.rides.forEach(r => (lands[r.land || 'Rides'] = lands[r.land || 'Rides'] || []).push(r));
      h = `<div class="k">🎢 Dollywood · Pigeon Forge</div><h3>${x.live ? 'Ride waits right now' : 'Closed right now'}</h3>
        ${x.live ? `<div class="odwaits">${x.waits.map(r => `<div><span>${esc(clean(r.n))}<small>${esc(r.land)}</small></span>${waitTag(r.w)}</div>`).join('')}</div>` : '<p>Waits show here while the park is open.</p>'}
        ${x.d.rides.some(r => !r.open) && x.live ? `<p class="odfine">Not running now: ${x.d.rides.filter(r => !r.open).map(r => esc(clean(r.n))).join(', ')}</p>` : ''}
        <div class="m">Updated ${ago(x.d.t)}. <a href="${/^https:\/\//.test(x.d.creditUrl || '') ? esc(x.d.creditUrl) : 'https://queue-times.com/'}" target="_blank" rel="noopener">${esc(x.d.credit)}</a>. Not connected to Dollywood.</div>
        <div class="acts"><button class="btn" data-odfly="dolly">Show on the map</button></div>`;
    }
    if (!h) return;
    c.innerHTML = `<button class="x" aria-label="Close">✕</button>${h}`; c.dataset.k = k;
    if (!quiet || c.hidden) { c.hidden = false; c.classList.remove('in', 'out'); void c.offsetWidth; c.classList.add('in'); }
  }
  function tip(x) {
    const t = x.tempF;
    if (x.score <= 2 && x.ratio > 2.5) return 'Muddy water: wait a day or two after the rain, or try a smaller stream up high that clears faster.';
    if (t != null && t > 68) return 'Warm water is hard on trout. Fish at dawn, land them quickly, or head to higher, shadier water.';
    if (t != null && t < 45) return 'Cold water: trout hold deep and slow. Try nymphs bounced along the bottom in the warmest part of the afternoon.';
    if (x.ratio != null && x.ratio < 0.6) return 'Low, clear water: keep low, wear dull colors and use long, light line.';
    return 'Good conditions. Mornings and evenings are best, and the riffles at the head of pools hold fish.';
  }

  /* ---------- the map ---------- */
  const SPOTS = {
    ff: [{ k: 'ff', lng: -83.5805, lat: 35.6538, ic: '✨', n: 'Elkmont fireflies' }],
    bloom: [
      { k: 'bloom', lng: -83.3897, lat: 35.6814, ic: '🌸', n: 'Porters Creek' },
      { k: 'bloom', lng: -83.5795, lat: 35.6560, ic: '🌸', n: 'Little River Trail' },
      { k: 'bloom', lng: -83.4936, lat: 35.6363, ic: '🌸', n: 'Cove Hardwood Trail' },
    ],
    dolly: [{ k: 'dolly', lng: -83.5306, lat: 35.7954, ic: '🎢', n: 'Dollywood' }],
  };
  function drawMarkers() {
    S.markers.forEach(m => m.remove()); S.markers = [];
    const map = window.__smokies && window.__smokies.map;
    if (!map || typeof maplibregl === 'undefined' || !S.d) return;
    const pts = [];
    if (S.layers.bloom) pts.push(...SPOTS.ff, ...SPOTS.bloom);
    if (S.layers.fish) fishList().forEach(x => pts.push({ k: 'fish:' + x.id, lng: x.lng, lat: x.lat, ic: '🎣', n: x.name, badge: x.score, col: scoreColor(x.score) }));
    if (S.layers.dolly) { const x = dolly(); pts.push({ ...SPOTS.dolly[0], badge: x && x.live ? (x.waits[0].w ? 'up to ' + x.waits[0].w + ' min' : 'walk on') : 'closed' }); }
    pts.forEach((p, i) => {
      const el = document.createElement('button'); el.className = 'lmk odmk'; el.setAttribute('aria-label', p.n);
      el.innerHTML = `<div class="lmk-in" style="animation-delay:${(i % 30) * 30}ms"><span style="${p.col ? `border-color:${p.col}` : ''}"><em>${p.ic}</em></span>${p.badge != null ? `<i style="${p.col ? `background:${p.col};color:#14100a` : ''}">${esc(p.badge)}</i>` : ''}</div>`;
      el.onclick = e => { e.stopPropagation(); open(p.k); };
      S.markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map));
    });
  }
  function setLayer(k, on) {
    if (!(k in S.layers)) return;
    S.layers[k] = !!on;
    if (on) { load().then(drawMarkers); keepFresh(); } else drawMarkers();
  }
  function flyTo(k) {
    const map = window.__smokies && window.__smokies.map; if (!map) return;
    const L = k === 'ff' ? 'bloom' : k === 'bloom' ? 'bloom' : k.startsWith('fish') ? 'fish' : 'dolly';
    if (window.UX && UX.setLayer) UX.setLayer(L, true); else setLayer(L, true);
    if (window.Social && Social.setView && document.body.dataset.view !== 'map') Social.setView('map');
    let c;
    if (k === 'ff') c = SPOTS.ff[0]; else if (k === 'bloom') c = { lng: -83.49, lat: 35.66, z: 11 }; else if (k === 'dolly') c = SPOTS.dolly[0];
    else if (k.startsWith('fish:')) c = fishList().find(x => x.id === k.slice(5)); else c = { lng: -83.5, lat: 35.62, z: 9.4 };
    close();
    if (c) setTimeout(() => map.flyTo({ center: [c.lng, c.lat], zoom: c.z || 13.2, pitch: 55, duration: 2600, essential: true }), 300);
  }

  document.addEventListener('click', e => {
    const f = e.target.closest('[data-odfly]'); if (f) { e.preventDefault(); flyTo(f.dataset.odfly); return; }
    const b = e.target.closest('[data-od]'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); open(b.dataset.od);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  window.Outdoors = { S, load, todayHTML, setLayer, on: k => !!S.layers[k], open, close };
})();
