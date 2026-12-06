/* =====================================================================
   SAFETY: report and block.
   - Report a post, comment, message or account (a few big reason buttons).
   - Block someone: you stop seeing each other everywhere and they can't
     message you. They are not told. The database enforces it
     (supabase/20_report_block_1.sql to _4), the app only asks.
   - Blocked people list, to unblock.
   - Reports to review: only for moderators (the database decides who),
     with Remove, Ban account, Looks fine and Undo.
   Reaches the app through window.Social (Cloud, sheet, refresh, Inbox).
   ===================================================================== */
const Safety = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'America/New_York';
  const when = t => t ? new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const S = () => window.Social;
  const sb = () => S() && S().Cloud && S().Cloud.sb;
  const me = () => S() && S().Cloud && S().Cloud.user;
  const sheet = (h, f) => S().sheet(h, f);
  const close = () => S().closeSheet();
  const off = e => /function|schema|column|does not exist|relation/i.test((e && e.message) || '');
  const NOT_YET = 'Reporting turns on after the latest database update';

  const REASONS = [
    ['Spam or selling', '📢'],
    ['Mean, bullying or hate', '😠'],
    ['A child at risk', '🛑'],
    ['Nudity or sexual', '🔞'],
    ['Violence or threats', '⚠️'],
    ['Scam or pretending to be someone', '🎭'],
    ['Something else', '💬'],
  ];
  const WHAT = { post: 'this post', comment: 'this comment', message: 'this message', user: 'this account' };

  function signedIn(why) {
    if (me()) return true;
    if (S() && S().Cloud && S().Cloud.on && window.Social.openSignIn) window.Social.openSignIn(why); else toast(why);
    return false;
  }

  /* ---------- report ---------- */
  // kind: post | comment | message | user; id: that thing's id; who: { id, handle } of the person, for "Block them too"
  function report(kind, id, who, after) {
    if (!sb()) return toast('Reporting needs an internet connection');
    if (!signedIn('Sign in to report ' + WHAT[kind] + '.')) return;
    sheet(`<div class="sf"><h4>Report ${WHAT[kind]}</h4><p class="sf-sub">Why are you reporting it? Nobody is told who reported.</p>
      <div class="sf-reasons">${REASONS.map(([r, e], i) => `<button data-r="${i}"><span>${e}</span>${esc(r)}</button>`).join('')}</div>
      <p class="sf-fine">If someone is in danger, call 911 first.</p></div>`, s => {
      s.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
        const r = REASONS[+b.dataset.r][0];
        if (r === 'Something else') return more(kind, id, who, after);
        send(kind, id, who, r, after);
      });
    });
  }
  function more(kind, id, who, after) {
    sheet(`<div class="sf"><h4>Tell us what's wrong</h4><form class="sf-form"><textarea maxlength="280" rows="3" placeholder="A few words help us decide (optional)" aria-label="What's wrong"></textarea><button class="btn primary xl">Send report</button></form></div>`, s => {
      const f = s.querySelector('form'); setTimeout(() => f.querySelector('textarea').focus(), 250);
      f.onsubmit = e => { e.preventDefault(); send(kind, id, who, 'Something else: ' + f.querySelector('textarea').value.trim(), after); };
    });
  }
  async function send(kind, id, who, reason, after) {
    const row = { kind, reason };
    row[{ post: 'post_id', comment: 'comment_id', message: 'message_id', user: 'target_user' }[kind]] = id;
    let { error } = await sb().from('reports').insert(row);
    if (error && kind === 'post' && off(error)) ({ error } = await sb().from('reports').insert({ post_id: id, reason })); // before update 20
    if (error) return toast(off(error) ? NOT_YET : /a lot of reports/i.test(error.message) ? error.message : 'Could not send the report');
    const mine = me() && who && who.id === me().id;
    sheet(`<div class="sf sf-done"><div class="sf-check">✓</div><h4>Thanks for telling us</h4><p class="sf-sub">We review every report, usually within a day. If it breaks the rules, it comes down.</p>
      ${who && who.id && !mine ? `<button class="btn xl sf-block" data-b>🚫 Also block @${esc(who.handle || 'them')}</button>` : ''}<button class="btn primary xl" data-x>Done</button></div>`, s => {
      const b = s.querySelector('[data-b]'); if (b) b.onclick = () => block(who, after);
    });
  }

  /* ---------- block ---------- */
  function block(who, after) {
    if (!sb()) return toast('Blocking needs an internet connection');
    if (!signedIn('Sign in to block someone.')) return;
    const h = esc(who.handle || 'them');
    sheet(`<div class="sf"><div class="sf-big">🚫</div><h4>Block @${h}?</h4>
      <ul class="sf-list"><li>You won't see each other's posts, comments or profile.</li><li>They can't message you or add you as a friend.</li><li>They won't be told. You can unblock any time in More.</li></ul>
      <button class="btn xl sf-danger" data-go>Block @${h}</button><button class="btn xl" data-x>Cancel</button></div>`, s => {
      s.querySelector('[data-go]').onclick = async () => {
        const { error } = await sb().from('blocks').insert({ blocked: who.id });
        if (error && !/duplicate/i.test(error.message)) return toast('Could not block. Try again.');
        close(); toast(`Blocked @${who.handle || 'them'}`);
        refreshAll(); if (after) after();
      };
    });
  }
  async function refreshAll() {
    const so = S(); if (!so) return;
    try { await so.Cloud.loadFeed(); so.refresh(); } catch (e) { }
    try { await so.Inbox.load(); } catch (e) { }
  }
  async function blockedList() {
    if (!sb() || !signedIn('Sign in to see who you blocked.')) return;
    const { data, error } = await sb().rpc('my_blocks');
    if (error && off(error)) {
      // before update 20: the plain list still works, just without names
      const r = await sb().from('blocks').select('blocked, created_at, profiles!blocks_blocked_fkey(handle,name,avatar_url)').eq('blocker', me().id);
      return drawBlocked((r.data || []).map(x => ({ id: x.blocked, created_at: x.created_at, ...(x.profiles || {}) })));
    }
    drawBlocked(data || []);
  }
  function drawBlocked(list) {
    sheet(`<div class="sf"><h4>Blocked people</h4>${list.length ? `<div class="sf-people">${list.map(p => `<div class="sf-person">${face(p, 40)}<div><b>${esc(p.name || p.handle || 'someone')}</b><small>@${esc(p.handle || '')} · blocked ${when(p.created_at)}</small></div><button class="btn" data-u="${esc(p.id)}" data-h="${esc(p.handle || '')}">Unblock</button></div>`).join('')}</div>`
      : '<p class="sf-sub">You haven\'t blocked anyone. To block someone, tap ⋯ on their post, comment or messages.</p>'}<button class="btn xl" data-x>Close</button></div>`, s => {
      s.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
        const { error } = await sb().from('blocks').delete().eq('blocker', me().id).eq('blocked', b.dataset.u);
        if (error) return toast('Could not unblock');
        b.closest('.sf-person').remove(); toast(`Unblocked @${b.dataset.h}`); refreshAll();
      });
    });
  }
  const face = (p, n) => p.avatar_url ? `<span class="av" style="width:${n}px;height:${n}px"><img src="${esc(p.avatar_url)}" alt=""></span>` : `<span class="av" style="width:${n}px;height:${n}px;--c:#4d7c5b"><b style="font-size:${Math.round(n * .36)}px">${esc((p.name || p.handle || '?').slice(0, 1).toUpperCase())}</b></span>`;

  /* ---------- the menu for someone else's thing: Report + Block ---------- */
  function menu(kind, id, who, after) {
    sheet(`<div class="menu"><button data-m="r" class="danger">Report ${WHAT[kind].replace('this ', '')}</button>${who && who.id ? `<button data-m="b" class="danger">Block @${esc(who.handle || 'them')}</button>` : ''}<button data-x>Cancel</button></div>`, s => {
      s.querySelector('[data-m="r"]').onclick = () => report(kind, id, who, after);
      const b = s.querySelector('[data-m="b"]'); if (b) b.onclick = () => block(who, after);
    });
  }

  /* ---------- community rules (also linked from sign-in) ---------- */
  function rules() {
    sheet(`<div class="sf"><h4>Community rules</h4><p class="sf-sub">Smokies Live is for neighbors, families and visitors. Keep it kind and safe.</p>
      <ul class="sf-list"><li>No bullying, hate, threats or harassment.</li><li>No nudity, sexual content or graphic violence.</li><li>No spam, scams or pretending to be someone else.</li><li>Don't share other people's private information.</li><li>Nothing illegal, and no exact locations of wildlife dens or nests.</li></ul>
      <p class="sf-sub">Anything can be reported with ⋯. We review reports within a day and remove what breaks the rules. Accounts that keep breaking them are banned.</p><button class="btn primary xl" data-x>Got it</button></div>`);
  }

  /* ---------- moderators: reports to review ---------- */
  let modState = null; // { mod, open }
  async function status(force) {
    if (!sb() || !me()) return (modState = null);
    if (modState && !force) return modState;
    const { data, error } = await sb().rpc('mod_status');
    modState = error ? { mod: false } : data; return modState;
  }
  async function fillMore(el) { // called each time the More page draws
    const box = el && el.querySelector('[data-safety-mod]'); if (!box) return;
    const st = await status(true); if (!st || !st.mod) { box.innerHTML = ''; return; }
    box.innerHTML = `<button class="uxitem" data-safety="review"><span class="ic">🛡️</span><span class="t"><b>Reports to review</b><small>${st.open ? `${st.open} waiting for you` : 'All caught up'}</small></span>${st.open ? `<i class="cnt sf-cnt">${st.open > 99 ? '99+' : st.open}</i>` : ''}<i>›</i></button>`;
  }
  const KLABEL = { post: 'Post', comment: 'Comment', message: 'Private message', user: 'Account' };
  let tab = 'open';
  async function review() {
    const st = await status(true); if (!st || !st.mod) return toast('Only moderators can open this');
    let v = $('#modView'); if (!v) { v = document.createElement('div'); v.id = 'modView'; document.body.appendChild(v); }
    v.hidden = false; v.classList.remove('out');
    v.innerHTML = `<header class="sf-top"><button class="uxback" data-close aria-label="Back">‹</button><b>Reports</b><span></span></header>
      <div class="sf-tabs" role="tablist"><button data-tab="open" aria-selected="${tab === 'open'}">To review</button><button data-tab="done" aria-selected="${tab === 'done'}">Done (30 days)</button></div><div class="sf-cards"><p class="sf-sub">Loading…</p></div>`;
    v.querySelector('[data-close]').onclick = closeReview;
    v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; review(); });
    const { data, error } = await sb().rpc('mod_reports', { which: tab });
    const box = v.querySelector('.sf-cards');
    if (error) { box.innerHTML = `<p class="sf-sub">Could not load reports: ${esc(error.message)}</p>`; return; }
    const cards = data || [];
    await signPhotos(cards);
    box.innerHTML = cards.length ? cards.map(card).join('') : `<div class="sf-empty"><div class="sf-big">🌲</div><b>${tab === 'open' ? 'All caught up' : 'Nothing handled yet'}</b><p class="sf-sub">${tab === 'open' ? 'No reports waiting. New ones show up here.' : 'Reports you handle stay here for 30 days, in case you want to undo.'}</p></div>`;
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => act(b));
  }
  function closeReview() { const v = $('#modView'); if (!v) return; v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 260); }
  const signed = {};
  async function signPhotos(cards) {
    const need = [...new Set(cards.flatMap(c => [c.snapshot && c.snapshot.image_url, c.snapshot && c.snapshot.video_url]).filter(u => u && u.startsWith('gp:') && !signed[u]))];
    const chat = [...new Set(cards.map(c => c.snapshot && c.snapshot.media_path).filter(u => u && !signed['cm:' + u]))];
    if (need.length) { const { data } = await sb().storage.from('group-photos').createSignedUrls(need.map(u => u.slice(3)), 3600); (data || []).forEach(d => { if (d.signedUrl) signed['gp:' + d.path] = d.signedUrl; }); }
    if (chat.length) { const { data } = await sb().storage.from('chat-media').createSignedUrls(chat, 3600); (data || []).forEach(d => { if (d.signedUrl) signed['cm:' + d.path] = d.signedUrl; }); }
  }
  const media = u => !u ? '' : u.startsWith('gp:') ? (signed[u] || '') : u;
  function card(c) {
    const s = c.snapshot || {}, who = { handle: s.handle, name: s.name, avatar_url: s.avatar_url };
    const text = s.caption || s.body || (c.kind === 'user' ? s.bio : '') || '';
    const chat = s.media_path ? signed['cm:' + s.media_path] || '' : '';
    const img = media(s.image_url) || (s.media_kind === 'photo' ? chat : ''), vid = media(s.video_url) || (s.media_kind === 'video' ? chat : '');
    const state = c.status === 'open' ? (c.gone ? 'Already deleted by the person' : c.hidden ? 'Hidden for now (3 or more people reported it)' : '') : c.status === 'removed' ? (c.banned ? 'Removed · account banned' : 'Removed') : 'Marked as fine';
    const k = esc(c.kind), id = esc(c.id);
    return `<article class="sf-card" data-key="${esc(c.key)}">
      <div class="sf-ch"><span class="sf-kind">${KLABEL[c.kind] || c.kind}${s.in_group ? ' · family group' : ''}</span><small>${when(c.last_at)}</small></div>
      <div class="sf-who">${face(who, 36)}<div><b>${esc(who.name || who.handle || 'someone')}</b><small>@${esc(who.handle || '')}${c.user_reports > 1 ? ` · reported ${c.user_reports} times in all` : ''}${c.banned && c.status === 'open' ? ' · banned' : ''}</small></div></div>
      ${img ? `<img class="sf-img" src="${esc(img)}" alt="" loading="lazy">` : vid ? `<video class="sf-img" src="${esc(vid)}" controls playsinline preload="metadata"></video>` : ''}
      ${s.media_path && !chat ? `<p class="sf-meta">${s.media_kind === 'video' ? 'Video' : 'Photo'} message (already opened or deleted)</p>` : ''}${text ? `<p class="sf-text">${esc(text)}</p>` : ''}${s.place ? `<p class="sf-meta">📍 ${esc(s.place)}</p>` : ''}
      <p class="sf-why"><b>${c.people} ${c.people === 1 ? 'person' : 'people'} reported:</b> ${(c.reasons || []).map(esc).join(' · ')}</p>
      ${state ? `<p class="sf-state">${esc(state)}</p>` : ''}
      <div class="sf-acts">${c.status === 'open'
        ? `${c.kind !== 'user' && !c.gone ? `<button class="btn sf-danger" data-act="remove" data-k="${k}" data-id="${id}">Remove ${c.kind === 'message' ? 'message' : 'it'}</button>` : ''}${c.banned ? '' : `<button class="btn sf-danger" data-act="ban" data-k="${k}" data-id="${id}">Ban account</button>`}<button class="btn" data-act="dismiss" data-k="${k}" data-id="${id}">Looks fine</button>`
        : c.kind === 'message' && c.status === 'removed' && !c.banned ? '<small class="sf-meta">Deleted messages can\'t come back</small>' : `<button class="btn" data-act="restore" data-k="${k}" data-id="${id}">Undo</button>`}</div>
    </article>`;
  }
  async function act(b) {
    const a = b.dataset.act, k = b.dataset.k, id = b.dataset.id;
    if (a === 'ban' && !confirmBan(b)) return;
    b.disabled = true;
    const { error } = await sb().rpc('mod_act', { p_kind: k, p_id: id, p_action: a });
    if (error) { b.disabled = false; return toast('Could not do that: ' + error.message.slice(0, 80)); }
    const el = b.closest('.sf-card'); el.classList.add('sf-gone');
    toast({ remove: 'Removed', ban: 'Account banned. Everything they posted is hidden.', dismiss: 'Marked as fine', restore: 'Undone' }[a]);
    setTimeout(() => { el.remove(); if (!document.querySelector('.sf-card')) review(); }, 380);
    status(true).then(() => { const m = $('#sv-more [data-safety-mod]'); if (m) fillMore($('#sv-more')); });
    refreshAll();
  }
  function confirmBan(b) { // a second tap to confirm, no pop-up dialogs
    if (b.dataset.sure) return true;
    b.dataset.sure = 1; b.textContent = 'Tap again to ban'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Ban account'; } }, 4000);
    return false;
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-safety]'); if (!t) return;
    const w = t.dataset.safety;
    if (w === 'blocked') blockedList(); if (w === 'rules') rules(); if (w === 'review') review();
  });
  addEventListener('hashchange', () => { if (location.hash === '#reports') review(); });
  if (location.hash === '#reports') setTimeout(review, 2500);

  return { report, block, menu, blockedList, rules, review, fillMore, status };
})();
window.Safety = Safety;
