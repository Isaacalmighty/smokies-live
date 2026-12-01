/* =====================================================================
   GROW: the ways Smokies Live spreads, person to person.
   1. Invite a friend: everyone has a personal link (smokieslive.tech/?invite=K7Q2MX).
      Whoever joins from it becomes their friend, and the inviter earns trail
      badges at 1, 3, 10 and 25. Founding members (the first 500) get a number.
   2. A printable QR code sign for every business page, for the counter or the
      cabin fridge. Scans are counted so the owner sees it working.
   3. A "Today in the Smokies" picture (weather, alerts, sunrise fog, worth
      going, roads) made to post in Facebook groups, linking back here.
   Only public things ever go into a link preview or picture: never family
   group posts, friends-only posts or anyone's friend list.
   SQL: supabase/45_grow_1.sql and 45_grow_2.sql. Reaches the app through
   window.Social, Live, Locals, Biz.
   ===================================================================== */
const Grow = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SITE = 'https://smokieslive.tech/';
  const TZ = 'America/New_York';
  const LEVELS = [[1, '🌱', 'Trailhead'], [3, '🥾', 'Trail Guide'], [10, '🏔️', 'Ridge Leader'], [25, '🐻', 'Smokies Legend']];
  const C = () => window.Social && Social.Cloud;
  const on = () => !!(C() && C().on);
  const me = () => { const c = C(); return c && c.user ? c.user.id : null; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('grow.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { if (v == null) localStorage.removeItem('grow.' + k); else localStorage.setItem('grow.' + k, JSON.stringify(v)); } catch (e) { } },
  };
  function toast(m) { if (window.__smokies && __smokies.showToast) return __smokies.showToast(m); const t = $('#toast'); if (!t) return; t.textContent = m; t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, 3200); }
  const sheet = (h, f) => window.Social && Social.sheet(h, f);
  const closeSheet = () => window.Social && Social.closeSheet();
  const G = { code: store.get('mycode', null), n: null, off: false, badges: new Map() };

  /* ---------- QR codes (qr.js is loaded the first time one is drawn) ---------- */
  let qrP = null;
  function qrLib() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    return qrP || (qrP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'qr.js?v=1'; s.onload = () => res(window.qrcode); s.onerror = e => { qrP = null; rej(e); }; document.head.appendChild(s); }));
  }
  async function qrOf(text, ec = 'M') { const q = (await qrLib())(0, ec); q.addData(text); q.make(); return { n: q.getModuleCount(), dark: (r, c) => q.isDark(r, c) }; }
  function qrSVG(m, fg = '#0e1612') { // crisp at any size, for showing on screen
    let d = ''; for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) if (m.dark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return `<svg viewBox="0 0 ${m.n + 8} ${m.n + 8}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="${fg}"/></svg>`;
  }
  function drawQR(x, m, left, top, size, fg = '#0e1612') { // whole pixels per square, so printers and cameras read it cleanly
    const cell = Math.floor(size / (m.n + 8)), real = cell * (m.n + 8), ox = Math.round(left + (size - real) / 2), oy = Math.round(top + (size - real) / 2);
    x.fillStyle = '#fff'; x.fillRect(ox, oy, real, real); x.fillStyle = fg;
    for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) if (m.dark(r, c)) x.fillRect(ox + (c + 4) * cell, oy + (r + 4) * cell, cell, cell);
  }

  /* ---------- 1. invite a friend ---------- */
  const linkOf = code => code ? `${SITE}?invite=${code}` : SITE;
  async function myCode() {
    if (!on() || !me()) return null;
    if (G.code && G.code.u === me()) return G.code.c;
    const { data, error } = await C().sb.rpc('my_invite_code');
    if (error || !data) { G.off = true; return null; }
    G.off = false; G.code = { u: me(), c: data }; store.set('mycode', G.code); return data;
  }
  async function myCount() { if (!on() || !me()) return null; const { data, error } = await C().sb.rpc('invite_count', { who: me() }); if (error) return null; G.n = data; return data; }
  const level = n => LEVELS.filter(l => n >= l[0]).pop() || null;
  const nextLevel = n => LEVELS.find(l => n < l[0]) || null;
  function ladder(n) {
    const nx = nextLevel(n), prev = level(n), from = prev ? prev[0] : 0, pct = nx ? Math.round((n - from) / (nx[0] - from) * 100) : 100;
    return `<div class="gw-ladder">${LEVELS.map(([k, e, t], i) => `<div class="gw-rung${n >= k ? ' got' : ''}" style="--i:${i}"><span>${e}</span><b>${esc(t)}</b><small>${k} friend${k > 1 ? 's' : ''}</small></div>`).join('')}</div>
      <div class="gw-bar"><i style="--w:${pct}%"></i></div>
      <p class="gw-next">${n == null ? '' : nx ? `<b>${n}</b> joined from your link. ${nx[0] - n} more for <b>${nx[1]} ${esc(nx[2])}</b>.` : `<b>${n}</b> joined from your link. You're a Smokies Legend!`}</p>`;
  }
  function shareText() { return `I'm on Smokies Live: live Smokies weather, roads and traffic, the sunrise fog forecast, local news and events, all in one free app made in Sevier County. Join me:`; }
  async function shareLink(url, title, text) {
    try { if (navigator.share) { await navigator.share({ title, text, url }); return 'shared'; } } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it in a text or post.'); return 'copied'; } catch (e) { toast(url); return 'shown'; }
  }
  async function invite() {
    if (!window.Social) return;
    const signed = on() && !!me();
    sheet(`<div class="gw-inv"><div class="gw-hero"><div class="gw-ridges" aria-hidden="true"><i></i><i></i><i></i></div><span class="gw-seal">🥾</span><h4>Bring your people</h4>
      <p class="fine">${signed ? 'Everyone who joins from your link becomes your friend here, and you earn trail badges.' : 'Share Smokies Live with friends and family. Sign in to get your own link and earn trail badges.'}</p></div>
      <div class="gw-body">${signed ? '<p class="fine gw-wait">Getting your link…</p>' : ''}</div></div>`, s => fillInvite(s, signed));
  }
  async function fillInvite(s, signed) {
    const body = s.querySelector('.gw-body'); if (!body) return;
    const actions = url => `<div class="gw-url"><span>${esc(url.replace('https://', ''))}</span></div>
      <div class="pk-acts"><button class="btn" data-gw="copy">Copy link</button><button class="btn primary" data-gw="share">Share invite</button></div>
      <button class="gw-qrbtn" data-gw="qr">▦ Show a code to scan</button><div class="gw-qr" hidden></div>`;
    if (!signed) {
      body.innerHTML = `${actions(SITE)}<button class="btn primary big gw-wide" data-gw="signin">Sign in for your own link</button>`;
      wireInvite(s, SITE);
      return;
    }
    const [code, n] = await Promise.all([myCode(), myCount()]);
    if (!body.isConnected) return; s = body.closest('.gw-inv');
    const url = linkOf(code);
    body.innerHTML = `${code ? ladder(n || 0) : ''}${actions(url)}<p class="fine gw-priv">🔒 Your link shows only your first name and photo. Family groups and friends-only posts stay private.</p>`;
    wireInvite(s, url);
  }
  function wireInvite(s, url) {
    s.querySelectorAll('[data-gw]').forEach(b => b.onclick = async () => {
      const a = b.dataset.gw;
      if (a === 'copy') { try { await navigator.clipboard.writeText(url); toast('Invite link copied'); } catch (e) { toast(url); } }
      if (a === 'share') shareLink(url, 'Join me on Smokies Live', shareText());
      if (a === 'signin') { closeSheet(); setTimeout(() => Social.openSignIn('Sign in to get your own invite link. Friends who join from it become your friends here.'), 280); }
      if (a === 'qr') { const box = s.querySelector('.gw-qr'); box.hidden = !box.hidden; b.textContent = box.hidden ? '▦ Show a code to scan' : 'Hide the code'; if (!box.innerHTML) { try { box.innerHTML = qrSVG(await qrOf(url)) + '<small>Hold your phone up. They point their camera at it.</small>'; } catch (e) { box.textContent = 'Could not draw the code. Check your connection.'; } } }
    });
  }

  /* someone opened an invite link */
  function readLink() {
    let u; try { u = new URL(location.href); } catch (e) { return; }
    const c = (u.searchParams.get('invite') || '').trim(), src = u.searchParams.get('s');
    let changed = false;
    if (c) { if (/^[2-9A-Za-z]{6}$/.test(c)) store.set('pending', { c: c.toUpperCase(), t: Date.now() }); u.searchParams.delete('invite'); changed = true; }
    if (src) { G.src = src; u.searchParams.delete('s'); changed = true; }
    if (changed) history.replaceState(history.state, '', u.pathname + (u.searchParams.toString() ? '?' + u.searchParams : '') + u.hash);
  }
  const pending = () => { const p = store.get('pending', null); if (p && Date.now() - p.t > 14 * 864e5) { store.set('pending', null); return null; } return p; };
  async function welcome(p) {
    if (store.get('welcomed', '') === p.c) return;
    let who = null;
    try { const { data } = await C().sb.rpc('invite_lookup', { c: p.c }); who = data && data[0]; } catch (e) { }
    if (!who) { store.set('pending', null); return; } // a wrong or old link: just open the app
    await idle();
    if (me()) return;
    store.set('welcomed', p.c);
    const name = who.first_name || 'A friend', av = who.avatar_url;
    sheet(`<div class="gw-welcome"><div class="gw-av">${av ? `<img src="${esc(av)}" alt="">` : `<b>${esc(name.slice(0, 1).toUpperCase())}</b>`}</div>
      <h3>${esc(name)} invited you to Smokies Live</h3>
      <p class="fine">The Smokies, live, in one free app made in Sevier County.</p>
      <ul class="gw-list"><li><span>🌫️</span>Sunrise fog forecast and "is it worth going?" scores</li><li><span>🚗</span>Live roads, Parkway traffic and closures</li><li><span>⛈️</span>Weather warnings for your town, local news and events</li><li><span>📸</span>Photos from friends and family</li></ul>
      <button class="btn primary big gw-wide" data-w="join">Join free</button><button class="btn gw-wide" data-w="look">Look around first</button>
      <p class="fine gw-priv">When you join, you and ${esc(name)} become friends here.</p></div>`, s => {
      s.querySelector('[data-w="join"]').onclick = () => { closeSheet(); setTimeout(() => Social.openSignIn(`Join to see what ${name} shares. You'll be friends right away.`), 280); };
      s.querySelector('[data-w="look"]').onclick = closeSheet;
    });
  }
  function idle() { // wait until no other welcome or sheet is open (first-time questions come first)
    return new Promise(res => { let n = 0; const t = setInterval(() => { const a = $('#sheetView'), b = $('#uxsheet'); if (((!a || a.hidden) && (!b || b.hidden)) || ++n > 240) { clearInterval(t); setTimeout(res, 600); } }, 500); });
  }
  let claiming = false;
  async function claim() {
    const p = pending(); if (!p || claiming || !on() || !me()) return;
    claiming = true;
    try {
      const { data, error } = await C().sb.rpc('claim_invite', { c: p.c });
      if (error) { if (!/function|schema cache/i.test(error.message || '')) store.set('pending', null); return; } // update 45 not in yet: keep it and try later
      store.set('pending', null);
      if (data === 'joined') {
        let name = 'your friend'; try { const { data: w } = await C().sb.rpc('invite_lookup', { c: p.c }); if (w && w[0]) name = w[0].first_name; } catch (e) { }
        if (Social.Friends && Social.Friends.load) Social.Friends.load();
        if (C().loadFeed) C().loadFeed().then(() => Social.refresh && Social.refresh());
        await idle();
        sheet(`<div class="gw-welcome done"><div class="gw-pop">🤝</div><h3>You and ${esc(name)} are friends now</h3><p class="fine">You'll see each other's friends-only posts. Invite your own people any time from your profile.</p><button class="btn primary big gw-wide" data-x>Let's go</button></div>`, s => s.querySelectorAll('[data-x]').forEach(x => x.onclick = closeSheet));
      }
    } finally { claiming = false; }
  }

  /* badges on profiles: <div data-grow-badges="uid"> anywhere gets filled in */
  async function badgesOf(uid) {
    const hit = G.badges.get(uid); if (hit && Date.now() - hit.t < 5 * 60e3) return hit;
    const [a, b] = await Promise.all([C().sb.rpc('invite_count', { who: uid }), C().sb.rpc('member_number', { who: uid })]);
    const r = { t: Date.now(), n: a.error ? 0 : a.data || 0, num: b.error ? null : b.data };
    G.badges.set(uid, r); return r;
  }
  async function fillBadges(el) {
    const uid = el.dataset.growBadges; if (!uid || !on() || el.dataset.gwDone === uid) return;
    el.dataset.gwDone = uid;
    try {
      const r = await badgesOf(uid), lv = level(r.n), mine = uid === me();
      const chips = [r.num ? `<span class="gw-chip founder" title="One of the first 500 people on Smokies Live">🏅 Founding member #${r.num}</span>` : '', lv ? `<span class="gw-chip" title="Brought ${r.n} friend${r.n > 1 ? 's' : ''} to Smokies Live">${lv[1]} ${esc(lv[2])}</span>` : ''].join('');
      el.innerHTML = chips + (mine ? `<button class="gw-chip add" data-grow="invite">＋ Invite friends</button>` : '');
      el.hidden = !el.innerHTML;
    } catch (e) { el.hidden = true; }
  }

  /* ---------- 2. business QR code sign ---------- */
  const bizLink = id => `${SITE}?s=qr#biz=${id}`;
  function loadImg(src, cors) { return new Promise(res => { if (!src) return res(null); const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
  async function fonts() { try { await Promise.race([Promise.all(['700 80px Fraunces', '600 40px Barlow', '400 40px Barlow', '700 40px "Barlow Condensed"', '600 40px "Barlow Condensed"', '500 40px Barlow', '400 60px "The Last Trunks"'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 2500))]); } catch (e) { } }
  function wrap(x, text, max, lines) {
    const words = String(text).split(/\s+/), out = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (x.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur);
    if (out.length > lines) { out.length = lines; let l = out[lines - 1]; while (x.measureText(l + '…').width > max && l.length > 1) l = l.slice(0, -1); out[lines - 1] = l + '…'; }
    return out;
  }
  function rr(x, l, t, w, h, r) { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); }
  function ridges(x, W, top, H, cols, seed) { // layered blue ridgelines, the Smokies look
    let s = seed || 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    cols.forEach((col, k) => {
      const base = top + (H * (k + 1)) / (cols.length + 0.6), amp = H * (0.16 - k * 0.018), ph = rnd() * 6, f1 = 1.6 + rnd(), f2 = 4 + rnd() * 3;
      x.fillStyle = col; x.beginPath(); x.moveTo(0, top + H + 2);
      for (let i = 0; i <= 60; i++) { const px = W * i / 60, u = i / 60; x.lineTo(px, base - amp * (0.6 * Math.sin(u * f1 * Math.PI + ph) + 0.3 * Math.sin(u * f2 * Math.PI + ph * 2) + 0.1 * Math.sin(u * 13 + k))); }
      x.lineTo(W, top + H + 2); x.closePath(); x.fill();
    });
  }
  async function brandMark(x, cx, cy, size) { const i = await loadImg('icons/logo.svg'); if (i) x.drawImage(i, cx - size / 2, cy - size / 2, size, size); }
  async function bizPoster(b) {
    const W = 1200, H = 1800, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
    await fonts();
    const [m, logo] = await Promise.all([qrOf(bizLink(b.id), 'Q'), loadImg(b.logo_url, true)]);
    x.fillStyle = '#f6f1e4'; x.fillRect(0, 0, W, H);
    // the band across the top: sunset sky and ridges
    const g = x.createLinearGradient(0, 0, 0, 330); g.addColorStop(0, '#2c4a52'); g.addColorStop(0.62, '#e9a25f'); g.addColorStop(1, '#f3c58a'); x.fillStyle = g; x.fillRect(0, 0, W, 330);
    x.fillStyle = 'rgba(255,236,200,.9)'; x.beginPath(); x.arc(W * 0.7, 250, 70, 0, Math.PI * 2); x.fill();
    ridges(x, W, 120, 210, ['#6f8fa0', '#4f6f80', '#355363', '#1f3431'], 11);
    await brandMark(x, 120, 92, 96);
    x.fillStyle = '#fff8ea'; x.font = '400 66px "The Last Trunks", Fraunces, serif'; x.textBaseline = 'middle'; x.fillText('Smokies Live', 184, 96);
    x.font = '600 26px "Barlow Condensed", sans-serif'; x.fillStyle = 'rgba(255,248,234,.85)'; x.letterSpacing = '6px'; x.fillText('LIVE IN THE GREAT SMOKY MOUNTAINS', 188, 146); x.letterSpacing = '0px';
    // the business
    let y = 420; const lx = 120;
    x.save(); x.beginPath(); x.arc(lx + 70, y + 70, 70, 0, Math.PI * 2); x.closePath(); x.fillStyle = '#1f3431'; x.fill(); x.clip();
    if (logo) { const k = Math.max(140 / logo.width, 140 / logo.height); x.drawImage(logo, lx + 70 - logo.width * k / 2, y + 70 - logo.height * k / 2, logo.width * k, logo.height * k); }
    else { x.font = '76px serif'; x.textAlign = 'center'; x.fillText(({ food: '🍽️', shop: '🛍️', fun: '🎢', stay: '🏡', service: '🧰' })[b.kind] || '🏪', lx + 70, y + 76); x.textAlign = 'left'; }
    x.restore();
    x.fillStyle = '#16231d'; x.font = '700 70px Fraunces, Georgia, serif'; x.textBaseline = 'alphabetic';
    const nl = wrap(x, b.name, W - lx - 190 - 100, 2); nl.forEach((l, i) => x.fillText(l, lx + 170, y + 62 + i * 76 - (nl.length - 1) * 30));
    x.font = '500 34px Barlow, sans-serif'; x.fillStyle = '#5b5e4f';
    const sub = [({ food: 'Food', shop: 'Shop', fun: 'Things to do', stay: 'Place to stay', service: 'Services' })[b.kind], b.town].filter(Boolean).join(' · ');
    x.fillText(sub, lx + 172, y + 120 + (nl.length - 1) * 46);
    // the ask
    y = 690; x.textAlign = 'center'; x.fillStyle = '#c4621f'; x.font = '700 76px Fraunces, Georgia, serif'; x.fillText('Scan for today\'s deals', W / 2, y);
    x.fillStyle = '#3b4038'; x.font = '500 36px Barlow, sans-serif'; x.fillText('Specials · live music · hours · directions', W / 2, y + 60);
    // the code, on a card
    const qs = 720, qx = (W - qs) / 2, qy = 800;
    x.fillStyle = 'rgba(31,52,49,.12)'; rr(x, qx - 26, qy - 20, qs + 52, qs + 52, 44); x.fill();
    x.fillStyle = '#fff'; rr(x, qx - 30, qy - 30, qs + 60, qs + 60, 44); x.fill();
    x.strokeStyle = '#1f3431'; x.lineWidth = 6; rr(x, qx - 30, qy - 30, qs + 60, qs + 60, 44); x.stroke();
    drawQR(x, m, qx, qy, qs, '#16231d');
    // corner tabs that say "point here"
    x.fillStyle = '#1f3431'; rr(x, W / 2 - 230, qy + qs + 6, 460, 64, 32); x.fill();
    x.fillStyle = '#fff8ea'; x.font = '700 32px "Barlow Condensed", sans-serif'; x.letterSpacing = '3px'; x.fillText('POINT YOUR CAMERA HERE', W / 2, qy + qs + 50); x.letterSpacing = '0px';
    x.fillStyle = '#3b4038'; x.font = '400 34px Barlow, sans-serif';
    x.fillText('Plus live Smokies weather, roads and the fog forecast', W / 2, 1690 - 56);
    x.fillStyle = '#16231d'; x.font = '700 44px "Barlow Condensed", sans-serif'; x.fillText('smokieslive.tech', W / 2, 1712);
    x.textAlign = 'left';
    return cv;
  }
  async function bizQR(id) {
    const b = window.Biz && Biz.B.list.find(z => z.id === id); if (!b) return;
    sheet(`<div class="gw-print"><h4>Your QR code sign</h4><p class="fine">Print it for the counter, menus, the door or the cabin fridge. A phone camera opens your page with today's deals.</p><div class="gw-prev"><div class="uxspin"></div></div>
      <div class="pk-acts"><button class="btn" data-p="save" disabled>Save picture</button><button class="btn primary" data-p="print" disabled>Print</button></div><button class="gw-qrbtn" data-p="copy">Copy the page link</button>
      <p class="fine gw-priv">Fits a 4 by 6 photo print or half a letter page. Every scan is counted on your page.</p></div>`, async s => {
      let cv, blob, url; const prev = s.querySelector('.gw-prev'), box = prev.closest('.gw-print');
      try { cv = await bizPoster(b); blob = await new Promise(r => cv.toBlob(r, 'image/png')); url = URL.createObjectURL(blob); }
      catch (e) { console.warn('[grow] sign', e); prev.innerHTML = '<p class="fine">Could not make the sign. Check your connection and try again.</p>'; return; }
      if (!prev.isConnected) return; s = box;
      prev.innerHTML = `<img src="${url}" alt="QR code sign for ${esc(b.name)}">`;
      s.querySelectorAll('[data-p]').forEach(x => x.disabled = false);
      const fname = (b.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'business') + '-smokies-live-qr.png';
      s.querySelector('[data-p="save"]').onclick = () => saveFile(blob, fname, b.name + ' on Smokies Live');
      s.querySelector('[data-p="print"]').onclick = () => printImg(url, b.name);
      s.querySelector('[data-p="copy"]').onclick = async () => { const l = SITE + '#biz=' + b.id; try { await navigator.clipboard.writeText(l); toast('Page link copied'); } catch (e) { toast(l); } };
    });
  }
  async function saveFile(blob, name, title, text, url) {
    const file = new File([blob], name, { type: blob.type });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title, text: text ? text + (url ? ' ' + url : '') : undefined }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast('Saved to your downloads');
  }
  function printImg(src, title) {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'; document.body.appendChild(f);
    const d = f.contentDocument; d.open(); d.write(`<!doctype html><title>${esc(title)}</title><style>@page{size:4in 6in;margin:0}html,body{margin:0;height:100%}img{width:100%;height:100%;object-fit:contain;display:block}</style><img src="${src}">`); d.close();
    const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('Printing isn\'t available here. Tap Save picture instead.'); } setTimeout(() => f.remove(), 60e3); };
    const img = d.querySelector('img'); if (img.complete) setTimeout(go, 100); else img.onload = go;
  }
  async function fillScans(el) {
    const id = el.dataset.growScans; if (!id || el.dataset.gwDone === id || !on() || !me()) return; el.dataset.gwDone = id;
    try {
      const { data, error } = await C().sb.rpc('biz_scan_stats', { bid: id }); if (error || !data || !data[0]) return;
      const r = data[0]; if (!r.total) return;
      el.innerHTML = `<b>Scanned ${r.week} time${r.week === 1 ? '' : 's'} this week</b> · ${r.today} today · ${r.total.toLocaleString()} in all`;
    } catch (e) { }
  }
  function countScan() { // someone opened a page from a printed code
    if (G.src !== 'qr') return; const m = /#biz=([0-9a-f-]{36})/i.exec(location.hash); if (!m) return;
    const day = new Date().toLocaleDateString('en-CA', { timeZone: TZ }), seen = store.get('scans', {});
    if (seen[m[1]] === day) return;
    const go = () => C().sb.rpc('biz_scan', { bid: m[1] }).then(({ error }) => { if (!error) { Object.keys(seen).forEach(k => { if (seen[k] !== day) delete seen[k]; }); seen[m[1]] = day; store.set('scans', seen); } });
    let n = 0; const t = setInterval(() => { if (on()) { clearInterval(t); go(); } else if (++n > 60) clearInterval(t); }, 500);
  }

  /* ---------- 3. today in the Smokies, as a picture to post ---------- */
  function etNow() { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map(z => [z.type, z.value])); return +p.hour % 24; }
  function snapshot() { // only public, live conditions: nothing from anyone's account
    const L = window.Live && Live.st, Lo = window.Locals && Locals.S, out = { date: new Date().toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }) };
    const home = window.Live && Live.home ? Live.home() : { n: 'Gatlinburg' }; out.town = home.n || 'Gatlinburg';
    if (L && L.wx && L.wx.current) {
      const c = L.wx.current, d = L.wx.daily;
      out.wx = { t: Math.round(c.temperature_2m), what: (Live.WMO && Live.WMO[c.weather_code]) || '', hi: Math.round(d.temperature_2m_max[0]), lo: Math.round(d.temperature_2m_min[0]), code: c.weather_code, day: c.is_day, summit: L.grid && L.grid.summit ? Math.round(L.grid.summit.temperature_2m) : null, sunrise: d.sunrise && d.sunrise[1], sunset: d.sunset && d.sunset[0] };
    }
    out.alerts = L ? (L.alerts || []).filter(a => !Live.alertHere || Live.alertHere(a)).slice(0, 2).map(a => a.event) : [];
    if (L && (L.fires || []).length) out.alerts.push(`${L.fires.length} fire${L.fires.length > 1 ? 's' : ''} spotted by satellite`);
    const closed = L ? (L.traffic.incidents || []).filter(n => /clos/i.test(n.title + ' ' + (n.desc || ''))) : [];
    if (Lo && Lo.fog && Lo.fog[0]) {
      const f = Lo.fog[0], when = f.day === new Date().toLocaleDateString('en-CA', { timeZone: TZ }) ? 'This morning' : 'Tomorrow';
      const ftx = n => n >= 1000 ? (Math.round(n / 100) * 100).toLocaleString() + ' ft' : Math.round(n) + ' ft';
      out.fog = { when, line: f.socked ? 'Fog from the valleys to the ridgetops' : f.p >= 0.6 ? `Valleys full of fog up to about ${ftx(f.topFt)}` : f.p >= 0.35 ? `Patchy valley fog below ${ftx(f.topFt)}` : 'Valleys mostly clear at sunrise', best: f.best && f.best.s && f.sea > 0.35 ? f.best.s.n : null, sea: f.sea };
    }
    if (Lo && Lo.worth) out.worth = Lo.worth.map(w => ({ n: w.D.n, s: w.now.s, shut: !!w.now.shut, why: w.now.shut ? 'Closed' : (w.now.why[0] || [])[1] || '' }));
    try { if (window.Locals && Locals.roadsNow) { const R = Locals.roadsNow(); out.roads = closed.length ? (closed.length === 1 ? closed[0].title : closed.length + ' roads closed') : R.tip ? R.tip : R.worst && R.worst.cur / R.worst.free < 0.6 ? `Slow on ${R.worst.name} (${Math.round(R.worst.cur)} mph)` : R.live ? 'Roads are moving freely' : null; } } catch (e) { }
    return out;
  }
  const verdict = s => s >= 8 ? ['Go now', '#7fd08a'] : s >= 6.5 ? ['Worth it', '#b9d77a'] : s >= 4.5 ? ['It\'s okay', '#f0c060'] : s > 0 ? ['Skip it', '#f08a6a'] : ['Closed', '#a7a59a'];
  function skyColors(h) { // the sky at this hour
    if (h < 5 || h >= 20) return ['#0b1424', '#1c2b45', '#33465f', ['#2a3a52', '#223147', '#1a273a', '#121c2b', '#0c141f']];
    if (h < 8) return ['#2b3f63', '#d98b6a', '#f4c48f', ['#7e8fb0', '#61749a', '#4a5d80', '#354766', '#24334c']];
    if (h < 17) return ['#4f86b8', '#8fb7d6', '#cfe0ea', ['#8faac0', '#6d8ca6', '#53728c', '#3c5a72', '#29435a']];
    return ['#33416b', '#d0775a', '#f3b27a', ['#7b7fa6', '#5e6690', '#474f77', '#33395c', '#232843']];
  }
  async function todayPicture(snap, link) {
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
    await fonts();
    const h = etNow(), [s0, s1, s2, rid] = skyColors(h);
    const g = x.createLinearGradient(0, 0, 0, 700); g.addColorStop(0, s0); g.addColorStop(0.6, s1); g.addColorStop(1, s2); x.fillStyle = g; x.fillRect(0, 0, W, H);
    if (h >= 5 && h < 20) { x.fillStyle = 'rgba(255,240,210,.55)'; x.beginPath(); x.arc(W * 0.78, h < 12 ? 470 : 430, 64, 0, Math.PI * 2); x.fill(); }
    else { x.fillStyle = 'rgba(240,240,255,.85)'; x.beginPath(); x.arc(W * 0.8, 170, 34, 0, Math.PI * 2); x.fill(); for (let i = 0; i < 70; i++) { x.globalAlpha = 0.3 + (i % 5) / 8; x.fillRect((i * 397) % W, (i * 211) % 420, 2, 2); } x.globalAlpha = 1; }
    const seed = +new Date().toLocaleDateString('en-CA', { timeZone: TZ }).replace(/-/g, '') % 9973;
    const nW = snap.worth ? Math.min(4, snap.worth.length) : 0, need = (snap.fog ? 140 : 0) + (nW ? 72 + nW * 50 : 0) + (snap.roads ? 110 : 0) + (!snap.fog && !nW && !snap.roads ? 160 : 0);
    const top = Math.max(640, Math.min(790, H - 180 - need)), dark = top - 42;
    ridges(x, W, 330, dark - 330, rid, seed);
    if (snap.fog && (snap.fog.sea > 0.3 || h < 10)) { const fg = x.createLinearGradient(0, dark - 150, 0, dark); fg.addColorStop(0, 'rgba(240,244,248,0)'); fg.addColorStop(1, 'rgba(240,244,248,.5)'); x.fillStyle = fg; x.fillRect(0, dark - 150, W, 150); }
    x.fillStyle = '#0e1612'; x.fillRect(0, dark, W, H - dark);
    // header
    await brandMark(x, 92, 92, 84);
    x.textBaseline = 'middle'; x.fillStyle = '#fff8ea'; x.font = '400 54px "The Last Trunks", Fraunces, serif'; x.fillText('Smokies Live', 150, 84);
    x.font = '700 26px "Barlow Condensed", sans-serif'; x.letterSpacing = '6px'; x.fillStyle = 'rgba(255,248,234,.86)'; x.fillText('TODAY IN THE SMOKIES', 152, 130); x.letterSpacing = '0px';
    x.font = '600 italic 40px Fraunces, Georgia, serif'; x.fillStyle = '#fff8ea'; x.textAlign = 'right'; x.fillText(snap.date, W - 56, 86); x.textAlign = 'left';
    // weather
    x.textBaseline = 'alphabetic'; x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 18;
    if (snap.wx) {
      x.fillStyle = '#fff'; x.font = '700 210px "Barlow Condensed", sans-serif'; x.fillText(snap.wx.t + '°', 50, 380);
      const tw = x.measureText(snap.wx.t + '°').width;
      x.font = '600 46px Barlow, sans-serif'; x.fillText(snap.wx.what || 'Now', 56 + tw + 30, 290);
      x.font = '500 34px Barlow, sans-serif'; x.fillStyle = 'rgba(255,255,255,.9)'; x.fillText(`in ${snap.town}`, 56 + tw + 30, 336);
      x.fillText(`High ${snap.wx.hi}° · Low ${snap.wx.lo}°${snap.wx.summit != null ? ` · Mt. Le Conte ${snap.wx.summit}°` : ''}`, 60, 440);
    } else { x.fillStyle = '#fff'; x.font = '700 80px Fraunces, Georgia, serif'; x.fillText('Live from the park', 56, 330); }
    x.shadowBlur = 0;
    // alerts
    let y = 478;
    if (snap.alerts.length) {
      x.fillStyle = 'rgba(214,58,42,.94)'; rr(x, 48, y, W - 96, 84, 22); x.fill();
      x.fillStyle = '#fff'; x.font = '700 38px "Barlow Condensed", sans-serif'; x.textBaseline = 'middle';
      x.fillText('⚠  ' + wrap(x, snap.alerts.join(' · '), W - 190, 1)[0], 80, y + 44); x.textBaseline = 'alphabetic'; y += 110;
    }
    // the panel
    const P = 48; let py = top;
    const row = (icon, title, line, sub) => {
      x.font = '44px serif'; x.fillText(icon, P + 8, py + 44);
      x.fillStyle = '#e9b27a'; x.font = '700 26px "Barlow Condensed", sans-serif'; x.letterSpacing = '4px'; x.fillText(title.toUpperCase(), P + 80, py + 22); x.letterSpacing = '0px';
      x.fillStyle = '#f4eedf'; x.font = '600 36px Barlow, sans-serif'; const ls = wrap(x, line, W - P * 2 - 90, 2); ls.forEach((l, i) => x.fillText(l, P + 80, py + 66 + i * 44));
      py += 66 + (ls.length - 1) * 44;
      if (sub) { x.fillStyle = '#b9b39e'; x.font = '400 30px Barlow, sans-serif'; x.fillText(sub, P + 80, py + 40); py += 40; }
      py += 34;
    };
    x.fillStyle = '#f4eedf';
    if (snap.fog) row('🌄', `Sunrise · ${snap.fog.when}`, snap.fog.line + '.', snap.fog.best ? `Sea of clouds likely: best from ${snap.fog.best}` : null);
    if (snap.worth && snap.worth.length) {
      x.font = '44px serif'; x.fillText('🎯', P + 8, py + 44);
      x.fillStyle = '#e9b27a'; x.font = '700 26px "Barlow Condensed", sans-serif'; x.letterSpacing = '4px'; x.fillText('WORTH GOING RIGHT NOW?', P + 80, py + 22); x.letterSpacing = '0px';
      py += 46;
      snap.worth.slice(0, 4).forEach(w => {
        const [v, col] = verdict(w.shut ? 0 : w.s);
        x.fillStyle = '#f4eedf'; x.font = '600 34px Barlow, sans-serif'; x.fillText(w.n, P + 80, py + 34);
        x.fillStyle = 'rgba(255,255,255,.12)'; rr(x, 470, py + 12, 300, 22, 11); x.fill();
        x.fillStyle = col; rr(x, 470, py + 12, Math.max(22, 300 * (w.shut ? 0 : w.s) / 10), 22, 11); x.fill();
        x.font = '700 32px "Barlow Condensed", sans-serif'; x.fillText(w.shut ? v : `${v}  ${w.s.toFixed(1)}`, 796, py + 34);
        py += 50;
      });
      py += 26;
    }
    x.fillStyle = '#f4eedf';
    if (snap.roads) row('🚗', 'Roads', snap.roads, null);
    if (py === top) row('🗺️', 'Live right now', 'Weather, roads, the sunrise fog forecast and what\'s worth doing today, all on one live 3D map.', 'Free, made in Sevier County');
    // footer with a code back to the app
    x.fillStyle = '#1a2620'; x.fillRect(0, H - 170, W, 170);
    try { const m = await qrOf(link, 'L'); drawQR(x, m, W - 186, H - 158, 146, '#0e1612'); } catch (e) { }
    x.fillStyle = '#fff8ea'; x.font = '700 46px "Barlow Condensed", sans-serif'; x.fillText('smokieslive.tech', P, H - 98);
    x.fillStyle = '#c0b9a5'; x.font = '400 30px Barlow, sans-serif'; x.fillText('Live map, weather, roads and local news. Free.', P, H - 52);
    return cv;
  }
  function todayText(snap) {
    const bits = [];
    if (snap.wx) bits.push(`${snap.wx.t}° and ${String(snap.wx.what || 'clear').toLowerCase()} in ${snap.town}, high ${snap.wx.hi}°.`);
    if (snap.alerts.length) bits.push('⚠️ ' + snap.alerts.join(', ') + '.');
    if (snap.fog) bits.push(`Sunrise ${snap.fog.when.toLowerCase()}: ${snap.fog.line.toLowerCase()}${snap.fog.best ? `, best view from ${snap.fog.best}` : ''}.`);
    const top = (snap.worth || []).filter(w => !w.shut).sort((a, b) => b.s - a.s)[0]; if (top) bits.push(`${top.n} right now: ${verdict(top.s)[0].toLowerCase()} (${top.s.toFixed(1)}/10).`);
    if (snap.roads) bits.push(snap.roads.replace(/\.?$/, '.'));
    return `Today in the Smokies, ${snap.date}: ${bits.join(' ')}`;
  }
  async function shareToday() {
    if (!window.Social) return;
    sheet(`<div class="gw-print"><h4>Today in the Smokies</h4><p class="fine">A picture of right now to post in Facebook groups or send to family. It links back to the app.</p><div class="gw-prev tall"><div class="uxspin"></div></div>
      <div class="pk-acts"><button class="btn primary" data-t="share" disabled>Share picture</button><button class="btn" data-t="text" disabled>Copy words</button></div>
      <p class="fine gw-priv">Only live weather, roads and park conditions go in. Nothing from your account.</p></div>`, async s => {
      const prev = s.querySelector('.gw-prev'), box = prev.closest('.gw-print');
      const code = me() ? await myCode().catch(() => null) : null, link = linkOf(code);
      const snap = snapshot(); let blob, url;
      try { const cv = await todayPicture(snap, link); blob = await new Promise(r => cv.toBlob(r, 'image/png')); url = URL.createObjectURL(blob); }
      catch (e) { console.warn('[grow] today picture', e); prev.innerHTML = '<p class="fine">Could not make the picture right now.</p>'; return; }
      if (!prev.isConnected) return; s = box;
      const text = todayText(snap);
      prev.innerHTML = `<img src="${url}" alt="${esc(text)}">`;
      s.querySelectorAll('[data-t]').forEach(b => b.disabled = false);
      const day = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
      s.querySelector('[data-t="share"]').onclick = () => saveFile(blob, `today-in-the-smokies-${day}.png`, 'Today in the Smokies', text, link);
      s.querySelector('[data-t="text"]').onclick = async () => { try { await navigator.clipboard.writeText(text + ' ' + link); toast('Copied. Paste it with the picture.'); } catch (e) { toast(text); } };
    });
  }
  function todayCard() { // a small card at the bottom of Today
    return `<div class="uxsec gw-today"><div class="uxeyebrow">Spread the word</div><div class="gw-tcard"><button class="gw-tbtn" data-grow="today"><span class="i">📸</span><span class="t"><b>Share today's Smokies</b><small>A picture of right now for Facebook or family</small></span><i>›</i></button><button class="gw-tbtn" data-grow="invite"><span class="i">🥾</span><span class="t"><b>Invite a friend</b><small>They become your friend here. Earn trail badges.</small></span><i>›</i></button></div></div>`;
  }

  /* ---------- wiring ---------- */
  function boot() {
    readLink(); countScan();
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-grow]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const a = b.dataset.grow;
      if (a === 'invite') invite(); else if (a === 'today') shareToday(); else if (a === 'bizqr') bizQR(b.dataset.id);
    }, true);
    const fill = () => { document.querySelectorAll('[data-grow-badges]').forEach(fillBadges); document.querySelectorAll('[data-grow-scans]').forEach(fillScans); };
    new MutationObserver(() => { clearTimeout(G._f); G._f = setTimeout(fill, 120); }).observe(document.body, { childList: true, subtree: true });
    let n = 0, was = null;
    const t = setInterval(() => {
      if (!on()) { if (++n > 120) clearInterval(t); return; }
      const p = pending();
      if (p && !me() && !G.welcomed) { G.welcomed = true; welcome(p); }
      if (me() !== was) { was = me(); G.badges.clear(); document.querySelectorAll('[data-gw-done]').forEach(el => delete el.dataset.gwDone); fill(); if (p && me()) claim(); }
    }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return { invite, shareToday, bizQR, todayCard, snapshot, claim, G };
})();
window.Grow = Grow;
