/* =====================================================================
   BUZZ: reposts, #hashtags, @mentions and "Trending in the Smokies".
   - Repost a public post (or repost it with your own words). Friends-only
     and family group posts have no repost button, and the database refuses
     them anyway (supabase/22_reposts_1.sql).
   - Tap a #hashtag: every post with it that you are allowed to see.
   - Tap an @name: that person's profile.
   - Typing @ in a caption or comment suggests people to mention.
   - Trending: hashtags more than one person is using today, plus the most
     talked-about public posts. Only public posts ever count (22_reposts_3.sql).
   Reaches the app through window.Social.kit.
   ===================================================================== */
const Buzz = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const K = () => window.Social && Social.kit;
  const sb = () => K() && K().Cloud.sb;
  const me = () => K() && K().Cloud.user;
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = (k, c) => K().svg(k, c);
  const off = e => /function|schema|column|does not exist|relation|repost_of|hashtags/i.test((e && e.message) || '');
  const friendly = e => /Slow down|Only posts|280 letters|isn't there/.test((e && e.message) || '') ? e.message : null;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = { tags: null, posts: null, at: 0, off: false, busy: null, mod: null };

  /* ---------- reposts ---------- */
  function repost(p, btn) {
    const k = K(); if (!k.signedIn()) return k.needSignIn('Sign in to repost.');
    const target = p.rp || p.ref.sid, done = k.S.myRp.has(target), orig = p.quote || p;
    k.sheet(`<div class="tr-rp"><h4>${done ? 'You reposted this' : 'Repost'}</h4>
      <button class="tr-big" data-r="plain">${svg('repost')}<span><b>${done ? 'Undo repost' : 'Repost'}</b><small>${done ? 'Take it back off your profile and the feed' : 'Share it on the Smokies feed and your profile'}</small></span></button>
      ${done ? '' : `<button class="tr-big" data-r="quote">${svg('pen')}<span><b>Repost with your words</b><small>Add what you think, then share</small></span></button>`}
      <button class="tr-cancel" data-x>Cancel</button></div>`, sh => {
      sh.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { k.closeSheet(); if (b.dataset.r === 'quote') return setTimeout(() => quote(orig, target), 280); plain(target, !done, btn); });
    });
  }
  async function plain(target, on, btn) {
    const k = K(), uid = me().id;
    const { error } = on ? await sb().from('posts').insert({ repost_of: target })
      : await sb().from('posts').delete().eq('user_id', uid).eq('repost_of', target).is('caption', null);
    if (error) {
      if (/duplicate|posts_one_repost/.test(error.message || '')) { k.S.myRp.add(target); return toast('You already reposted this'); }
      return toast(off(error) ? 'Reposts turn on after the next database update' : friendly(error) || 'Could not repost. Try again.');
    }
    if (on) k.S.myRp.add(target); else k.S.myRp.delete(target);
    document.querySelectorAll('.post .rp').forEach(b => { // every copy of this post on screen
      const el = b.closest('.post'); if (!el || (el !== (btn && btn.closest('.post')) && !sameTarget(el, target))) return;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      const n = Math.max(0, (parseInt((b.querySelector('small') || {}).textContent, 10) || 0) + (on ? 1 : -1));
      let sm = b.querySelector('small'); if (n && !sm) { sm = document.createElement('small'); b.appendChild(sm); } if (sm) { if (n) sm.textContent = n; else sm.remove(); }
      b.classList.remove('spin'); void b.offsetWidth; if (on) b.classList.add('spin');
    });
    toast(on ? 'Reposted' : 'Repost removed');
    if (!on) setTimeout(() => k.Cloud.loadFeed().then(() => window.Social && Social.refresh()), 600); // a new repost arrives on its own (live updates)
  }
  const sameTarget = (el, target) => el.dataset.id === 's' + target;
  function quote(orig, target) {
    const k = K();
    k.sheet(`<div class="tr-q"><h4>Repost with your words</h4>
      <textarea maxlength="280" rows="3" placeholder="What do you think? Add #hashtags or @mention someone" aria-label="Your words"></textarea>
      <div class="tr-qmeta"><span class="tr-left">280</span></div>
      ${k.quoteBox(orig)}
      <button class="btn primary xl" data-qgo disabled>${svg('repost', 'sm')} Repost</button></div>`, sh => {
      const t = sh.querySelector('textarea'), go = sh.querySelector('[data-qgo]'), left = sh.querySelector('.tr-left');
      sh.querySelector('.qbox') && sh.querySelector('.qbox').setAttribute('tabindex', '-1');
      t.oninput = () => { const n = 280 - t.value.length; left.textContent = n; left.classList.toggle('low', n < 30); go.disabled = !t.value.trim(); };
      suggest(t); setTimeout(() => t.focus(), 320);
      go.onclick = async () => {
        go.disabled = true; go.textContent = 'Sharing…';
        const { error } = await sb().from('posts').insert({ repost_of: target, caption: t.value.trim().slice(0, 280) });
        if (error) { go.disabled = false; go.innerHTML = `${svg('repost', 'sm')} Repost`; return toast(off(error) ? 'Reposts turn on after the next database update' : friendly(error) || 'Could not repost. Try again.'); }
        k.closeSheet(); toast('Reposted with your words');
        k.Cloud.loadFeed().then(() => window.Social && Social.refresh());
      };
    });
  }

  /* ---------- a full-screen list: a hashtag, trending, or one post ---------- */
  let items = [];
  function shell(title, sub, back) {
    let v = $('#buzzView');
    if (!v) {
      v = document.createElement('div'); v.id = 'buzzView'; v.hidden = true; document.body.appendChild(v);
      v.addEventListener('click', e => {
        if (e.target.closest('[data-bx]')) return close();
        const t = e.target.closest('[data-trow]'); if (t) return openTag(t.dataset.trow);
        const h = e.target.closest('[data-hide]'); if (h) return hideTag(h.dataset.hide);
        const w = e.target.closest('[data-bwrite]'); if (w) { close(); return K().openCreate('write', null, w.dataset.bwrite); }
        if (e.target.closest('.post')) { const a = e.target.closest('[data-act]'); K().onFeedClick(e, items); if (a && /^(map|group|user|viauser)$/.test(a.dataset.act)) close(); }
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !v.hidden && $('#sheetView').hidden) close(); });
    }
    v.hidden = false; v.classList.remove('out');
    v.innerHTML = `<header class="dmtop tr-top"><button class="ib" data-bx aria-label="Back">${svg('back')}</button><div class="tr-h"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div></header><div class="tr-body"><p class="fine tr-wait"><span class="skel"><i></i><i></i><i></i></span></p></div>`;
    return v.querySelector('.tr-body');
  }
  function close() { const v = $('#buzzView'); if (!v || v.hidden) return; if (window.Social && Social.Vid) Social.Vid.stop(); v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; v.classList.remove('out'); }, 260); }
  const cards = list => { items = list; return list.map((x, j) => K().card(x, j)).join(''); };
  async function rowsToItems(rows) { const k = K(); await k.Cloud.fillOriginals(rows); const had = new Set(); return rows.map(k.expandItem).filter(x => x && !had.has(x.id) && had.add(x.id)); }
  const isStory = t => /^story(:\d)?$/.test(t || '');

  async function openTag(tag) {
    tag = String(tag || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30); if (!tag) return;
    const k = K(); if (!k.Cloud.on) return toast('Hashtags need an internet connection');
    const body = shell('#' + esc(tag), 'Posts with this hashtag');
    const { data, error } = await sb().from('post_feed').select('*').contains('hashtags', [tag]).order('created_at', { ascending: false }).limit(60);
    if (!$('#buzzView') || !body.isConnected) return;
    if (error) { body.innerHTML = empty('hash', 'Hashtags are almost here', off(error) ? 'They turn on after the next database update.' : 'Could not load posts. Try again in a moment.'); return; }
    const list = await rowsToItems((data || []).filter(r => !isStory(r.tag) && !r.repost_of || (r.repost_of && r.caption)));
    const people = new Set((data || []).map(r => r.user_id)).size, sub = $('#buzzView .tr-h small');
    if (sub) sub.textContent = list.length ? `${list.length} post${list.length === 1 ? '' : 's'} · ${people} ${people === 1 ? 'person' : 'people'}` : 'No posts yet';
    const write = k.signedIn() ? `<button class="btn primary big tr-write" data-bwrite="#${esc(tag)} ">${svg('pen', 'sm')} Post with #${esc(tag)}</button>` : '';
    body.innerHTML = list.length ? write + cards(list) : empty('hash', `Nobody has used #${esc(tag)} yet`, 'Be the first. Put it in your next post and others can tap it to find yours.') + write;
  }
  async function openPost(id) {
    const k = K(); if (!k.Cloud.on) return;
    const body = shell('Post', '');
    const { data } = await sb().from('post_feed').select('*').eq('id', id).maybeSingle();
    if (!body.isConnected) return;
    if (!data) { body.innerHTML = empty('lock', 'This post isn\'t available', 'The person may have deleted it or made it private.'); return; }
    body.innerHTML = cards(await rowsToItems([data]));
  }
  const empty = (ic, b, p) => `<div class="dmempty tr-empty">${svg(ic, 'big')}<b>${b}</b><p>${p}</p></div>`;

  /* ---------- @names ---------- */
  async function openMention(h) {
    const k = K(); if (!k.Cloud.on) return;
    const { data } = await sb().from('profiles').select('id').eq('handle', String(h).toLowerCase()).maybeSingle();
    if (!data) return toast(`Nobody here goes by @${h}`);
    close(); k.openUser(data.id);
  }
  // typing "@li" in a caption or comment shows people to pick: family in this group first, then friends, then anyone
  function suggest(input, gid) {
    if (!input || input.dataset.bzs) return; input.dataset.bzs = 1;
    let box = null, timer = 0, ask = 0;
    const word = () => { const v = input.value.slice(0, input.selectionStart || 0), m = v.match(/(^|[^a-z0-9_.@])@([a-z0-9._]{0,24})$/i); return m ? m[2] : null; };
    const hide = () => { if (box) { box.remove(); box = null; } };
    const local = q => {
      const k = K(), S = k.S, seen = new Set([me() && me().id]), out = [];
      const add = (id, p) => { if (!id || seen.has(id) || !p || !p.handle) return; const hay = ((p.name || '') + ' ' + p.handle).toLowerCase(); if (q && !hay.includes(q)) return; seen.add(id); out.push({ id, handle: p.handle, name: p.name || p.handle, avatar_url: p.avatar_url }); };
      if (gid) (S.members[gid] || []).forEach(m => add(m.id, { handle: m.h, name: m.name, avatar_url: m.photo }));
      k.Friends.list('friends').forEach(r => add(r.id, r.p));
      if (!gid) (S.remote || []).forEach(r => add(r.user_id, r));
      return out;
    };
    const draw = list => {
      if (!list.length) return hide();
      if (!box) { box = document.createElement('div'); box.className = 'tr-sug'; box.setAttribute('role', 'listbox'); const at = input.closest('form') || input; at.parentNode.insertBefore(box, input.closest('form') ? at : at.nextSibling); }
      box.innerHTML = list.slice(0, 8).map(p => `<button type="button" role="option" data-h="${esc(p.handle)}">${K().avatar(K().authorOf(p), 26)}<span><b>${esc(p.name)}</b><small>@${esc(p.handle)}</small></span></button>`).join('');
      box.querySelectorAll('[data-h]').forEach(b => b.onpointerdown = e => { e.preventDefault(); pick(b.dataset.h); });
    };
    const pick = h => {
      const at = input.selectionStart || 0, v = input.value, before = v.slice(0, at).replace(/@([a-z0-9._]{0,24})$/i, '@' + h + ' ');
      input.value = (before + v.slice(at)).slice(0, input.maxLength > 0 ? input.maxLength : 800); input.setSelectionRange(before.length, before.length);
      input.dispatchEvent(new Event('input', { bubbles: true })); hide(); input.focus();
    };
    input.addEventListener('input', () => {
      const q = word(); clearTimeout(timer); if (q == null) return hide();
      const l = local(q.toLowerCase()); draw(l);
      if (q.length >= 2 && l.length < 5 && !gid) { /* in a family group, only its members are suggested */ const n = ++ask; timer = setTimeout(async () => { const found = await K().findPeople(q); if (n !== ask || word() == null) return; const ids = new Set(l.map(x => x.id)); draw([...l, ...found.filter(p => !ids.has(p.id))]); }, 250); }
    });
    input.addEventListener('blur', () => setTimeout(hide, 150));
  }

  /* ---------- trending ---------- */
  async function load(force) {
    const k = K(); if (!k || !k.Cloud.on || T.off) return;
    if (!force && T.tags && Date.now() - T.at < 5 * 60e3) return;
    if (T.busy) return T.busy;
    T.busy = (async () => {
      const [a, b] = await Promise.all([sb().rpc('trending_tags', { hours: 24 }), sb().rpc('trending_posts', { hours: 48 })]);
      if (a.error && off(a.error)) { T.off = true; return; }
      T.tags = a.data || []; T.at = Date.now();
      const ids = (b.data || []).map(r => r.id);
      if (ids.length) { const { data } = await sb().from('post_feed').select('*').in('id', ids); const at = Object.fromEntries(ids.map((id, i) => [id, i])); T.posts = await rowsToItems((data || []).sort((x, y) => at[x.id] - at[y.id])); }
      else T.posts = [];
    })().finally(() => { T.busy = null; });
    return T.busy;
  }
  // a small card in the For you feed; fills itself in once trending has loaded
  function rail() {
    if (!K() || !K().Cloud.on || T.off) return '';
    if (!T.tags) { load().then(fillRail); return '<div class="tr-rail" data-trrail hidden></div>'; }
    if (!T.tags.length && !(T.posts || []).length) return '';
    return `<div class="tr-rail" data-trrail>${railInner()}</div>`;
  }
  function railInner() {
    const tags = (T.tags || []).slice(0, 5);
    return `<button class="tr-rhead" data-trall><span class="tr-flame">${svg('hash', 'sm')}</span><b>Trending in the Smokies</b><span class="tr-see">See all ›</span></button>
      ${tags.length ? `<div class="tr-chips">${tags.map((t, i) => `<button data-tag="${esc(t.tag)}" style="--i:${i}"><b>#${esc(t.tag)}</b><small>${t.people} people</small></button>`).join('')}</div>`
        : `<p class="tr-quiet">Popular posts today are in See all. Add a #hashtag to your post to start a trend.</p>`}`;
  }
  function fillRail() { document.querySelectorAll('[data-trrail]').forEach(el => { if (!T.tags || (!T.tags.length && !(T.posts || []).length)) return el.remove(); el.innerHTML = railInner(); el.hidden = false; }); }

  async function open() {
    const body = shell('Trending in the Smokies', 'What people around here are posting about');
    await load(true);
    if (!body.isConnected) return;
    if (T.off) { body.innerHTML = empty('hash', 'Trending is almost here', 'It turns on after the next database update.'); return; }
    if (T.mod == null) { const { data } = await sb().rpc('is_moderator'); T.mod = !!data; }
    const tags = T.tags || [], posts = T.posts || [];
    const list = tags.length ? `<ol class="tr-list">${tags.map((t, i) => `<li style="--i:${i}"><button class="tr-row" data-trow="${esc(t.tag)}"><span class="tr-n">${i + 1}</span><span class="tr-t"><b>#${esc(t.tag)}</b><small>${t.people} people · ${t.posts} post${t.posts === 1 ? '' : 's'}</small></span><span class="tr-go">›</span></button>${T.mod ? `<button class="tr-hide" data-hide="${esc(t.tag)}">Hide from trending</button>` : ''}</li>`).join('')}</ol>`
      : `<div class="tr-none">${svg('hash', 'big')}<b>Nothing is trending yet</b><p>Put a #hashtag in your post, like <button class="htag" data-tag="sunrise">#sunrise</button> or <button class="htag" data-tag="wildlife">#wildlife</button>. When a few people use the same one, it shows up here.</p></div>`;
    body.innerHTML = `<h3 class="tr-sec">Hashtags today</h3>${list}${posts.length ? `<h3 class="tr-sec">Popular posts</h3>${cards(posts)}` : ''}<p class="fine tr-how">Only posts shared with everyone count. Family group and friends-only posts never show up here.</p>`;
  }
  async function hideTag(tag) {
    const { error } = await sb().rpc('mod_hide_tag', { t: tag, hide: true });
    if (error) return toast('Could not hide it');
    toast(`#${tag} is off the trending list`); T.at = 0; open();
  }

  // #tags, @names and the trending card work anywhere they appear
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tag]'); if (t && t.closest('.post, .cm, .tr-rail, .tr-none, #buzzView, #sheetView')) { e.preventDefault(); e.stopPropagation(); if (t.closest('#sheetView') && K()) K().closeSheet(); return openTag(t.dataset.tag); }
    const m = e.target.closest('[data-men]'); if (m) { e.preventDefault(); e.stopPropagation(); if (m.closest('#sheetView') && K()) K().closeSheet(); return openMention(m.dataset.men); }
    if (e.target.closest('[data-trall]')) { e.preventDefault(); return open(); }
  }, true);

  return { repost, openTag, openMention, openPost, suggest, rail, open, load, close, tags: () => T.tags || [] };
})();
window.Buzz = Buzz;
