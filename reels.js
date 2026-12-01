/* =====================================================================
   SMOKY REELS: a full-screen, swipe-up feed of short local videos.
   - Opens from the "Reels" chip in the Feed, the Smoky Reels row in For you,
     the full-screen button on any feed video, or a shared #reel=<id> link.
   - Only the clip on screen plays. The one above and below get their first
     frame ready; every other clip holds no video at all, so the phone's video
     decoder (and battery) only ever works on one.
   - Videos are the same video posts people already share (shrunk on the phone,
     a minute at most), so there is nothing new to store and no database change.
   Reaches the app through window.Social (Social.kit) and window.__smokies.
   ===================================================================== */
const Reels = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sl-reels-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sl-reels-' + k, JSON.stringify(v)); } catch (e) { } },
  };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SITE = 'https://smokieslive.tech/';
  const K = () => (window.Social && Social.kit) || null;
  const toast = m => { const s = window.__smokies; if (s && s.showToast) s.showToast(m); };
  const I = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.9 1.3-1.8 2.9-2.9 4.9-2.9 3.5 0 5.7 3.4 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/>',
    comment: '<path d="M20.5 11.5a8.5 8 0 0 1-12.4 7.1L3.5 20l1.5-4.1a8 8 0 1 1 15.5-4.4z"/>',
    send: '<path d="M21.5 3 10.5 13.5M21.5 3l-7 18-4-7.5-7.5-4z"/>',
    pin: '<path d="M12 21s-7-6.3-7-11.5a7 7 0 0 1 14 0C19 14.7 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    pause: '<path d="M8 5.5v13M16 5.5v13"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    reel: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M3.5 8.5h17M9 3.5l2.6 5M14.4 3.5 17 8.5"/><path d="M10.2 12.2v5l4.3-2.5z"/>',
    up: '<path d="M6 14l6-6 6 6"/>',
  };
  const ic = (k, cls = '') => `<svg class="rl-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
  const num = n => n >= 10000 ? Math.round(n / 1000) + 'K' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(n || 0);
  const dur = s => s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '';
  const tall = m => !m || !m.w || !m.h || m.h / m.w >= 1.15; // phone-shaped clips fill the screen; wide ones sit in the middle

  const R = { items: [], at: 0, open: false, rows: [], loadedAt: 0, sound: store.get('sound', true) };

  /* ---------- the clips: public video posts, newest you haven't watched first ---------- */
  const seen = new Set(store.get('seen', []));
  function markSeen(id) { if (seen.has(id)) return; seen.add(id); store.set('seen', [...seen].slice(-400)); }
  const notStory = r => !/^story(:\d)?$/.test(r.tag || ''); // stories vanish after a day, so they stay in the stories row
  async function fetchRows() {
    const k = K(); if (!k) return [];
    const C = k.Cloud;
    if (C && C.on && C.sb) {
      const { data, error } = await C.sb.from('post_feed').select('*').not('video_url', 'is', null).is('group_id', null).or('tag.is.null,tag.not.like.story*').order('created_at', { ascending: false }).limit(60);
      if (!error && data) return data.filter(notStory);
    }
    return (k.S.remote || []).filter(r => r.video_url && !r.group_id && notStory(r));
  }
  async function load(force) {
    if (!force && R.loadedAt && Date.now() - R.loadedAt < 60000) return R.rows;
    try { const k = K(), live = !!(k && k.Cloud && k.Cloud.on); R.rows = await fetchRows(); R.loadedAt = live ? Date.now() : 0; /* before sign-in finishes, ask again next time */ } catch (e) { /* keep what we had */ }
    return R.rows;
  }
  function toItems(rows, firstId) {
    const k = K(); const items = rows.map(r => k.remoteItem(r)).filter(p => p.vid);
    const fresh = items.filter(p => !seen.has(p.ref.sid)), old = items.filter(p => seen.has(p.ref.sid));
    let list = fresh.concat(old);
    if (firstId != null) { const i = list.findIndex(p => String(p.ref.sid) === String(firstId)); if (i > 0) list = [list[i], ...list.slice(0, i), ...list.slice(i + 1)]; }
    return list;
  }

  /* ---------- the screen ---------- */
  function shell() {
    let v = $('#reelsView'); if (v) return v;
    v = document.createElement('div'); v.id = 'reelsView'; v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Smoky Reels');
    document.body.appendChild(v); return v;
  }
  function slide(p, i) {
    const k = K(), liked = !!(k.S.likes[p.id] || k.S.serverLikes[p.id]), vm = p.vm || {};
    const who = p.a.h || 'someone';
    return `<section class="rl-item${tall(vm) ? ' tall' : ' wide'}" data-i="${i}" data-sid="${esc(p.ref.sid)}">
      ${p.img ? `<img class="rl-bg" src="${esc(p.img)}" alt="" loading="lazy" decoding="async">` : ''}
      <video class="rl-v" data-src="${esc(p.vid)}" poster="${esc(p.img || '')}" playsinline loop preload="none" disablepictureinpicture></video>
      <i class="rl-shade"></i>
      <span class="rl-pp" aria-hidden="true">${ic('play')}</span>
      <div class="rl-side">
        <button class="rl-b rl-like${liked ? ' on' : ''}" data-r="like" aria-label="Like" aria-pressed="${liked}">${ic('heart')}<b>${p.likes ? num(p.likes) : 'Like'}</b></button>
        <button class="rl-b" data-r="comment" aria-label="Comments">${ic('comment')}<b>${p.ncom ? num(p.ncom) : 'Talk'}</b></button>
        <button class="rl-b" data-r="share" aria-label="Share">${ic('send')}<b>Share</b></button>
        ${p.place ? `<button class="rl-b" data-r="map" aria-label="See where on the map">${ic('pin')}<b>Map</b></button>` : ''}
      </div>
      <div class="rl-info">
        <div class="rl-who" data-r="who">${k.avatar(p.a, 36)}<b>${esc(who)}</b><span>· ${esc(k.ago(p.t))}</span></div>
        ${p.text ? `<p class="rl-cap" data-r="cap">${esc(p.text)}</p>` : ''}
        ${p.place ? `<button class="rl-place" data-r="map">${ic('pin', 'sm')}${esc(p.place.name)}</button>` : ''}
      </div>
      <div class="rl-bar"><i></i></div>
    </section>`;
  }
  function endCard() {
    return `<section class="rl-item rl-end"><div class="rl-msg">${art()}<h3>You're all caught up</h3><p>That's every Smoky Reel for now. Got a clip of the mountains, a bear on the road, or the fog rolling in?</p><button class="rl-cta" data-r="make">${ic('plus')} Share a video</button><button class="rl-ghost" data-r="top">${ic('up')} Back to the first one</button></div></section>`;
  }
  const art = () => `<svg class="rl-art" viewBox="0 0 120 70" aria-hidden="true"><circle cx="86" cy="22" r="11" fill="#f2a65a"/><path d="M0 70 30 30 48 50 66 24 96 58 108 46 120 58V70z" fill="#2c4a3d"/><path d="M0 70 22 52 40 62 60 44 84 66 102 56 120 66V70z" fill="#1c3128"/></svg>`;
  function draw(v) {
    const empty = !R.items.length;
    v.innerHTML = `<header class="rl-top"><button class="rl-x" data-x aria-label="Close Smoky Reels">${ic('back')}</button><h2>Smoky <em>Reels</em></h2><button class="rl-x" data-r="sound" aria-label="Sound on or off">${ic(R.sound ? 'sound' : 'mute')}</button><button class="rl-x" data-r="make" aria-label="Share a video">${ic('plus')}</button></header>
      <div class="rl-track">${empty ? `<section class="rl-item rl-end"><div class="rl-msg">${art()}<h3>No reels yet</h3><p>Smoky Reels are short videos from people around the mountains. Share one from your phone and it shows up here for everyone.</p><button class="rl-cta" data-r="make">${ic('plus')} Share the first video</button><small>Up to a minute long. We make it small so it plays smoothly.</small></div></section>` : R.items.map(slide).join('') + endCard()}</div>
      ${!empty && !store.get('swiped', false) ? `<div class="rl-hint" aria-hidden="true">${ic('up')}<span>Swipe up for the next one</span></div>` : ''}`;
    wire(v);
  }

  /* ---------- playing only what you see ---------- */
  let io = null;
  function vidAt(i) { const s = $(`#reelsView .rl-item[data-i="${i}"]`); return s && s.querySelector('video'); }
  function arm(v, how) { if (!v) return; if (!v.getAttribute('src')) { v.preload = how; v.src = v.dataset.src; } }
  function free(v) { if (!v || !v.getAttribute('src')) return; v.pause(); v.removeAttribute('src'); v.load(); }
  function focus(i) {
    R.at = i;
    document.querySelectorAll('#reelsView video.rl-v').forEach(v => { const j = +v.closest('.rl-item').dataset.i; if (Math.abs(j - i) > 1) free(v); else if (j !== i) { v.pause(); arm(v, 'metadata'); } });
    const v = vidAt(i); if (!v) return;
    arm(v, 'auto'); play(v);
    const p = R.items[i]; if (p) markSeen(p.ref.sid);
    if (i > 0 && !store.get('swiped', false)) { store.set('swiped', true); const h = $('#reelsView .rl-hint'); if (h) h.classList.add('gone'); }
  }
  function play(v) {
    if (window.Social && Social.Vid) Social.Vid.stop(); // the feed's video stays quiet underneath
    v.muted = !R.sound; try { v.currentTime = v.currentTime; } catch (e) { }
    const pr = v.play(); if (pr) pr.catch(() => { if (!v.muted) { v.muted = true; R.sound = false; soundIcon(); v.play().catch(() => { }); } });
  }
  function soundIcon() { const b = $('#reelsView [data-r="sound"]'); if (b) b.innerHTML = ic(R.sound ? 'sound' : 'mute'); }
  function wire(v) {
    const track = v.querySelector('.rl-track');
    if (io) io.disconnect();
    io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.intersectionRatio >= 0.66) { const i = +e.target.dataset.i; if (!isNaN(i)) focus(i); else document.querySelectorAll('#reelsView video.rl-v').forEach(free); /* the end card: nothing left to play */ } }), { root: track, threshold: [0.66] });
    track.querySelectorAll('.rl-item').forEach(s => io.observe(s));
    track.querySelectorAll('video.rl-v').forEach(x => {
      const s = x.closest('.rl-item'), bar = s.querySelector('.rl-bar i');
      x.onplaying = () => s.classList.add('playing', 'ready');
      x.onpause = () => s.classList.remove('playing');
      x.onwaiting = () => s.classList.add('wait'); x.oncanplay = () => s.classList.remove('wait');
      x.onerror = () => { if (x.getAttribute('src')) s.classList.add('broken'); };
      x.ontimeupdate = () => { if (x.duration) bar.style.transform = `scaleX(${x.currentTime / x.duration})`; };
    });
    v.querySelector('[data-x]').onclick = () => close();
    v.onclick = e => {
      const b = e.target.closest('[data-r]'); const s = e.target.closest('.rl-item');
      if (b) return act(b.dataset.r, b, s);
      if (s && !s.classList.contains('rl-end') && !e.target.closest('.rl-side,.rl-info,.rl-top')) tap(e, s);
    };
  }
  let lastTap = 0, tapT = null;
  function tap(e, s) { // one tap pauses or plays, a quick double tap likes it
    const now = Date.now();
    if (now - lastTap < 300) { clearTimeout(tapT); lastTap = 0; heartAt(e, s); const b = s.querySelector('.rl-like'); if (b && !b.classList.contains('on')) act('like', b, s); return; }
    lastTap = now;
    tapT = setTimeout(() => { const x = s.querySelector('video'); if (!x) return; if (x.paused) play(x); else x.pause(); const pp = s.querySelector('.rl-pp'); pp.innerHTML = ic(x.paused ? 'pause' : 'play'); pp.classList.remove('go'); void pp.offsetWidth; pp.classList.add('go'); }, 260);
  }
  function heartAt(e, s) {
    if (reduce) return; const r = s.getBoundingClientRect();
    const h = document.createElement('i'); h.className = 'rl-heart'; h.innerHTML = ic('heart');
    h.style.left = (e.clientX - r.left) + 'px'; h.style.top = (e.clientY - r.top) + 'px'; h.style.setProperty('--tilt', (Math.random() * 30 - 15).toFixed(0) + 'deg');
    s.appendChild(h); setTimeout(() => h.remove(), 900);
  }
  function bump(el) { if (reduce || !el) return; el.classList.remove('rl-bump'); void el.offsetWidth; el.classList.add('rl-bump'); }

  async function act(r, b, s) {
    const k = K(), p = s && R.items[+s.dataset.i];
    if (r === 'sound') { R.sound = !R.sound; store.set('sound', R.sound); soundIcon(); const x = vidAt(R.at); if (x) { x.muted = !R.sound; if (x.paused) play(x); } bump(b); return; }
    if (r === 'make') { close(); setTimeout(() => k.openCreate('post'), 200); return; }
    if (r === 'top') { $('#reelsView .rl-track').scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); return; }
    if (!p) return;
    if (r === 'cap') { b.classList.toggle('open'); return; }
    if (r === 'like') {
      if (!k.signedIn()) return k.needSignIn('Sign in to like reels and join the conversation.');
      const on = !b.classList.contains('on');
      if (on) { k.S.serverLikes[p.id] = 1; p.likes = (p.likes || 0) + 1; k.Cloud.sb.from('likes').insert({ post_id: p.ref.sid }).then(() => { }); }
      else { delete k.S.serverLikes[p.id]; p.likes = Math.max(0, (p.likes || 1) - 1); k.Cloud.sb.from('likes').delete().eq('post_id', p.ref.sid).eq('user_id', k.Cloud.user.id).then(() => { }); }
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.querySelector('b').textContent = p.likes ? num(p.likes) : 'Like'; bump(b);
      return;
    }
    if (r === 'comment') { k.openComments(p); return; }
    if (r === 'who') { if (window.Social && Social.openUser && p.ref.uid) { close(); setTimeout(() => Social.openUser(p.ref.uid), 200); } return; }
    if (r === 'map') { close(); k.showOnMap(p); return; }
    if (r === 'share') {
      const url = SITE + '#reel=' + encodeURIComponent(p.ref.sid), title = p.text ? p.text.slice(0, 80) : 'A Smoky Reel from ' + (p.a.h || 'the mountains');
      try { if (navigator.share) { await navigator.share({ title, text: p.place ? `${title} · ${p.place.name}` : title, url }); return; } } catch (e) { return; }
      try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast('Sharing is not available here'); }
    }
  }

  /* ---------- open and close ---------- */
  async function open(firstId) {
    if (!K()) return;
    const v = shell(); R.open = true;
    v.hidden = false; v.classList.remove('out'); document.body.classList.add('reels-on');
    if (!R.rows.length) { v.innerHTML = `<header class="rl-top"><button class="rl-x" data-x aria-label="Close Smoky Reels">${ic('back')}</button><h2>Smoky <em>Reels</em></h2></header><div class="rl-load"><i></i><i></i><i></i></div>`; v.querySelector('[data-x]').onclick = () => close(); }
    if (window.Social && Social.Vid) Social.Vid.stop();
    if (location.hash.startsWith('#reel=')) history.replaceState(null, '', location.pathname + location.search); // so Back returns to the app, not out of it
    if (location.hash !== '#reels') history.pushState({ reels: 1 }, '', '#reels');
    const k = K(); if (k.ready && !(k.Cloud && k.Cloud.on)) await Promise.race([k.ready(), new Promise(r => setTimeout(r, 8000))]); // just opened from a link: let sign-in finish first
    await load(!R.rows.length);
    if (!R.open) return;
    R.items = toItems(R.rows, firstId); R.at = 0;
    draw(v);
  }
  function close(fromBack) {
    if (!R.open) return; R.open = false;
    const v = $('#reelsView'); if (io) { io.disconnect(); io = null; }
    v.querySelectorAll('video').forEach(free);
    document.body.classList.remove('reels-on');
    v.classList.add('out'); setTimeout(() => { if (!R.open) { v.hidden = true; v.classList.remove('out'); v.innerHTML = ''; } }, reduce ? 0 : 300);
    if (!fromBack && location.hash === '#reels') history.back();
  }
  addEventListener('popstate', () => { if (R.open && location.hash !== '#reels') close(true); });
  document.addEventListener('visibilitychange', () => { if (!R.open) return; const x = vidAt(R.at); if (!x) return; if (document.hidden) x.pause(); else play(x); });
  addEventListener('keydown', e => { if (!R.open) return; if (e.key === 'Escape') close(); const t = $('#reelsView .rl-track'); if (!t) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); t.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * t.clientHeight, behavior: 'smooth' }); } });

  /* ---------- the Smoky Reels row inside For you: covers only, nothing plays ---------- */
  async function rail(feed) {
    if (!feed || !K() || feed.querySelector('.rl-rail')) return;
    const rows = await load(false); if (!rows.length || feed.querySelector('.rl-rail') || !feed.isConnected) return;
    const k = K(), items = toItems(rows).slice(0, 12);
    const html = `<div class="rl-rail"><div class="rl-rh"><b>${ic('reel')} Smoky <em>Reels</em></b><button data-rr="all">Watch all</button></div><div class="rl-row">${items.map(p => `<button class="rl-card${seen.has(p.ref.sid) ? ' seen' : ''}" data-rr="${esc(p.ref.sid)}" aria-label="Play ${esc(p.a.h)}'s video">${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy" decoding="async">` : ''}<span class="rl-cd">${ic('play', 'sm')}${dur(p.vm && p.vm.dur)}</span><span class="rl-ch">${k.avatar(p.a, 22)}${esc(p.a.h)}</span></button>`).join('')}</div></div>`;
    const posts = feed.querySelectorAll(':scope > .post');
    const after = posts[Math.min(3, posts.length - 1)];
    if (after) after.insertAdjacentHTML('afterend', html); else feed.insertAdjacentHTML('beforeend', html);
    feed.querySelector('.rl-rail').onclick = e => { const b = e.target.closest('[data-rr]'); if (b) open(b.dataset.rr === 'all' ? null : b.dataset.rr); };
  }

  // a shared link like smokieslive.tech/#reel=123 opens straight into that clip
  const linked = () => { const m = location.hash.match(/^#reel=([\w-]+)/); return m && m[1]; };
  function fromLink() { const id = linked(); if (id) setTimeout(() => open(id), 1800); }
  if (document.readyState === 'complete') fromLink(); else addEventListener('load', fromLink);
  addEventListener('hashchange', () => { const id = linked(); if (id && !R.open) open(id); });

  return { open, close, rail, load, get isOpen() { return R.open; } };
})();
window.Reels = Reels;
