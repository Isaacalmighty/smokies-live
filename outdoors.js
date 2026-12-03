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

  /* ---------- Dollywood: every ride, its wait or status, height rule, today's longest wait,
     shows with times, hours for the week, places to eat ---------- */
  const tfmt = iso => new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' });
  function dolly() {
    const d = S.d && S.d.dollywood; if (!d || !d.rides) return null;
    const fresh = Date.now() - Date.parse(d.t) < 45 * 60e3;
    const open = d.rides.filter(r => r.open), live = fresh && open.length > 0;
    const hours = (d.hours || []).filter(h => h.type === 'OPERATING' && h.open && h.close);
    const now = Date.now(), today = etDay();
    const todayH = hours.find(h => h.d === today);
    const next = hours.find(h => Date.parse(h.open) > now);
    return { d, live, open, hours, todayH, next, waits: [...open].sort((a, b) => (b.w || 0) - (a.w || 0)) };
  }
  function nextOpenText(x) {
    if (!x.next) return 'Hours not posted yet';
    const when = x.next.d === etDay() ? 'today' : x.next.d === addDays(etDay(), 1) ? 'tomorrow' : dayName(x.next.d);
    return `Opens ${when} at ${tfmt(x.next.open)}, until ${tfmt(x.next.close)}`;
  }
  const waitTag = w => (w = Math.max(0, Math.round(Number(w) || 0)), `<span class="odwait" style="--c:${w >= 45 ? '#e8775a' : w >= 20 ? '#f2c14e' : '#5fc27e'}">${w ? w + ' min' : 'Walk on'}</span>`);
  function statusTag(r, live) {
    if (r.open) return waitTag(r.w);
    const st = r.st === 'DOWN' ? 'Down for now' : r.st === 'REFURBISHMENT' ? 'Being worked on' : !r.st && !r.land ? 'No wait info' : live ? 'Not running' : 'Closed';
    return `<span class="odwait odoff">${st}</span>`;
  }
  function dollyCard(alwaysShow) {
    const x = dolly(); if (!x) return '';
    if (!x.live) return alwaysShow ? `<button class="odcard odcl" data-od="dolly"><div class="odhead"><span class="odic">🎢</span><div><b>Dollywood is closed now</b><small>${esc(nextOpenText(x))} · ${x.d.rides.length} rides, ${(x.d.food || []).length} places to eat</small></div><i class="odchev">›</i></div></button>` : '';
    const avg = Math.round(x.open.reduce((s, r) => s + (r.w || 0), 0) / x.open.length);
    const show = (x.d.shows || []).map(sh => ({ ...sh, t: sh.times.find(t => Date.parse(t) > Date.now()) })).filter(sh => sh.t).sort((a, b) => Date.parse(a.t) - Date.parse(b.t))[0];
    return `<button class="odcard odd" data-od="dolly"><div class="odhead"><span class="odic">🎢</span><div><b>Dollywood is open${x.todayH ? ' until ' + tfmt(x.todayH.close) : ''}</b><small>${x.open.length} of ${x.d.rides.length} rides running · average wait ${avg} min · ${ago(x.d.t)}</small></div><i class="odchev">›</i></div>
      ${trendSvg(x.d.trend)}
      <div class="odrides">${x.waits.slice(0, 5).map(r => `<div><span>${esc(clean(r.n))}</span>${waitTag(r.w)}</div>`).join('')}</div>
      ${show ? `<small class="odfine">🎭 Next show: ${esc(clean(show.n))} at ${tfmt(show.t)}</small>` : ''}
      <small class="odfine">Tap for every ride, shows, hours and food · Wait times ${esc(x.d.credit)}</small></button>`;
  }
  function trendSvg(tr) { // the park's average wait through today
    if (!tr || tr.length < 3) return '';
    const max = Math.max(10, ...tr.map(p => p[1])), W = 300, H = 40;
    const pts = tr.map((p, i) => `${(i / (tr.length - 1) * W).toFixed(1)},${(H - p[1] / max * (H - 4) - 2).toFixed(1)}`).join(' ');
    return `<svg class="odtrend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Average wait through the day, up to ${max} minutes"><polyline points="${pts}"/></svg>`;
  }
  function dollyDetail(x) {
    const lands = {};
    x.d.rides.forEach(r => (lands[r.land || 'Around the park'] = lands[r.land || 'Around the park'] || []).push(r));
    const order = Object.keys(lands).sort((a, b) => (a === 'Around the park') - (b === 'Around the park') || a.localeCompare(b));
    const rideRow = r => `<div class="odride"><span><b>${esc(clean(r.n))}</b><small>${[r.in ? `${Number(r.in)}" or taller` : '', r.max ? `longest wait today ${Number(r.max)} min` : ''].filter(Boolean).join(' · ') || '&nbsp;'}</small></span>${statusTag(r, x.live)}</div>`;
    const shows = (x.d.shows || []).filter(sh => sh.times && sh.times.length);
    const hrs = x.hours.slice(0, 7).map(h => `<div${h.d === etDay() ? ' class="on"' : ''}><span>${h.d === etDay() ? 'Today' : dayName(h.d)}</span><b>${tfmt(h.open)} to ${tfmt(h.close)}</b></div>`).join('');
    const c1 = /^https:\/\//.test(x.d.creditUrl || '') ? esc(x.d.creditUrl) : 'https://queue-times.com/';
    const c2 = /^https:\/\//.test(x.d.credit2Url || '') ? esc(x.d.credit2Url) : 'https://themeparks.wiki/';
    return `<div class="k">🎢 Dollywood · Pigeon Forge</div><h3>${x.live ? `Open${x.todayH ? ' until ' + tfmt(x.todayH.close) : ''}` : 'Closed now'}</h3>
      <p>${x.live ? `${x.open.length} of ${x.d.rides.length} rides running, average wait ${Math.round(x.open.reduce((s, r) => s + (r.w || 0), 0) / x.open.length)} min.` : esc(nextOpenText(x)) + '.'}</p>
      ${trendSvg(x.d.trend)}
      <div class="odtabs" role="tablist"><button data-odtab="rides" aria-pressed="true">Rides</button><button data-odtab="shows" aria-pressed="false">Shows${shows.length ? ' (' + shows.length + ')' : ''}</button><button data-odtab="hours" aria-pressed="false">Hours</button><button data-odtab="food" aria-pressed="false">Food</button></div>
      <div class="odpane" data-pane="rides">${order.map(l => `<div class="odland">${esc(l)}</div>${lands[l].sort((a, b) => (b.open - a.open) || (b.w || 0) - (a.w || 0) || a.n.localeCompare(b.n)).map(rideRow).join('')}`).join('')}</div>
      <div class="odpane" data-pane="shows" hidden>${shows.length ? shows.map(sh => `<div class="odride"><span><b>${esc(clean(sh.n))}</b><small>${sh.times.map(t => `<i class="${Date.parse(t) < Date.now() ? 'past' : ''}">${tfmt(t)}</i>`).join(' ')}</small></span></div>`).join('') : `<p class="odfine">No show times posted for today${x.live ? '' : ' yet. They appear on days the park is open'}.</p>`}</div>
      <div class="odpane odhours" data-pane="hours" hidden>${hrs || '<p class="odfine">Hours not posted yet.</p>'}</div>
      <div class="odpane odfood" data-pane="food" hidden>${(x.d.food || []).map(f => `<span>${esc(clean(f))}</span>`).join('') || '<p class="odfine">No list yet.</p>'}</div>
      <div class="m">Updated ${ago(x.d.t)}. Waits <a href="${c1}" target="_blank" rel="noopener">${esc(x.d.credit)}</a>; hours, shows and ride details from <a href="${c2}" target="_blank" rel="noopener">${esc(x.d.credit2 || 'ThemeParks.wiki')}</a>. Not connected to Dollywood.</div>
      <div class="acts"><button class="btn" data-odfly="dolly">See every ride on the map</button></div>`;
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
      c.addEventListener('click', e => {
        if (e.target.closest('.x')) return close();
        const t = e.target.closest('[data-odtab]'); if (!t) return;
        c.querySelectorAll('[data-odtab]').forEach(b => b.setAttribute('aria-pressed', b === t));
        c.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== t.dataset.odtab; });
      });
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
    } else if (k === 'dolly' || k.startsWith('dolly:')) {
      const x = dolly(); if (!x) return;
      if (k.startsWith('dolly:')) { // one ride or show from the map
        const [kind, i] = k.slice(6).split('.'), r = kind === 's' ? (x.d.shows || [])[+i] : x.d.rides[+i]; if (!r) return;
        h = kind === 's'
          ? `<div class="k">🎭 Show at Dollywood</div><h3>${esc(clean(r.n))}</h3><p>Today at ${r.times.map(tfmt).join(', ')}</p><div class="acts"><button class="btn" data-od="dolly">Everything at Dollywood</button></div>`
          : `<div class="k">🎢 Dollywood${r.land ? ' · ' + esc(r.land) : ''}</div><h3>${esc(clean(r.n))}</h3><div class="odone">${statusTag(r, x.live)}</div>
            <div class="odtable"><div><span>Wait now</span><b>${r.open ? (Number(r.w) ? Number(r.w) + ' min' : 'Walk on') : '—'}</b></div><div><span>Longest today</span><b>${r.max ? Number(r.max) + ' min' : '—'}</b></div><div><span>Must be</span><b>${r.in ? Number(r.in) + '" tall' : 'Any height'}</b></div></div>
            <div class="m">${r.t ? 'Updated ' + ago(r.t) + '. ' : ''}${esc(x.live ? '' : nextOpenText(x) + '.')}</div><div class="acts"><button class="btn" data-od="dolly">Every ride</button></div>`;
      } else h = dollyDetail(x);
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
    const x = S.layers.dolly ? dolly() : null;
    // one Dollywood pin from afar; close up, each ride is drawn by the map itself (no pins to move by hand)
    if (S.layers.dolly && !(x && map.getZoom() >= RIDE_ZOOM)) pts.push({ ...SPOTS.dolly[0], badge: 'Dollywood' });
    drawRides(map, S.layers.dolly ? x : null);
    pts.forEach((p, i) => {
      const el = document.createElement('button'); el.className = 'lmk odmk'; el.setAttribute('aria-label', p.n);
      el.innerHTML = `<div class="lmk-in" style="animation-delay:${(i % 30) * 30}ms"><span style="${p.col ? `border-color:${p.col}` : ''}"><em>${p.ic}</em></span>${p.badge != null ? `<i style="${p.col ? `background:${p.col};color:#14100a` : ''}">${esc(p.badge)}</i>` : ''}</div>`;
      el.onclick = e => { e.stopPropagation(); open(p.k); };
      S.markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map));
    });
  }
  const RIDE_ZOOM = 14.6, NAME_ZOOM = 16, RL = 'od-rides';
  const CHIP = { g: '#5fc27e', y: '#f2c14e', r: '#e8775a', off: '#9aa3a0', show: '#c99bf2' };
  function chipImages(map) { // rounded label backgrounds the map stretches around each ride's text
    const pr = 2, w = 24, h = 20;
    Object.entries(CHIP).forEach(([k, col]) => {
      const id = 'odchip-' + k; if (map.hasImage(id)) return;
      const c = document.createElement('canvas'); c.width = w * pr; c.height = h * pr;
      const g = c.getContext('2d'); g.scale(pr, pr);
      g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, 9); g.fillStyle = k === 'off' ? 'rgba(16,20,18,.74)' : 'rgba(16,20,18,.9)'; g.fill();
      g.lineWidth = 1.6; g.strokeStyle = col; g.stroke();
      map.addImage(id, g.getImageData(0, 0, w * pr, h * pr), { pixelRatio: pr, stretchX: [[10 * pr, 14 * pr]], stretchY: [[9 * pr, 11 * pr]], content: [7 * pr, 3 * pr, 17 * pr, 17 * pr] });
    });
  }
  function rideFeatures(x) {
    const f = [];
    x.d.rides.forEach((r, i) => {
      if (r.lng == null) return;
      const w = Number(r.w) || 0, k = !r.open ? 'off' : w >= 45 ? 'r' : w >= 20 ? 'y' : 'g';
      const tag = r.open ? (w ? w + ' min' : 'walk on') : r.st === 'DOWN' ? 'down' : !r.st && !r.land ? 'info' : 'closed';
      f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lng, r.lat] }, properties: { id: 'r.' + i, n: clean(r.n), tag, k, col: CHIP[k], pri: r.open ? 1000 - w : 2000 } });
    });
    (x.d.shows || []).forEach((sh, i) => {
      const t = (sh.times || []).find(t => Date.parse(t) > Date.now()); if (!t || sh.lng == null) return;
      f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [sh.lng, sh.lat] }, properties: { id: 's.' + i, n: 'Show: ' + clean(sh.n), tag: tfmt(t), k: 'show', col: CHIP.show, pri: 3000 } });
    });
    return { type: 'FeatureCollection', features: f };
  }
  let rideHooked = false;
  function drawRides(map, x) { // every ride at its real spot with its wait, drawn on the GPU like the place names
    if (!x) { if (map.getLayer(RL)) map.setLayoutProperty(RL, 'visibility', 'none'); return; }
    chipImages(map);
    const data = rideFeatures(x);
    if (map.getSource(RL)) map.getSource(RL).setData(data); else map.addSource(RL, { type: 'geojson', data });
    if (!map.getLayer(RL)) map.addLayer({
      id: RL, type: 'symbol', source: RL, minzoom: RIDE_ZOOM,
      layout: {
        'icon-image': ['concat', 'odchip-', ['get', 'k']], 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 7, 2, 7],
        'text-field': ['step', ['zoom'], ['format', ['get', 'tag'], { 'text-color': ['get', 'col'] }], NAME_ZOOM,
          ['format', ['get', 'n'], { 'text-color': '#f4efe4' }, '  ', {}, ['get', 'tag'], { 'text-color': ['get', 'col'] }]],
        'text-font': ['Noto'], 'text-size': ['interpolate', ['linear'], ['zoom'], RIDE_ZOOM, 10.5, 17, 12], 'text-max-width': 14,
        'symbol-sort-key': ['get', 'pri'], 'text-padding': 1, 'icon-padding': 1,
        'text-allow-overlap': false, 'icon-allow-overlap': false, 'text-optional': false, 'text-pitch-alignment': 'viewport',
        'text-letter-spacing': 0.02,
      },
      paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], RIDE_ZOOM, 0, RIDE_ZOOM + 0.3, 1], 'text-opacity': ['interpolate', ['linear'], ['zoom'], RIDE_ZOOM, 0, RIDE_ZOOM + 0.3, 1] },
    });
    else map.setLayoutProperty(RL, 'visibility', 'visible');
    if (!rideHooked) {
      rideHooked = true;
      map.on('click', RL, e => { const f = e.features && e.features[0]; if (!f) return; const id = f.properties.id; setTimeout(() => { const pc = document.getElementById('card'); if (pc) pc.hidden = true; open('dolly:' + id); }, 0); }); // after the map's own tap handlers, so the ride card wins
      map.on('mouseenter', RL, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', RL, () => { map.getCanvas().style.cursor = ''; });
      // a season or night change reloads the map style, which drops added layers: put the rides back
      map.on('styledata', () => { if (S.layers.dolly && !map.getLayer(RL)) setTimeout(() => { if (S.layers.dolly && !map.getLayer(RL)) { const d = dolly(); if (d) drawRides(map, d); } }, 0); });
    }
  }
  let zoomHooked = false, wasClose = null;
  function hookZoom() { // swap the one park pin for the rides (and back) as you zoom
    const map = window.__smokies && window.__smokies.map; if (!map || zoomHooked) return; zoomHooked = true;
    map.on('zoomend', () => { if (!S.layers.dolly) return; const close = map.getZoom() >= RIDE_ZOOM; if (close !== wasClose) { wasClose = close; drawMarkers(); } });
  }
  function setLayer(k, on) {
    if (k === 'dolly' && on) hookZoom();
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
    if (k === 'ff') c = SPOTS.ff[0]; else if (k === 'bloom') c = { lng: -83.49, lat: 35.66, z: 11 }; else if (k === 'dolly') c = { lng: -83.5323, lat: 35.7953, z: innerWidth < 700 ? 15.3 : 15.9 };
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
