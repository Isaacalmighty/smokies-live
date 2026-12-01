/* =====================================================================
   PUBLIC GROUPS: hiking, fishing, yard sales, church... anyone can find
   and read them, members post, joining is one tap.
   - Family groups are untouched: private, invite only. They show here
     under "Your groups" but never in Discover.
   - New and renamed public groups wait for a moderator's OK
     (supabase/47_public_groups_*.sql enforces it). No group chat in
     public groups, and posting doesn't ping every member.
   - Once you've joined, the group lives in the Feed's group tabs like a
     family group does (social.js draws it).
   Reaches the app through window.Social (Cloud, S, sheet, setScope).
   ===================================================================== */
const Groups = (() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SITE = 'https://smokieslive.tech/';
  const TOPICS = [['outdoors', '🥾', 'Outdoors'], ['fishing', '🎣', 'Fishing'], ['hunting', '🦌', 'Hunting'], ['swap', '🏷️', 'Yard sales'], ['photos', '📷', 'Photos'], ['help', '🤝', 'Help'], ['food', '🍳', 'Food'], ['faith', '⛪', 'Church'], ['history', '🕰️', 'History'], ['sports', '🏈', 'Sports'], ['pets', '🐾', 'Pets'], ['family', '👨‍👩‍👧', 'Parents'], ['other', '✨', 'Other']];
  const TOPIC = Object.fromEntries(TOPICS.map(t => [t[0], t]));
  const EMO = ['🥾', '🎣', '🏷️', '📷', '🤝', '🍳', '⛪', '🕰️', '🦌', '🏈', '🐾', '🌸', '🚙', '🎸', '🧶', '🏕️'];
  const COL = ['#3f8f4f', '#3a7ca5', '#d9772b', '#8a5ad9', '#c94f5a', '#e0a33a', '#5a8fd9', '#8b6b4a'];
  const TOWNS = ['', 'Sevierville', 'Pigeon Forge', 'Gatlinburg', 'Wears Valley', 'Townsend', 'Cosby', 'Kodak', 'Seymour', 'Strawberry Plains', 'Dandridge', 'Jefferson City', 'Newport', 'Maryville', 'Knoxville'];

  const G = { list: [], loaded: false, loading: null, off: false, mod: false, q: '', topic: 'all', stack: [], posts: {}, uid: undefined };
  const So = () => window.Social;
  const C = () => So() && So().Cloud;
  const me = () => { const c = C(); return c && c.user ? c.user.id : null; };
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const n = (x, one, many) => `${(+x || 0).toLocaleString()} ${(+x === 1) ? one : (many || one + 's')}`;
  const byId = id => G.list.find(g => g.id === id);
  const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : s < 604800 ? Math.round(s / 86400) + 'd' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

  /* ---------- data ---------- */
  function load(force) {
    const c = C(); if (!c || !c.on) return Promise.resolve(false);
    if (G.loading && !force) return G.loading;
    G.loading = (async () => {
      const [pg, md] = await Promise.all([c.sb.rpc('public_groups'), c.user ? c.sb.rpc('is_moderator') : { data: false }]);
      if (pg.error) { G.off = true; G.loaded = true; return false; }
      G.off = false; G.list = pg.data || []; G.mod = md.data === true; G.loaded = true; G.uid = me();
      return true;
    })().finally(() => { G.loading = null; });
    return G.loading;
  }
  const count = id => { const g = byId(id); return g ? g.members : 0; };
  const famGroups = () => ((So() && So().S.groups) || []).filter(g => g.visibility !== 'public');

  /* ---------- the screen ---------- */
  function view() {
    let v = $('#grpView'); if (v) return v;
    v = document.createElement('section'); v.id = 'grpView'; v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Groups');
    document.body.appendChild(v);
    v.addEventListener('click', onClick); v.addEventListener('input', onInput); v.addEventListener('change', onInput);
    return v;
  }
  function open(page) {
    const v = view(); G.stack = [page || { p: 'dir' }];
    v.hidden = false; v.classList.remove('out'); render(true);
    load(true).then(() => render(false));
  }
  function push(page) { G.stack.push(page); render(true); }
  function back() { if (G.stack.length > 1) { G.stack.pop(); render(true, true); } else close(); }
  function close() {
    const v = $('#grpView'); if (!v || v.hidden) return; v.classList.add('out');
    setTimeout(() => { if (v.classList.contains('out')) { v.hidden = true; v.classList.remove('out'); v.innerHTML = ''; } }, 260);
    if (/^#group/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  }
  function render(anim, rev) {
    const v = view(), top = G.stack[G.stack.length - 1]; if (!top) return;
    const keepY = !anim && v.querySelector('.bz-page') ? v.querySelector('.bz-page').scrollTop : 0;
    v.innerHTML = `<div class="bz-page${anim && !reduce ? (rev ? ' back' : ' in') : ''}">${{ dir: dirHTML, group: groupHTML, make: makeHTML }[top.p](top)}</div>`;
    v.querySelector('.bz-page').scrollTop = keepY;
  }
  const head = (title, right = '') => `<header class="bz-top"><button class="bz-ib" data-a="back" aria-label="Back">‹</button><b>${esc(title)}</b>${right || '<span class="bz-sp"></span>'}</header>`;
  const tile = (g, cls = '') => `<span class="gp-tile ${cls}" style="--c:${esc(g.color || '#3f8f4f')}">${esc(g.emoji || '🏕️')}</span>`;

  function card(g, i) {
    const busy = g.posts_week ? `${n(g.posts_week, 'post')} this week` : g.last_post ? 'Last post ' + ago(g.last_post) : 'New';
    return `<div class="gp-card" style="animation-delay:${Math.min(i, 10) * 45}ms"><button class="gp-main" data-a="group" data-id="${g.id}">${tile(g)}
      <span class="t"><b>${esc(g.name)}</b><small>${n(g.members, 'member')} · ${busy}${g.town ? ' · ' + esc(g.town) : ''}</small>${g.about ? `<em>${esc(g.about)}</em>` : ''}</span></button>
      ${g.joined ? `<button class="gp-join on" data-a="go" data-id="${g.id}">Open</button>` : g.status === 'live' ? `<button class="gp-join" data-a="join" data-id="${g.id}">Join</button>` : ''}</div>`;
  }
  function dirHTML() {
    const c = C(), on = c && c.on, right = `<button class="bz-add" data-a="make">+ Start one</button>`;
    if (!on) return head('Groups') + `<div class="bz-body"><div class="bz-empty"><span>🥾</span><b>Groups</b><p>Hiking, fishing, yard sales and more. This needs the full Smokies Live site with accounts switched on.</p></div></div>`;
    if (!G.loaded) return head('Groups', right) + `<div class="bz-body"><div class="bz-load"><i></i><i></i><i></i></div></div>`;
    if (G.off) return head('Groups') + `<div class="bz-body"><div class="bz-empty"><span>🛠️</span><b>Almost ready</b><p>Public groups switch on once the database update is in. Check back soon.</p></div></div>`;
    const words = G.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = g => (G.topic === 'all' || g.topic === G.topic) && words.every(w => `${g.name} ${g.about || ''} ${g.town || ''} ${(TOPIC[g.topic] || [])[2] || ''}`.toLowerCase().includes(w));
    const live = G.list.filter(g => g.status === 'live');
    const mine = live.filter(g => g.joined), fam = famGroups();
    const disc = live.filter(g => !g.joined && match(g)).sort((a, b) => (b.posts_week - a.posts_week) || (b.members - a.members) || a.name.localeCompare(b.name));
    const pend = G.list.filter(g => G.mod ? g.status !== 'live' : (g.status === 'pending' && g.created_by === me()));
    const down = G.mod ? [] : G.list.filter(g => g.status === 'hidden' && g.created_by === me());
    const topics = [['all', '', 'All'], ...TOPICS.filter(t => live.some(g => g.topic === t[0]))];
    return head('Groups', right) + `<div class="bz-body">
      ${mine.length || fam.length ? `<div class="bz-sec first"><div class="bz-eye">Your groups</div><div class="gp-mine">${[...fam.map(g => ({ ...g, fam: 1 })), ...mine].map((g, i) => `<button data-a="go" data-id="${g.id}" style="animation-delay:${i * 40}ms">${tile(g, 'sm')}<b>${esc(g.name)}</b><small>${g.fam ? '🔒 Family' : n(g.members, 'member')}</small></button>`).join('')}</div></div>` : ''}
      ${pend.length ? `<div class="bz-sec"><div class="bz-eye hot">${G.mod ? `Needs a look · ${pend.length}` : 'Waiting for a moderator'}</div>${pend.map(g => `<div class="bz-rev">${card(g, 0)}${G.mod ? `${g.status === 'hidden' ? `<p class="bz-fine">🚫 ${esc(g.note || 'Taken down')}</p>` : ''}<div class="acts"><button class="bz-btn go" data-a="review" data-id="${g.id}" data-s="live">${g.status === 'hidden' ? 'Bring it back' : 'Approve'}</button>${g.status === 'hidden' ? '' : `<button class="bz-btn" data-a="review" data-id="${g.id}" data-s="hidden">Take down</button>`}</div>` : '<p class="bz-fine">Only members see it for now.</p>'}</div>`).join('')}${G.mod ? '<p class="bz-fine">Groups hide themselves when 3 people report them. Check the Reports page for what they said, then bring back anything that\'s fine. Leave down anything selling followers, spam, hate, or pretending to be a business or office it isn\'t.</p>' : ''}</div>` : ''}
      ${down.map(g => `<div class="bz-note static"><span>🚫</span><span><b>${esc(g.name)} isn't public</b><small>${esc(g.note || 'A moderator turned it down.')}</small></span></div>`).join('')}
      <button class="bz-own gp-start" data-a="make"><span>✨</span><span><b>Start a group for your community</b><small>A hobby, a church, a school, your road or your town. It goes up right away, and anyone can find it and join.</small></span><i>›</i></button>
      <div class="bz-sec"><div class="bz-eye">Discover</div>
      <label class="bz-search"><span>⌕</span><input type="search" data-in="q" placeholder="Search groups: hiking, fishing, Kodak…" value="${esc(G.q)}" enterkeyhint="search" aria-label="Search groups"></label>
      ${topics.length > 2 ? `<div class="bz-chips">${topics.map(([k, ic, l]) => `<button data-a="topic" data-k="${k}" aria-pressed="${G.topic === k}">${ic ? ic + ' ' : ''}${esc(l)}</button>`).join('')}</div>` : ''}
      <div class="gp-list">${disc.length ? disc.map(card).join('') : live.length && (words.length || G.topic !== 'all') ? `<p class="bz-fine pad">No groups match. <button class="bz-lnk" data-a="make">Start one?</button></p>` : `<div class="bz-empty sm"><span>🌱</span><b>${mine.length ? 'No other public groups yet' : 'No public groups yet'}</b><p>Be the first. Start one for your hobby, church, school or road, and your neighbors can join.</p><button class="bz-btn go" data-a="make">Start a group</button></div>`}</div></div>
      <p class="bz-fine pad">Public groups can be read by anyone. Family groups stay private and never show up here.</p></div>`;
  }

  /* ---------- one group, before you join ---------- */
  async function loadPosts(id) {
    const c = C(); if (!c || !c.on) return;
    const { data } = await c.sb.from('post_feed').select('id,user_id,caption,image_url,created_at,handle,name,avatar_url,like_count,comment_count').eq('group_id', id).order('created_at', { ascending: false }).limit(30);
    G.posts[id] = data || []; render(false);
  }
  function groupHTML(top) {
    const g = byId(top.id);
    if (!g) return head('Group') + `<div class="bz-body">${G.loaded ? '<div class="bz-empty"><span>🔍</span><b>This group isn\'t available</b><p>It may have been deleted or be waiting for a moderator.</p></div>' : '<div class="bz-load"><i></i><i></i><i></i></div>'}</div>`;
    if (!G.posts[g.id]) { G.posts[g.id] = null; loadPosts(g.id); }
    const ps = G.posts[g.id], face = p => p.avatar_url ? `<span class="av"><img src="${esc(p.avatar_url)}" alt=""></span>` : `<span class="av e">${esc((p.name || p.handle || '?').slice(0, 1).toUpperCase())}</span>`;
    return head(g.name, `<button class="bz-ib" data-a="share" data-id="${g.id}" aria-label="Share">↗</button>`) + `<div class="bz-body">
      <div class="gp-hero" style="--c:${esc(g.color)}">${tile(g, 'big')}<h2>${esc(g.name)}</h2><p class="gp-meta">🌐 Public group · ${n(g.members, 'member')}${g.town ? ' · ' + esc(g.town) : ''}</p>
        ${g.about ? `<p class="gp-about">${esc(g.about)}</p>` : ''}
        ${g.joined ? `<button class="bz-btn go wide big" data-a="go" data-id="${g.id}">Open the group</button>` : `<button class="bz-btn go wide big" data-a="join" data-id="${g.id}">Join group</button><p class="bz-fine">Joining is free. Members can post, comment and like. You can leave any time.</p>`}</div>
      <div class="bz-sec"><div class="bz-eye">Recent posts</div>
        ${ps === null ? '<div class="bz-load"><i></i><i></i><i></i></div>' : ps.length ? `<div class="gp-posts">${ps.map((p, i) => `<div class="gp-post" style="animation-delay:${Math.min(i, 8) * 40}ms"><div class="who">${face(p)}<b>${esc(p.name || p.handle)}</b><small>${ago(p.created_at)}</small></div>${p.caption ? `<p>${esc(p.caption)}</p>` : ''}${p.image_url && !p.image_url.startsWith('gp:') ? `<img src="${esc(p.image_url)}" alt="" loading="lazy">` : ''}<small class="cnt">${p.like_count ? '♥ ' + p.like_count : ''}${p.comment_count ? ' · 💬 ' + p.comment_count : ''}</small></div>`).join('')}</div>` : `<p class="bz-fine pad">No posts yet. ${g.joined ? '' : 'Join and be the first.'}</p>`}
      </div>
      <p class="bz-fine pad">${g.created_by === me() ? 'You started this group. Share it so neighbors can find it.' : `Started by ${esc(g.owner_name || 'a neighbor')}. <button class="bz-lnk" data-a="report" data-id="${g.id}">Report this group</button>`}</p></div>`;
  }

  /* ---------- start a group ---------- */
  function makeHTML(top) {
    const d = top.d;
    return head('New public group', `<button class="bz-add" data-a="save">${top.busy ? 'Starting…' : 'Start'}</button>`) + `<div class="bz-body bz-form">
      <p class="bz-lead">A group anyone can find and join, for a hobby, a church, a school or your road. It shows up right away.</p>
      <div class="gp-prev" style="--c:${esc(d.color)}">${tile(d, 'big')}<b>${esc(d.name || 'Your group')}</b></div>
      <label class="bz-f">Group name<input data-in="name" maxlength="40" value="${esc(d.name)}" placeholder="Kodak Trail Runners" autocomplete="off"></label>
      <div class="bz-f">Picture<div class="gp-emo">${EMO.map(e => `<button data-a="emo" data-k="${e}" aria-pressed="${d.emoji === e}">${e}</button>`).join('')}</div>
        <div class="gp-cols">${COL.map(c => `<button data-a="col" data-k="${c}" aria-pressed="${d.color === c}" style="--c:${c}" aria-label="Color"></button>`).join('')}</div></div>
      <label class="bz-f">What it's about<select data-in="topic">${TOPICS.map(([k, ic, l]) => `<option value="${k}"${d.topic === k ? ' selected' : ''}>${ic} ${l}</option>`).join('')}</select></label>
      <label class="bz-f">Say a little more<textarea data-in="about" maxlength="400" rows="3" placeholder="Who it's for and what to post here.">${esc(d.about)}</textarea></label>
      <label class="bz-f">Town (optional)<select data-in="town">${TOWNS.map(t => `<option value="${t}"${t === d.town ? ' selected' : ''}>${t || 'Anywhere around the Smokies'}</option>`).join('')}</select></label>
      <button class="bz-btn go wide big" data-a="save">${top.busy ? 'Starting…' : 'Start the group'}</button>
      <p class="bz-fine">Everything posted is public. For family photos, use a private family group instead. You run the group: you can remove posts and people. Groups that break the rules get taken down.</p></div>`;
  }
  async function save(top) {
    const d = top.d, c = C(); if (top.busy) return;
    if (d.name.trim().length < 3) return toast('Give the group a name');
    top.busy = true; render(false);
    const r = await c.sb.rpc('create_public_group', { gname: d.name.trim(), gemoji: d.emoji, gcolor: d.color, gtopic: d.topic, gabout: d.about.trim(), gtown: d.town });
    top.busy = false;
    if (r.error) { render(false); return toast(r.error.message.slice(0, 90)); }
    await Promise.all([load(true), c.loadGroups()]);
    const live = r.data && r.data.status === 'live';
    G.stack = live && r.data.id ? [{ p: 'dir' }, { p: 'group', id: r.data.id }] : [{ p: 'dir' }]; render(true, true);
    toast(live ? 'Your group is up. Share it so neighbors can join.' : 'Sent. We\'ll take a look soon.');
  }

  /* ---------- joining, sharing, about, reporting ---------- */
  async function join(id) {
    const c = C(); if (!c || !c.on) return;
    if (!me()) { close(); return So().openSignIn('Sign in to join groups.'); }
    const r = await c.sb.rpc('join_public_group', { gid: id });
    if (r.error) return toast(r.error.message.slice(0, 90));
    const g = byId(id); if (g) { g.joined = true; g.members++; }
    await c.loadGroups(); await c.loadFeed(); toast(`Welcome to ${g ? g.name : 'the group'}`); go(id);
  }
  function go(id) { close(); So().setScope(id); }
  async function share(g) {
    const url = SITE + '#group=' + g.id;
    try { if (navigator.share) return await navigator.share({ title: g.name, text: `Join ${g.name} on Smokies Live`, url }); } catch (e) { return; }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast(url); }
  }
  async function about(g0) {
    const so = So(), c = C(); if (!G.loaded) await load();
    const g = { ...g0, ...(byId(g0.id) || {}) }, owner = g.created_by === me() || g0.role === 'owner';
    let mem = [];
    if (owner) { const { data } = await c.sb.from('group_members').select('user_id, role, profiles(handle, name)').eq('group_id', g.id).order('joined_at', { ascending: false }).limit(200); mem = data || []; }
    so.sheet(`<div class="gp-sheet"><div class="gp-hero sm" style="--c:${esc(g.color)}">${tile(g, 'big')}<h4>${esc(g.name)}</h4><p class="gp-meta">🌐 Public · ${n(g.members, 'member')}${g.town ? ' · ' + esc(g.town) : ''}</p>${g.about ? `<p class="gp-about">${esc(g.about)}</p>` : ''}</div>
      <ul class="gp-rules"><li>Anyone can read what's posted here.</li><li>Be kind. No selling followers, spam or hate.</li><li>Selling one thing? The Marketplace is made for it.</li></ul>
      ${owner && mem.length > 1 ? `<div class="gp-mem"><div class="bz-eye">Members</div>${mem.filter(m => m.user_id !== me()).slice(0, 100).map(m => `<div class="gp-m"><b>${esc((m.profiles || {}).name || (m.profiles || {}).handle || 'Member')}</b><small>@${esc((m.profiles || {}).handle || '')}</small><button class="bz-lnk del" data-rm="${m.user_id}">Remove</button></div>`).join('')}<p class="bz-fine">Removed people can't join again.</p></div>` : ''}
      <div class="menu"><button data-m="share">↗ Share the group</button>${owner ? '<button data-m="del" class="danger">Delete group</button>' : '<button data-m="leave" class="danger">Leave group</button><button data-m="report" class="danger">Report group</button>'}${G.mod && !owner ? '<button data-m="down" class="danger">Take down (moderator)</button>' : ''}<button data-x>Close</button></div></div>`, s => {
      const q = k => s.querySelector(`[data-m="${k}"]`);
      q('share').onclick = () => share(g);
      s.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if (!confirm('Remove this person from the group? They won\'t be able to join again.')) return; const { error } = await c.sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', b.dataset.rm); if (error) return toast('Could not remove'); b.closest('.gp-m').remove(); toast('Removed'); });
      if (q('leave')) q('leave').onclick = async () => { await c.sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', me()); await c.loadGroups(); await c.loadFeed(); so.closeSheet(); so.setScope('public'); load(true); toast('You left ' + g.name); };
      if (q('del')) q('del').onclick = async () => { if (!confirm(`Delete ${g.name} and every post in it, for everyone? This can't be undone.`)) return; const { error } = await c.sb.from('groups').delete().eq('id', g.id); if (error) return toast('Could not delete'); await c.loadGroups(); await c.loadFeed(); so.closeSheet(); so.setScope('public'); load(true); toast('Group deleted'); };
      if (q('report')) q('report').onclick = () => report(g);
      if (q('down')) q('down').onclick = async () => { const why = prompt('Reason, shown to the owner:', 'Breaks the community rules'); if (why === null) return; const r = await c.sb.rpc('review_group', { gid: g.id, new_status: 'hidden', why }); if (r.error) return toast(r.error.message); so.closeSheet(); load(true); toast('Taken down'); };
    });
  }
  const REASONS = [['Spam or selling followers', '📢'], ['Hate, bullying or threats', '😠'], ['Nudity or sexual', '🔞'], ['Scam or pretending to be someone', '🎭'], ['Something else', '💬']];
  function report(g) {
    const so = So(), c = C(); if (!me()) return so.openSignIn('Sign in to report a group.');
    so.sheet(`<div class="sf"><h4>Report ${esc(g.name)}</h4><p class="sf-sub">What's wrong with this group? Nobody is told who reported. To report one post, tap ⋯ on the post.</p>
      <div class="sf-reasons">${REASONS.map(([r, e], i) => `<button data-r="${i}"><span>${e}</span>${esc(r)}</button>`).join('')}</div></div>`, s => {
      s.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
        const why = REASONS[+b.dataset.r][0];
        let { data, error } = await c.sb.rpc('report_group', { gid: g.id, why });
        if (error && /report_group|function/i.test(error.message) && !/lot of reports|own group/i.test(error.message)) // before update 48
          ({ error } = await c.sb.from('reports').insert({ kind: 'user', target_user: g.created_by, reason: `Group "${g.name}" (${g.id}): ${why}` }));
        so.closeSheet();
        if (error) return toast(/lot of reports|own group|isn't available/i.test(error.message) ? error.message : 'Could not send the report');
        toast(data === 'already' ? 'You already reported this group. Thanks.' : 'Thanks. A moderator will take a look.');
        if (data === 'hidden') { await load(true); G.stack = [{ p: 'dir' }]; render(true, true); }
      });
    });
  }

  /* ---------- taps ---------- */
  async function onClick(e) {
    const el = e.target.closest('[data-a]'); if (!el) return;
    const a = el.dataset.a, id = el.dataset.id, top = G.stack[G.stack.length - 1], c = C();
    if (!reduce) { el.classList.remove('bz-pop'); void el.offsetWidth; el.classList.add('bz-pop'); }
    if (a === 'back') return back();
    if (a === 'topic') { G.topic = el.dataset.k; return render(false); }
    if (a === 'group') return push({ p: 'group', id });
    if (a === 'go') return go(id);
    if (a === 'join') { el.disabled = true; el.textContent = 'Joining…'; return join(id); }
    if (a === 'share') return share(byId(id));
    if (a === 'report') return report(byId(id));
    if (a === 'make') { if (!me()) { close(); return So().openSignIn('Sign in to start a group.'); } return push({ p: 'make', d: { name: '', emoji: EMO[0], color: COL[0], topic: 'outdoors', about: '', town: '' } }); }
    if (a === 'review') { const why = el.dataset.s === 'hidden' ? prompt('Reason, shown to the owner (optional):', 'This group doesn\'t fit Smokies Live.') : null; if (el.dataset.s === 'hidden' && why === null) return; const r = await c.sb.rpc('review_group', { gid: id, new_status: el.dataset.s, why }); if (r.error) return toast('Could not change it: ' + r.error.message); toast(el.dataset.s === 'live' ? 'Approved. It\'s public now.' : 'Turned down'); await load(true); return render(false); }
    if (top && top.p === 'make') {
      if (a === 'emo') { top.d.emoji = el.dataset.k; return render(false); }
      if (a === 'col') { top.d.color = el.dataset.k; return render(false); }
      if (a === 'save') return save(top);
    }
  }
  function onInput(e) {
    const k = e.target.dataset.in, top = G.stack[G.stack.length - 1]; if (!k || !top) return;
    if (top.p === 'dir' && k === 'q') { G.q = e.target.value; clearTimeout(G._qt); G._qt = setTimeout(() => { const pos = e.target.selectionStart; render(false); const i = $('#grpView [data-in="q"]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (er) { } } }, 220); return; }
    if (top.d && k in top.d) { top.d[k] = e.target.value; if (k === 'name') { const b = $('#grpView .gp-prev b'); if (b) b.textContent = e.target.value || 'Your group'; } }
  }

  /* ---------- wiring ---------- */
  function route() {
    const h = decodeURIComponent(location.hash || ''); if (!h.startsWith('#group')) return;
    const id = h.split('=')[1];
    const run = () => { const so = So(); if (id && so && so.S.groups.some(g => g.id === id)) { history.replaceState(null, '', location.pathname + location.search); return so.setScope(id); } open(id ? { p: 'group', id } : { p: 'dir' }); };
    G.loaded ? run() : load().then(run);
  }
  function boot() {
    document.addEventListener('click', e => {
      const el = e.target.closest('[data-pgroups]'); if (!el || el.closest('#grpView')) return;
      e.preventDefault(); e.stopPropagation(); const v = el.dataset.pgroups; v ? open({ p: 'group', id: v }) : open();
    }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape' && $('#grpView') && !$('#grpView').hidden) back(); });
    addEventListener('hashchange', route);
    let tries = 0;
    const wait = setInterval(() => { const c = C(); if (c && c.on) { clearInterval(wait); load().then(route); } else if (++tries > 60) { clearInterval(wait); } }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  function start() { open(); if (!me()) { close(); return So().openSignIn('Sign in to start a group.'); } push({ p: 'make', d: { name: '', emoji: EMO[0], color: COL[0], topic: 'outdoors', about: '', town: '' } }); }
  return { G, open, start, close, load, count, share, about };
})();
window.Groups = Groups;
