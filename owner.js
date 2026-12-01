/* =====================================================================
   OWNER DASHBOARD: how the app is doing and what it costs to run.
   - Only moderators see the button (Profile > More > Safety) and the page;
     the database decides who (supabase/50_owner_1..4.sql, owner_report()).
   - Everything is a count or a size: no names, posts, photos or messages.
   - Also adds 1 to a daily visit count when the app opens (once a day per
     phone, once a day per account) so the page can show who uses it.
   ===================================================================== */
const Owner = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'America/New_York';
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const C = () => window.Social && Social.Cloud;
  const sb = () => C() && C().sb;
  const me = () => C() && C().user;
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };
  const FEEDS = 'https://raw.githubusercontent.com/Isaacalmighty/smokies-live/feeds/live/status.json';
  const USAGE = 'https://supabase.com/dashboard/org/_/usage';

  /* ---------- the daily count ---------- */
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  function mode() {
    if (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) return 'phone';
    if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return 'app';
    return 'web';
  }
  async function ping() {
    const c = C(); if (!c || !c.on || !sb()) return;
    const key = today() + '|' + (me() ? me().id : 'anon');
    if (store.get('sl-ping') === key) return;
    let town = ''; try { town = (JSON.parse(store.get('sl-home') || 'null') || {}).n || ''; } catch (e) { }
    const { error } = await sb().rpc('owner_ping', { p_mode: mode(), p_town: town });
    if (!error || /function|schema|does not exist/i.test(error.message || '')) store.set('sl-ping', key); // not set up yet: try tomorrow
  }
  setTimeout(ping, 8000);
  setInterval(ping, 120000); // cheap: only reaches the server once a day, or right after signing in
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ping(); });

  /* ---------- formatting ---------- */
  const num = n => (+n || 0).toLocaleString('en-US');
  const mb = b => { b = +b || 0; return b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : b >= 1048576 ? Math.round(b / 1048576) + ' MB' : Math.max(0, Math.round(b / 1024)) + ' KB'; };
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  function ago(t) {
    if (!t) return 'never';
    const m = Math.round((Date.now() - new Date(t)) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60); if (h < 36) return h + (h === 1 ? ' hour ago' : ' hours ago');
    return Math.round(h / 24) + ' days ago';
  }
  const sum = (a, k) => (a || []).reduce((s, x) => s + (+(k ? x[k] : x) || 0), 0);

  /* ---------- charts: thin bars, tap a day to read it ---------- */
  // series: [{ key, label, color }]; rows: [{ d, [key]: n }]
  function bars(rows, series, unit) {
    const W = 300, H = 96, n = rows.length, gap = 2, bw = (W - gap * (n - 1)) / n;
    const max = Math.max(1, ...rows.map(r => series.reduce((s, x) => s + (+r[x.key] || 0), 0)));
    let marks = '', hits = '';
    rows.forEach((r, i) => {
      const x = i * (bw + gap); let y = H;
      series.forEach((s, j) => {
        const v = +r[s.key] || 0; if (!v) return;
        const h = Math.max(1.5, v / max * (H - 4)), top = j === series.length - 1 || !series.slice(j + 1).some(t => +r[t.key]);
        y -= h;
        marks += top ? `<path d="M${x},${y + h}V${y + 2}q0,-2 2,-2h${bw - 4}q2,0 2,2V${y + h}Z" fill="${s.color}"/>` : `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="${s.color}"/>`;
        y -= j < series.length - 1 ? 1 : 0; // surface gap between stacked pieces
      });
      hits += `<rect class="ow-hit" data-i="${i}" x="${x - gap / 2}" y="0" width="${bw + gap}" height="${H}" fill="transparent"/>`;
    });
    const read = i => { const r = rows[i]; return `<b>${day(r.d)}</b> ` + series.map(s => `<span><i style="background:${s.color}"></i>${num(r[s.key])} ${esc(s.label)}</span>`).join(' '); };
    const last = n - 1;
    return `<div class="ow-chart" data-rows='${esc(JSON.stringify(rows))}' data-series='${esc(JSON.stringify(series))}'>
      <div class="ow-read" aria-live="polite">${read(last)}</div>
      <svg viewBox="0 0 ${W} ${H + 1}" preserveAspectRatio="none" role="img" aria-label="${esc(unit)} per day, last ${n} days">
        <line x1="0" x2="${W}" y1="${H + .5}" y2="${H + .5}" class="ow-base"/>${marks}${hits}</svg>
      <div class="ow-axis"><span>${day(rows[0].d)}</span><span>max ${num(max)} a day</span><span>Today</span></div>
      ${series.length > 1 ? `<div class="ow-legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>` : ''}
    </div>`;
  }
  function wireCharts(root) {
    root.querySelectorAll('.ow-chart').forEach(ch => {
      const rows = JSON.parse(ch.dataset.rows), series = JSON.parse(ch.dataset.series), out = ch.querySelector('.ow-read');
      const show = i => { const r = rows[i]; out.innerHTML = `<b>${day(r.d)}</b> ` + series.map(s => `<span><i style="background:${s.color}"></i>${num(r[s.key])} ${esc(s.label)}</span>`).join(' ');
        ch.querySelectorAll('.ow-hit').forEach(h => h.classList.toggle('on', +h.dataset.i === i)); };
      ch.querySelectorAll('.ow-hit').forEach(h => { h.addEventListener('pointerenter', () => show(+h.dataset.i)); h.addEventListener('pointerdown', () => show(+h.dataset.i)); });
    });
  }
  const soonDays = note => { const m = /full in about (\d+) days/.exec(note || ''); return m ? +m[1] : Infinity; };
  function meter(label, used, limit, note) {
    const p = limit ? used / limit : 0, pct = Math.min(100, Math.round(p * 100));
    const st = p >= .9 ? ['bad', '⛔', 'Almost full'] : p >= .7 || soonDays(note) < 60 ? ['warn', '⚠️', p >= .7 ? 'Getting full' : 'Filling fast'] : ['good', '✓', 'Plenty of room'];
    return `<div class="ow-meter ${st[0]}"><div class="ow-mh"><b>${esc(label)}</b><span>${mb(used)} of ${mb(limit)}</span></div>
      <div class="ow-bar"><i style="width:${Math.max(pct, 1)}%"></i></div>
      <div class="ow-mf"><span class="ow-st">${st[1]} ${st[2]} · ${pct}%</span>${note ? `<small>${esc(note)}</small>` : ''}</div></div>`;
  }
  // days until full, from the daily snapshots (needs a week of them)
  function runway(hist, key, limit) {
    const h = (hist || []).filter(x => x[key] != null); if (h.length < 7) return '';
    const a = h[Math.max(0, h.length - 30)], b = h[h.length - 1];
    const days = (new Date(b.d) - new Date(a.d)) / 864e5, grow = (b[key] - a[key]) / Math.max(1, days);
    if (grow <= 0) return 'Not growing right now';
    const left = Math.round((limit - b[key]) / grow);
    return left > 730 ? 'At this pace, years of room' : left <= 0 ? 'Full' : `At this pace, full in about ${left} days`;
  }

  /* ---------- background jobs, in plain words ---------- */
  const JOBS = {
    'smokies-feeds': ['Live map feeds (fires, roads, rivers)', 15], 'smokies-news': ['News collector', 10],
    'smokies-photo-check': ['Photo and video check', 5], 'smokies-owner-tidy': ['Hourly clean-up (stories, news, sightings, snaps)', 90],
    'smokies-alert-tidy': ['Old alerts and reports clean-up', 90], 'smokies-weather-push': ['Weather warning notifications', 10],
    'smokies-tidy': ['Old notifications clean-up', 1500], 'smokies-snaps': ['Unopened snaps expire', 1500],
    'smokies-locations': ['Family locations expire', 30], 'smokies-good-morning': ['8 AM roundup', 1500],
    'smokies-event-reminders': ['Event reminders', 1500], 'deals-cleanup': ['Old deals clean-up', 1500],
    'smokies-join-tries': ['Invite-code guard reset', 1500], 'smokies-feed-signals-cleanup': ['For You data clean-up', 1500],
  };
  const MUST = ['smokies-feeds', 'smokies-news', 'smokies-photo-check', 'smokies-owner-tidy', 'smokies-alert-tidy'];
  function jobRows(r) {
    const jobs = r.jobs || [], have = new Set(jobs.map(j => j.name)), issues = [];
    const rows = jobs.map(j => {
      const [label, every] = JOBS[j.name] || [j.name, 1500];
      const late = j.last_at && (Date.now() - new Date(j.last_at)) / 60000 > every * 2;
      const bad = !j.active || (j.last_at && !j.last_ok) || late;
      const why = !j.active ? 'Turned off' : !j.last_at ? 'Has not run yet' : !j.last_ok ? 'Last run failed' + (j.last_note ? ': ' + j.last_note : '') : late ? 'Running late' : '';
      if (bad) issues.push(`${label}: ${why.toLowerCase()}`);
      return { label, bad, why, line: `${j.last_at ? 'Ran ' + ago(j.last_at) : 'Waiting for first run'}${j.fails_24h ? ` · ${j.fails_24h} of ${j.runs_24h} failed today` : ''}` };
    });
    if (r.jobs) MUST.filter(m => !have.has(m)).forEach(m => { const label = JOBS[m][0]; issues.push(`${label}: not set up`); rows.push({ label, bad: true, why: 'Not set up', line: 'This job is missing from the database' }); });
    rows.sort((a, b) => b.bad - a.bad);
    return { rows, issues };
  }
  const dot = (bad, warn) => `<span class="ow-dot ${bad ? 'bad' : warn ? 'warn' : 'good'}" aria-hidden="true">${bad ? '!' : warn ? '•' : '✓'}</span>`;

  /* ---------- the page ---------- */
  let view;
  async function open() {
    const st = window.Safety ? await Safety.status(true) : null;
    if (!st || !st.mod) return toast('Only the owner can open this');
    view = $('#ownerView'); if (!view) { view = document.createElement('div'); view.id = 'ownerView'; document.body.appendChild(view); }
    view.hidden = false; view.classList.remove('out');
    view.innerHTML = `<header class="sf-top"><button class="uxback" data-close aria-label="Back">‹</button><b>Owner dashboard</b><button class="ow-ref" data-ref aria-label="Refresh">↻</button></header>
      <div class="ow-body"><div class="ow-load"><span></span><span></span><span></span></div></div>`;
    view.querySelector('[data-close]').onclick = close;
    view.querySelector('[data-ref]').onclick = () => fill();
    fill();
  }
  function close() { if (!view) return; view.classList.add('out'); setTimeout(() => { view.hidden = true; view.innerHTML = ''; }, 260); }

  async function fill() {
    const body = view && view.querySelector('.ow-body'); if (!body) return;
    const [rep, feeds, site] = await Promise.all([
      sb().rpc('owner_report'),
      fetch(FEEDS + '?t=' + Date.now()).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch('https://api.github.com/repos/Isaacalmighty/smokies-live').then(r => r.ok ? r.json() : null).catch(() => null),
    ]);
    if (rep.error) {
      const notYet = /function|schema|does not exist/i.test(rep.error.message || '');
      body.innerHTML = `<div class="sf-empty"><div class="sf-big">🛠️</div><b>${notYet ? 'One database update to go' : 'Could not load'}</b><p class="sf-sub">${notYet ? 'Run supabase/50_owner_1 to 4 in the Supabase SQL Editor, then come back.' : esc(rep.error.message)}</p></div>`;
      return;
    }
    const r = rep.data, P = r.people || {}, days = P.days || [], S = r.space || {}, O = r.overdue || {};
    const files = sum(S.buckets, 'bytes'), fileCount = sum(S.buckets, 'files');
    const { rows: jobs, issues } = jobRows(r);

    // the feeds Action, read from its own status file
    const feedAge = feeds && feeds.updated ? (Date.now() - new Date(feeds.updated)) / 60000 : null;
    const feedFails = feeds ? Object.entries(feeds.sources || {}).filter(([k, v]) => !k.startsWith('probe:') && v && v.ok === false).map(([k]) => k) : [];
    if (feedAge == null) issues.push('Live map feeds: could not read their status');
    else if (feedAge > 40) issues.push(`Live map feeds: last refreshed ${ago(feeds.updated)}`);
    if (r.news_last && (Date.now() - new Date(r.news_last)) / 36e5 > 12) issues.push(`News: nothing new saved ${ago(r.news_last)}`);
    if (r.photo_waiting > 20) issues.push(`Photo check: ${r.photo_waiting} files waiting`);
    const dbP = S.db_bytes / r.db_limit, fP = files / r.file_limit;
    if (dbP >= .7) issues.push(`Database ${Math.round(dbP * 100)}% full`);
    if (fP >= .7) issues.push(`Photo and video storage ${Math.round(fP * 100)}% full`);
    [['Database', runway(S.history, 'db', r.db_limit)], ['Photo and video storage', runway(S.history, 'files', r.file_limit)]]
      .forEach(([l, t]) => { if (soonDays(t) < 60) issues.push(`${l}: ${t.toLowerCase()}`); });
    const overdue = [['stories', 'Stories older than a day'], ['alerts', 'Alerts and reports older than a day'], ['sightings', 'Sightings, trail reports and pets older than 2 weeks'], ['long_videos', 'Videos over a minute']];
    const late = overdue.filter(([k]) => +O[k] > 0);
    if (+r.news_overdue > 0) late.push(['news_overdue', 'News older than a week']);
    if (late.length) issues.push(`Clean-up: ${late.length} rule${late.length > 1 ? 's' : ''} behind`);

    const people30 = days.map(d => ({ d: d.d, members: d.members, visitors: d.visitors }));
    const posts = (r.posts || []).map((p, i) => ({ ...p, messages: (r.messages || [])[i] || 0 }));
    const towns = r.towns || [], tmax = Math.max(1, ...towns.map(t => t.n));
    const modes = r.modes || {}, mtotal = Math.max(1, sum(Object.values(modes)));
    const todayRow = days[days.length - 1] || {};

    body.innerHTML = `
      <p class="ow-when">Updated ${new Date(r.at).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })} · counts only, nothing private</p>
      <section class="ow-status ${issues.length ? 'warn' : 'good'}">
        <div class="ow-sh">${issues.length ? '⚠️' : '✅'} <b>${issues.length ? `${issues.length} thing${issues.length > 1 ? 's' : ''} need a look` : 'Everything is running'}</b></div>
        ${issues.length ? `<ul>${issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p>Background jobs ran on time, the clean-up is keeping up, and there's room to grow on the free plan.</p>`}
      </section>

      <h3 class="ow-h">People</h3>
      <div class="ow-tiles">
        <div><b>${num(P.total)}</b><small>accounts</small></div>
        <div><b>${num(P.new_7)}</b><small>new this week</small></div>
        <div><b>${num(P.active_7)}</b><small>signed-in people active this week</small></div>
        <div><b>${num(+todayRow.members + +todayRow.visitors)}</b><small>opened it today</small></div>
      </div>
      <div class="ow-card"><div class="ow-ct">Who opened the app, last 30 days</div>
        ${bars(people30, [{ key: 'members', label: 'signed in', color: '#338ced' }, { key: 'visitors', label: 'visitors', color: '#e76624' }], 'People')}</div>
      <div class="ow-card"><div class="ow-ct">New accounts, last 30 days · ${num(sum(days, 'signups'))} in all</div>
        ${bars(days.map(d => ({ d: d.d, signups: d.signups })), [{ key: 'signups', label: 'new accounts', color: '#338ced' }], 'New accounts')}</div>

      <h3 class="ow-h">Posting</h3>
      <div class="ow-tiles">
        <div><b>${num(sum(posts, 'posts'))}</b><small>posts</small></div><div><b>${num(sum(posts, 'stories'))}</b><small>stories</small></div>
        <div><b>${num(sum(posts, 'comments'))}</b><small>comments</small></div><div><b>${num(sum(posts, 'messages'))}</b><small>private messages (count only)</small></div>
      </div>
      <div class="ow-card"><div class="ow-ct">Posts per day, last 30 days</div>
        ${bars(posts.map(p => ({ d: p.d, posts: p.posts })), [{ key: 'posts', label: 'posts', color: '#338ced' }], 'Posts')}</div>

      <h3 class="ow-h">Where people are</h3>
      <div class="ow-card">${towns.length ? `<div class="ow-ct">Home towns, last 30 days</div><div class="ow-hbars">${towns.map(t => `<div><span>${esc(t.town)}</span><i style="width:${Math.max(3, t.n / tmax * 100)}%"></i><b>${num(t.n)}</b></div>`).join('')}</div>` : '<p class="sf-sub">Home towns show up here once people open the app after this update.</p>'}
        <div class="ow-modes">${[['web', 'Website'], ['app', 'Added to home screen'], ['phone', 'Phone app']].map(([k, l]) => `<span><b>${Math.round((+modes[k] || 0) / mtotal * 100)}%</b> ${l}</span>`).join('')}</div></div>

      <h3 class="ow-h">Space on the free plan</h3>
      <div class="ow-card">
        ${meter('Database', S.db_bytes, r.db_limit, runway(S.history, 'db', r.db_limit))}
        ${meter('Photos and videos', files, r.file_limit, runway(S.history, 'files', r.file_limit))}
        ${site && site.size ? meter('Website files (GitHub)', site.size * 1024, 1024 * 1048576, 'Map tiles and app files. GitHub asks sites to stay under 1 GB') : ''}
        <div class="ow-list">${(S.buckets || []).map(b => `<div><span>${esc({ photos: 'Public photos and videos', 'group-photos': 'Family group photos', 'chat-media': 'Chat photos and snaps', 'checkin-photos': 'Check-in photos', 'business-photos': 'Business photos' }[b.bucket] || b.bucket)}</span><small>${num(b.files)} files · ${mb(b.bytes)}</small></div>`).join('')}</div>
        ${S.big_photos ? `<p class="ow-note">⚠️ ${num(S.big_photos)} photo${S.big_photos > 1 ? 's are' : ' is'} over 2 MB (the app shrinks photos to about 0.2 MB, so these skipped it).</p>` : ''}
        <p class="ow-note">Bandwidth (5 GB a month free) is only shown by Supabase: <a href="${USAGE}" target="_blank" rel="noopener">open the Usage page</a>.</p>
      </div>

      <h3 class="ow-h">Background jobs</h3>
      <div class="ow-card ow-jobs">
        <div>${dot(feedAge == null || feedAge > 40, feedFails.length)}<span><b>Live map feeds refreshed</b><small>${feeds ? ago(feeds.updated) : 'could not read'}${feedFails.length ? ` · ${feedFails.length} source${feedFails.length > 1 ? 's' : ''} down: ${esc(feedFails.slice(0, 4).join(', '))}` : ''}</small></span></div>
        <div>${dot(r.news_last && (Date.now() - new Date(r.news_last)) / 36e5 > 12)}<span><b>Newest news story saved</b><small>${ago(r.news_last)}</small></span></div>
        <div>${dot(r.photo_waiting > 20, r.photo_waiting > 0)}<span><b>Photo check</b><small>last looked ${ago(r.photo_last)} · ${num(r.photo_waiting)} waiting · ${num(r.photo_blocked_30d)} stopped this month</small></span></div>
        ${r.jobs ? jobs.map(j => `<div>${dot(j.bad)}<span><b>${esc(j.label)}</b><small>${esc(j.bad ? j.why + ' · ' : '')}${esc(j.line)}</small></span></div>`).join('') : `<p class="ow-note">Could not read the job list${r.jobs_note ? ': ' + esc(r.jobs_note) : ''}.</p>`}
      </div>

      <h3 class="ow-h">Clean-up rules</h3>
      <div class="ow-card ow-jobs">
        ${[...overdue, ['news_overdue', 'News older than a week']].map(([k, l]) => { const v = +(k === 'news_overdue' ? r.news_overdue : O[k]) || 0; return `<div>${dot(v > 0)}<span><b>${esc(l)}</b><small>${v ? `${num(v)} still here (should be gone)` : 'None left. Rule is working'}</small></span></div>`; }).join('')}
        <p class="ow-note">Never deleted automatically: people's own posts, family group posts, memories and saved chat photos.</p>
      </div>

      <h3 class="ow-h">Safety</h3>
      <div class="ow-tiles">
        <div><b>${num(r.reports_open)}</b><small>reports waiting</small></div>
        <div><b>${num(r.push_devices)}</b><small>phones with notifications on</small></div>
      </div>
      ${S.tables ? `<details class="ow-more"><summary>Biggest database tables</summary><div class="ow-list">${S.tables.map(t => `<div><span>${esc(t.t)}</span><small>${mb(t.bytes)}</small></div>`).join('')}</div></details>` : ''}`;
    wireCharts(body);
    const rv = body.querySelector('[data-safety="review"]'); if (rv) rv.onclick = () => Safety.review();
  }

  /* ---------- the button on More, for moderators only ---------- */
  function addButton(el) {
    const box = el && el.querySelector('[data-safety-mod]'); if (!box || box.querySelector('[data-owner]')) return;
    if (!box.children.length) return; // not a moderator
    box.insertAdjacentHTML('beforeend', `<button class="uxitem" data-owner><span class="ic">📊</span><span class="t"><b>Owner dashboard</b><small>People, posts, space used and background jobs</small></span><i>›</i></button>`);
    box.querySelector('[data-owner]').onclick = open;
  }
  function hook() {
    if (!window.Safety || Safety.__owner) return !!window.Safety;
    const orig = Safety.fillMore;
    Safety.fillMore = async el => { await orig(el); addButton(el); };
    Safety.__owner = true; return true;
  }
  if (!hook()) { const t = setInterval(() => { if (hook()) clearInterval(t); }, 500); setTimeout(() => clearInterval(t), 20000); }
  addEventListener('hashchange', () => { if (location.hash === '#owner') open(); });
  if (location.hash === '#owner') setTimeout(open, 2500);

  return { open, close, ping };
})();
window.Owner = Owner;
