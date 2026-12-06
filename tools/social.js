/* =====================================================================
   SOCIAL: an Instagram-style layer over the map. Home feed, stories,
   posting with a photo and a place, profiles, activity. Every post can
   be seen on the map. Storage is behind one small interface, so the
   device-only store can be swapped for a shared backend later.
   ===================================================================== */
const Social = (() => {
  const SITE = 'https://smokieslive.tech/';
  // Supabase project (public URL and anon key; data is protected by row-level security). Empty = device-only mode.
  const SUPA = { url: 'https://uamuqhkpbszogmdusfqr.supabase.co', key: 'sb_publishable_Y0fiNms2M0TI1Ph_ITWk0Q_hk2TS848' };
  const SUPA_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.79.0/dist/umd/supabase.js';
  const S = { showPins: (() => { try { return localStorage.getItem('sl-userpins') === '1'; } catch (e) { return false; } })(), view: 'map', posts: [], likes: {}, saved: {}, comments: {}, me: null, stories: [], storyAt: 0, pins: [], seen: 0, news: [], freshNews: new Set(), votes: {}, rvotes: {}, filter: 'all', nsec: 'all', nsrc: '', here: null, groups: [], scope: 'public', signed: {}, members: {}, wall: true, orig: {}, myRp: new Set() };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // #hashtags and @names in people's words become buttons. The words are escaped first, and a tag or
  // name can only hold letters, numbers, _ and ., so nothing else can sneak into the page.
  const rich = t => esc(t).replace(/(^|[^a-z0-9_&#])#([a-z][a-z0-9_]{1,29})/gi, (m, a, h) => `${a}<button class="htag" data-tag="${h.toLowerCase()}">#${h}</button>`)
    .replace(/(^|[^a-z0-9_.@])@([a-z0-9._]{2,24})/gi, (m, a, h) => { const n = h.replace(/\.+$/, ''); return n.length < 2 ? m : `${a}<button class="men" data-men="${n.toLowerCase()}">@${n}</button>${h.slice(n.length)}`; });
  const ago = iso => { if (!iso) return ''; const s = (Date.now() - new Date(iso)) / 1000; if (s < 0) return 'upcoming'; if (s < 60) return 'now'; if (s < 3600) return Math.round(s / 60) + 'm'; if (s < 86400) return Math.round(s / 3600) + 'h'; if (s < 7 * 86400) return Math.round(s / 86400) + 'd'; return new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }); };
  const I = { // 24px line icons
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20"/>',
    plus: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>',
    heart: '<path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    comment: '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.6A8.5 8.5 0 1 1 20.5 11.5z"/>',
    send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
    save: '<path d="M6 3h12v18l-6-4.5L6 21z"/>',
    pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    pen: '<path d="M4.5 19.5l1.2-4.6L15.6 5a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L9.1 18.3z"/><path d="M13.8 6.8l3.4 3.4"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.6"/>',
    grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
    locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
    users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M15.5 5.2a3.3 3.3 0 0 1 0 6.6M17.5 14.2a6 6 0 0 1 4 5.8"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3z"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    repost: '<path d="M4 9.5V8a3 3 0 0 1 3-3h11.5M15.5 2l3 3-3 3"/><path d="M20 14.5V16a3 3 0 0 1-3 3H5.5M8.5 22l-3-3 3-3"/>',
    hash: '<path d="M9.5 3.5 7.5 20.5M16.5 3.5l-2 17M4 9h16.5M3.5 15H20"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
    eyeoff: '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 8.5 4 9.5 6a13 13 0 0 1-2.7 3.4M6.6 6.6C4.4 8 3 10.2 2.5 12c1 2 4.5 6 9.5 6 1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
  };
  const svg = (k, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

  /* ---------- storage: device-only for now (IndexedDB, falls back to memory) ---------- */
  const Store = (() => {
    let dbp = null; const mem = {};
    // if IndexedDB never answers (seen in some embedded and headless browsers), fall back to memory after 2.5 s
    const open = () => dbp || (dbp = Promise.race([new Promise((_, rej) => setTimeout(() => rej(new Error('idb timeout')), 2500)), new Promise((res, rej) => { try { const r = indexedDB.open('smokies-social', 1); r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } })]));
    const tx = async (mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction('kv', mode); const st = t.objectStore('kv'); const q = fn(st); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
    return {
      async get(k, dflt) { try { const v = await tx('readonly', s => s.get(k)); return v === undefined ? dflt : v; } catch (e) { return k in mem ? mem[k] : dflt; } },
      async set(k, v) { mem[k] = v; try { await tx('readwrite', s => s.put(v, k)); } catch (e) { /* private mode: keep in memory */ } },
      shared: false,
    };
  })();
  /* ---------- shared backend (Supabase): accounts, posts, likes, comments, photos ---------- */
  const Cloud = {
    on: false, sb: null, user: null,
    async init() {
      if (!SUPA.url || !SUPA.key) return;
      try {
        await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = SUPA_JS; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
        this.sb = window.supabase.createClient(SUPA.url, SUPA.key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
        if (window.PhotoCheck) PhotoCheck.patch(this.sb); // nudity check on every photo and video upload (guard.js)
        const probe = await this.sb.from('post_feed').select('id').limit(1); if (probe.error) throw new Error('tables not set up: ' + probe.error.message);
        const { data } = await this.sb.auth.getSession(); this.user = data.session ? data.session.user : null;
        this.on = true; Store.shared = true;
        this.sb.auth.onAuthStateChange(async (ev, ses) => { const was = this.user && this.user.id; this.user = ses ? ses.user : null; if ((this.user && this.user.id) !== was) { await this.loadMe(); await this.loadGroups(); await this.loadFeed(); refresh(); if (Inbox.ch) { this.sb.removeChannel(Inbox.ch); Inbox.ch = null; } Inbox.load().then(() => Inbox.listen()); if (ev === 'SIGNED_IN') { showToast('Signed in'); pendingJoin(); } } });
        await this.loadMe(); await this.loadGroups(); await this.loadFeed();
        this.sb.channel('posts').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, () => this.loadFeed().then(refresh)).subscribe();
        await this.loadNews();
        if (!this.newsOff) this.sb.channel('news').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'news_items' }, ({ new: n }) => newStory(n)).subscribe();
        if (!this.votesOff) this.sb.channel('votes').on('postgres_changes', { event: '*', schema: 'public', table: 'report_votes' }, () => this.loadVotes().then(refresh)).subscribe();
        if (location.search.includes('code=')) history.replaceState(null, '', location.pathname + location.hash);
      } catch (e) { console.info('[social] backend unavailable', e && e.message); this.on = false; Store.shared = false; }
    },
    async loadMe() {
      if (!this.user) { S.serverLikes = {}; return; }
      const { data } = await this.sb.from('profiles').select('*').eq('id', this.user.id).maybeSingle();
      if (data) S.me = { name: data.name || data.handle, handle: data.handle, bio: data.bio || '', photo: data.avatar_url, placeholder: /^user[0-9a-f]{8}$/.test(data.handle) };
      const { data: lk } = await this.sb.from('likes').select('post_id').eq('user_id', this.user.id);
      S.serverLikes = Object.fromEntries((lk || []).map(r => ['s' + r.post_id, 1]));
    },
    async loadFeed() { const mine = S.groups.map(g => g.id); let { data, error } = await this.sb.from('post_feed').select('*').or(`and(or(tag.is.null,tag.not.like."S:*"),or(group_id.is.null${mine.length ? `,group_id.in.(${mine.join(',')})` : ''}))`).order('created_at', { ascending: false }).limit(150);
      if (error) ({ data, error } = await this.sb.from('post_feed').select('*').order('created_at', { ascending: false }).limit(150)); // the plain ask, filtered below
      if (!error) { const all = (data || []).filter(inFeed); S.orig = {}; S.remote = all.filter(r => !isStory(r.tag)); S.storyRows = all.filter(r => isStory(r.tag)); } await Promise.all([this.loadVotes(), this.signPhotos(), this.fillOriginals(S.remote), this.loadMyReposts()]); },
    async fillOriginals(rows) { // reposts point at a post: read those through the same privacy rules (a private or deleted one just doesn't come back)
      rows.forEach(r => { if (!r.repost_of) S.orig[r.id] = r; });
      const need = [...new Set(rows.map(r => r.repost_of).filter(id => id && !S.orig[id]))].slice(0, 100);
      if (!need.length) return;
      const { data } = await this.sb.from('post_feed').select('*').in('id', need);
      (data || []).forEach(r => { S.orig[r.id] = r; });
    },
    rpOff: false,
    async loadMyReposts() { // which posts you reposted, so the button shows it
      if (!this.user) { S.myRp = new Set(); return; }
      const { data, error } = await this.sb.from('posts').select('repost_of').eq('user_id', this.user.id).not('repost_of', 'is', null).is('caption', null).limit(1000);
      if (error) { this.rpOff = /repost_of|column|schema/i.test(error.message || ''); return; }
      this.rpOff = false; S.myRp = new Set((data || []).map(r => r.repost_of));
    },
    newsOff: false,
    async loadNews() {
      let { data, error } = await this.sb.from('news_items').select('id,source,title,summary,link,img,published,place,cat,author').order('published', { ascending: false }).limit(150);
      if (error) ({ data, error } = await this.sb.from('news_items').select('id,source,title,summary,link,img,published,place').order('published', { ascending: false }).limit(150));
      if (error) { this.newsOff = true; return; }
      S.news = data || [];
    },
    groupsOff: false,
    async loadGroups() { // the private groups you belong to
      if (!this.user) { S.groups = []; return; }
      const { data, error } = await this.sb.from('group_members').select('role, groups(*)').eq('user_id', this.user.id);
      if (error) { this.groupsOff = true; S.groups = []; return; }
      this.groupsOff = false;
      S.groups = (data || []).filter(r => r.groups).map(r => ({ ...r.groups, role: r.role })).sort((a, b) => a.name.localeCompare(b.name));
      if (S.scope !== 'public' && !S.groups.some(g => g.id === S.scope)) S.scope = 'public';
      await this.loadMembers();
    },
    async loadMembers() { // everyone in your groups, in one ask: names for tags and the "tag people" picker
      S.members = {}; const fam = privGroups(); if (!fam.length) return;
      const { data } = await this.sb.from('group_members').select('group_id, user_id, profiles(handle, name, avatar_url)').in('group_id', fam.map(g => g.id));
      (data || []).forEach(m => { (S.members[m.group_id] = S.members[m.group_id] || []).push({ id: m.user_id, ...authorOf(m.profiles || {}) }); });
    },
    async signPhotos() { // group photos are private: get short-lived links for the ones in view
      const need = [...new Set([...S.remote, ...(S.storyRows || []), ...(window.ForYou ? ForYou.rows() : [])].flatMap(r => [r.image_url, r.video_url, ...(r.more_images || [])]).filter(u => u && u.startsWith('gp:') && !S.signed[u.slice(3)]))].map(u => u.slice(3));
      if (!need.length) return;
      const { data } = await this.sb.storage.from('group-photos').createSignedUrls(need, 6 * 3600);
      (data || []).forEach(d => { if (d.signedUrl) S.signed[d.path] = d.signedUrl; });
    },
    async uploadGroup(dataUrl, gid, name) {
      const blob = await (await fetch(dataUrl)).blob(); const path = `${gid}/${name}.jpg`;
      const { error } = await this.sb.storage.from('group-photos').upload(path, blob, { contentType: 'image/jpeg' }); if (error) throw upErr(error);
      S.signed[path] = dataUrl; return 'gp:' + path;
    },
    async uploadVideo(blob, gid, name) { // public videos sit in your own folder; group videos in the group's private folder
      const ext = /webm/.test(blob.type) ? 'webm' : /quicktime/.test(blob.type) ? 'mov' : 'mp4';
      const bucket = gid ? 'group-photos' : 'photos', path = `${gid || this.user.id}/${name}.${ext}`;
      const { error } = await this.sb.storage.from(bucket).upload(path, blob, { contentType: blob.type || 'video/mp4' }); if (error) throw error;
      if (gid) { S.signed[path] = URL.createObjectURL(blob); return 'gp:' + path; }
      return this.sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
    },
    dropFiles(urls) { urls.forEach(u => { if (!u) return; if (u.startsWith('gp:')) this.sb.storage.from('group-photos').remove([u.slice(3)]); else if (u.includes('/photos/')) this.sb.storage.from('photos').remove([u.split('/photos/')[1].split('?')[0]]); }); },
    votesOff: false,
    async loadVotes() { // "still there" / "cleared" votes on community reports
      const reps = S.remote.filter(r => isReport(r.tag)); if (this.votesOff || !reps.length) return;
      const { data, error } = await this.sb.from('report_votes').select('post_id,user_id,vote,created_at').in('post_id', reps.map(r => r.id));
      if (error) { this.votesOff = true; return; }
      const owner = Object.fromEntries(reps.map(r => [r.id, r.user_id])); const V = {};
      (data || []).forEach(x => { const v = V['s' + x.post_id] = V['s' + x.post_id] || { still: 0, cleared: 0, last: 0, mine: null, authorCleared: false };
        v[x.vote]++; if (x.vote === 'still') v.last = Math.max(v.last, +new Date(x.created_at)); if (this.user && x.user_id === this.user.id) v.mine = x.vote; if (x.vote === 'cleared' && x.user_id === owner[x.post_id]) v.authorCleared = true; });
      S.votes = V;
    },
    async upload(dataUrl, name) {
      const blob = await (await fetch(dataUrl)).blob(); const path = `${this.user.id}/${name}.jpg`;
      const { error } = await this.sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true }); if (error) throw upErr(error);
      return this.sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
    },
  };
  function needSignIn(why, after) {
    sheet(`<button class="sx" data-x aria-label="Close">${svg('close')}</button><div class="joinhd">${window.Brand ? Brand.mark(52) : ''}<h4>Join Smokies Live</h4><p>${esc(why)}</p><ul><li><span>📸</span>Share photos and road reports</li><li><span>👪</span>A private group just for family</li><li><span>💬</span>Message friends and neighbors</li></ul></div><div class="es"></div>`, sh => emailSteps(sh.querySelector('.es'), { onDone: () => { closeSheet(); if (after) after(); } }));
  }
  function mailApp(email) { // a button that opens their email, so nobody has to go hunting for it
    const d = (String(email).split('@')[1] || '').toLowerCase();
    if (/gmail|googlemail/.test(d)) return 'https://mail.google.com/mail/u/0/#inbox';
    if (/yahoo|ymail|att\.net|sbcglobal|bellsouth|rocketmail/.test(d)) return 'https://mail.yahoo.com/';
    if (/outlook|hotmail|live\.|msn/.test(d)) return 'https://outlook.live.com/mail/';
    if (/aol\./.test(d)) return 'https://mail.aol.com/';
    if (isIOS()) return 'message://';
    if (/icloud|me\.com|mac\.com/.test(d)) return 'https://www.icloud.com/mail';
    if (/android/i.test(navigator.userAgent)) return 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.APP_EMAIL;end';
    return null;
  }
  function emailSteps(host, o = {}) { // email in, then "check your email": tap the button in it or type its code
    let email = '', done = false, poll = null, wait = null;
    const finish = () => { if (done) return; done = true; clearInterval(poll); clearInterval(wait); if (o.onDone) o.onDone(); };
    const send = async () => {
      const { error } = await Cloud.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) { showToast(/rate|security purposes|seconds/i.test(error.message) ? 'Please wait a minute, then try again.' : error.message.slice(0, 80)); return false; }
      return true;
    };
    const stepEmail = () => {
      clearInterval(poll); clearInterval(wait);
      host.innerHTML = `<form class="pform es-email"><label>Your email<input name="email" type="email" required autocomplete="email" inputmode="email" autocapitalize="off" placeholder="you@example.com" value="${esc(email)}"></label><button class="btn primary xl">Send me a sign-in email</button></form>
        <p class="fine">No password to remember. We email you a sign-in button and a code.${o.terms === false ? '' : ' By joining you agree to the community rules (in More): no bullying, nudity, threats or spam. Anything can be reported and removed.'}</p>`;
      const f = host.querySelector('form'); setTimeout(() => f.email.focus(), 320);
      f.onsubmit = async e => { e.preventDefault(); email = f.email.value.trim(); const b = f.querySelector('button');
        if (email.toLowerCase() === REVIEW_EMAIL) return stepPassword();
        b.disabled = true; b.textContent = 'Sending…';
        if (await send()) stepCode(); else { b.disabled = false; b.textContent = 'Send me a sign-in email'; } };
    };
    const stepPassword = () => { // only for the one app-store review account, which has a password because reviewers can't get our emails
      host.innerHTML = `<form class="pform"><label>Password<input name="pw" type="password" required autocomplete="current-password"></label><button class="btn primary xl">Sign in</button></form>`;
      const f = host.querySelector('form'); setTimeout(() => f.pw.focus(), 200);
      f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
        const { error } = await Cloud.sb.auth.signInWithPassword({ email, password: f.pw.value });
        if (error) { b.disabled = false; showToast('That password did not work.'); return; } finish(); };
    };
    const stepCode = () => {
      const mail = mailApp(email), web = mail && /^https:/.test(mail);
      host.innerHTML = `<div class="es-code"><div class="es-env">${svg('send', 'big')}</div><b class="es-h">Check your email</b><p class="es-to">We sent it to <b>${esc(email)}</b></p>
        <ol class="es-steps"><li><span>Open the email from <b>Smokies Live</b>.</span></li><li><span>Tap <b>Sign in</b> in the email. Or type the code from it here:</span></li></ol>
        <form class="otpf"><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" placeholder="Code" aria-label="Code from the email"><button class="btn primary">Sign in</button></form>
        ${mail ? `<a class="btn xl es-open" href="${esc(mail)}"${web ? ' target="_blank" rel="noopener"' : ''}>${svg('send', 'sm')} Open my email</a>` : ''}
        <div class="es-more"><button type="button" class="link" data-again disabled>Send it again</button><button type="button" class="link" data-other>Use a different email</button></div>
        <p class="fine">Can't find it? Look in Spam or Promotions. It can take a minute to arrive.</p></div>`;
      if (o.onCode) o.onCode();
      const of = host.querySelector('.otpf'), again = host.querySelector('[data-again]');
      let left = 30; const tick = () => { again.disabled = left > 0; again.textContent = left > 0 ? `Send it again (${left})` : 'Send it again'; left--; if (left < -1) clearInterval(wait); };
      tick(); wait = setInterval(tick, 1000);
      again.onclick = async () => { again.disabled = true; again.textContent = 'Sending…'; if (await send()) { showToast('Sent. Check your email again.'); left = 30; clearInterval(wait); tick(); wait = setInterval(tick, 1000); } else { left = 0; tick(); } };
      host.querySelector('[data-other]').onclick = stepEmail;
      of.code.oninput = () => { of.code.value = of.code.value.replace(/\D/g, ''); if (of.code.value.length === 6 || of.code.value.length === 8) of.requestSubmit(); };
      of.onsubmit = async ev => { ev.preventDefault(); const ob = of.querySelector('button'); if (ob.disabled || !of.code.value) return; ob.disabled = true; ob.textContent = 'Checking…';
        const { error: er } = await Cloud.sb.auth.verifyOtp({ email, token: of.code.value.trim(), type: 'email' });
        if (er) { ob.disabled = false; ob.textContent = 'Sign in'; of.classList.remove('shake'); void of.offsetWidth; of.classList.add('shake'); showToast(/expired|invalid/i.test(er.message) ? 'That code did not work. Check it, or tap Send it again.' : er.message.slice(0, 80)); return; }
        finish(); };
      // signed in by tapping the button in the email (it opens another tab): carry on here too
      poll = setInterval(() => { if (!host.isConnected) { clearInterval(poll); clearInterval(wait); return; } if (signedIn()) finish(); }, 1500);
    };
    stepEmail();
  }
  const REVIEW_EMAIL = 'review@smokieslive.tech'; // app-store reviewers' test account (created by hand in Supabase with a password)
  const signedIn = () => Cloud.on && Cloud.user;
  function refresh() { drawUserPins(); if (S.view === 'feed') renderFeed(); if (S.view === 'profile') renderProfile(); renderSide(); }
  /* ---------- community reports: what's happening right now, from people on the ground ---------- */
  const RC = { // key: [label, emoji, colour, hours it stays up unless someone says "still there"]
    closed: ['Road closed', '🚧', '#d93a3a', 12], wreck: ['Wreck', '💥', '#e8662b', 3], traffic: ['Heavy traffic', '🚗', '#e8892b', 2], tree: ['Tree down', '🌲', '#3f8f4f', 8],
    ice: ['Ice or snow', '🧊', '#4f9fd8', 12], flood: ['Flooding', '🌊', '#2f7fe0', 12], power: ['Power out', '⚡', '#d9a400', 12], smoke: ['Fire or smoke', '🔥', '#e0452f', 6],
    bear: ['Bear', '🐻', '#8a5a33', 4], wildlife: ['Wildlife', '🦌', '#9a7b4f', 4], hazard: ['Hazard', '⚠️', '#c99400', 8], lostpet: ['Lost pet', '🐕', '#9b5bd6', 24 * 14],
    foundpet: ['Found pet', '🐾', '#7a4fbf', 24 * 14], help: ['Help needed', '🙋', '#d6457a', 24], info: ['Heads up', '📣', '#3d6fd6', 12],
  };
  const isReport = tag => /^R:/.test(tag || '');
  const isStory = tag => /^story(:\d)?$/.test(tag || '');
  const rcat = tag => (RC[(tag || '').slice(2)] ? (tag || '').slice(2) : 'info');
  function voteOf(id) {
    if (S.votes[id]) return S.votes[id];
    const l = S.rvotes[id]; return { still: l && l.v === 'still' ? 1 : 0, cleared: l && l.v === 'cleared' ? 1 : 0, last: l && l.v === 'still' ? l.t : 0, mine: l ? l.v : null, authorCleared: false };
  }
  function rstate(p) {
    const cat = rcat(p.tag), [label, emo, col, hrs] = RC[cat], v = voteOf(p.id);
    const left = Math.max(+new Date(p.t), v.last || 0) + hrs * 3600e3 - Date.now();
    const gone = left <= 0 || v.cleared >= v.still + 2 || v.authorCleared || (p.mine && v.mine === 'cleared');
    return { cat, label, emo, col, hrs, left, gone, fresh: Date.now() - new Date(p.t) < 45 * 60e3, ...v };
  }
  const fmtLeft = ms => ms > 36e5 * 24 ? Math.round(ms / 864e5) + 'd' : ms > 36e5 ? Math.round(ms / 36e5) + 'h' : Math.max(1, Math.round(ms / 6e4)) + 'm';
  const color = h => { let x = 0; for (const ch of h || '') x = (x * 31 + ch.charCodeAt(0)) >>> 0; return `hsl(${x % 360} 45% 42%)`; };
  const authorOf = r => ({ name: r.name || r.handle, h: r.handle || 'someone', c: color(r.handle), i: (r.name || r.handle || '?').slice(0, 1).toUpperCase(), photo: r.avatar_url });
  const nkey = t => String(t || '').toLowerCase().replace(/\W+/g, '').slice(0, 60);
  const OUTLET_RX = [[/mountain press/i, 'The Mountain Press'], [/wbir/i, 'WBIR 10News'], [/wate/i, 'WATE 6 On Your Side'], [/wvlt/i, 'WVLT'], [/knox ?news|news sentinel/i, 'Knox News'], [/daily times/i, 'The Daily Times'], [/smoky mountain news/i, 'Smoky Mountain News'], [/wlos/i, 'WLOS'], [/citizen[- ]times/i, 'Citizen Times'], [/national park service|nps\.gov/i, 'National Park Service'], [/city of sevierville/i, 'City of Sevierville']];
  const outletName = s => { for (const [rx, n] of OUTLET_RX) if (rx.test(s || '')) return n; return s || 'Local news'; };
  // only alerts that cover where you are, and news from your town and close by (Live decides, see "where you are")
  const alertHere = a => !Live.alertHere || Live.alertHere(a), newsHere = n => !Live.newsHere || Live.newsHere(n);
  function areaBar() { // says whose news this is, and lets you widen it
    if (!Live.here || S.scope !== 'public' || !['all', 'news'].includes(S.filter)) return '';
    const h = Live.here(), all = Live.area() === 'all';
    return `<div class="areabar${all ? ' wide' : ''}">${svg(all ? 'globe' : 'pin', 'sm')}<span><b>${all ? 'Whole Smokies area' : 'News and alerts for ' + esc(h.n)}</b><small>${all ? 'Showing every town' : h.live ? 'Using where you are right now' : 'Your town. Turn on location to follow you.'}</small></span><button data-area>Change</button></div>`;
  }
  // "Right now": the first thing on the Feed is useful before anyone signs up (weather, heads up, Parkway, sunrise)
  const needWho = () => { try { return localStorage.getItem('sl-who') == null && !localStorage.getItem('sl-whoSkip'); } catch (e) { return false; } };
  function glanceBits() {
    const L = Live.st, w = L.wx, pills = [];
    const alerts = (L.alerts || []).filter(alertHere), fires = (L.fires || []).length, closed = (L.traffic.incidents || []).filter(n => /clos/i.test(n.title + ' ' + (n.desc || ''))).length;
    if (alerts.length) pills.push(`<button class="glp hot" data-gl="today">⚠️ ${esc(alerts[0].event)}${alerts.length > 1 ? ` +${alerts.length - 1}` : ''}</button>`);
    else if (fires) pills.push(`<button class="glp hot" data-gl="today">🔥 ${fires} fire${fires > 1 ? 's' : ''} spotted</button>`);
    const Lo = window.Locals && Locals.S, ck = Lo && Lo.flow && Lo.flow.clock && Lo.flow.clock.sg && Lo.flow.clock.sg[0];
    if (ck) pills.push(`<button class="glp${ck.delay >= 10 ? ' slow' : ''}" data-gl="today">🚗 Parkway ${ck.min} min${ck.delay > 0 ? ` <i>+${ck.delay}</i>` : ''}</button>`);
    else if (closed) pills.push(`<button class="glp" data-gl="today">🚧 ${closed} road${closed > 1 ? 's' : ''} closed</button>`);
    const f = Lo && Lo.fog && Lo.fog[0];
    if (f && f.sunrise) { const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); const hh = +f.sunrise.slice(11, 13), t = `${hh % 12 || 12}:${f.sunrise.slice(14, 16)} ${hh < 12 ? 'AM' : 'PM'}`; pills.push(`<button class="glp" data-gl="today">🌄 ${f.day === today ? 'Sunrise' : 'Tomorrow'} ${t} · ${f.socked ? 'socked in' : f.sea >= 0.3 ? 'sea of clouds' : f.p >= 0.45 ? 'valley fog' : 'clear valleys'}</button>`); }
    let wx = '<span class="glt wait"><i></i><i></i></span>';
    if (w && w.current && w.daily) { const c = w.current, d = w.daily; wx = `${Live.icon(c.weather_code, c.is_day).replace('id="wxIcon"', 'width="44" height="44"')}<span class="glt"><b>${Math.round(c.temperature_2m)}°</b><span><em>${esc(Live.WMO[c.weather_code] || 'Now')}</em><small>High ${Math.round(d.temperature_2m_max[0])}° · Low ${Math.round(d.temperature_2m_min[0])}°</small></span></span>`; }
    return { wx, pills: pills.join(''), done: !!(w && w.current) && pills.length >= 2 };
  }
  function glance() {
    if (!Live.here || S.scope !== 'public' || S.filter !== 'all') return '';
    const h = Live.here(), all = Live.area() === 'all', b = glanceBits();
    return `<section class="glance" aria-label="Right now">
      <div class="gltop"><button class="glwx" data-gl="today" aria-label="Today's weather and your day">${b.wx}</button><button class="gltown" data-area aria-label="Change whose news and alerts you see">${svg(all ? 'globe' : 'pin', 'sm')}<span>${esc(all ? 'All towns' : h.n)}</span><i class="car">▾</i></button></div>
      <div class="glpills">${b.pills}</div>
      <button class="glmore" data-gl="today">Your day in the Smokies<i>›</i></button>
    </section>${needWho() ? `<section class="glwho"><b>What brings you to the Smokies?</b><small>We'll put what matters to you first. Change it any time.</small><div>${[['visitor', '🧳', 'Visiting'], ['local', '🏡', 'I live here'], ['explorer', '🥾', 'Exploring']].map(([k, e, n]) => `<button data-who="${k}"><span>${e}</span>${n}</button>`).join('')}</div></section>` : ''}`;
  }
  function glanceWire(f) {
    f.querySelectorAll('[data-gl]').forEach(b => b.onclick = () => { bump(b); setView('today'); });
    f.querySelectorAll('.glwho [data-who]').forEach(b => b.onclick = () => {
      bump(b); const k = b.dataset.who; try { localStorage.setItem('sl-who', JSON.stringify(k)); } catch (e) { }
      if (window.UX && UX.setWho) UX.setWho(k); else if (window.Locals) Locals.setLocalMode(k === 'local', true);
      const card = b.closest('.glwho'); card.classList.add('done'); setTimeout(() => { card.remove(); if (window.UX && UX.askHome) UX.askHome(true); }, 320);
    });
  }
  function glanceTick() { // weather, the Parkway clock and the fog forecast arrive at different times: fill them in place
    const g = $('#feed .glance'); if (!g) return; const b = glanceBits();
    const wx = g.querySelector('.glwx'), p = g.querySelector('.glpills');
    if (wx.dataset.h !== b.wx) { wx.innerHTML = b.wx; wx.dataset.h = b.wx; }
    if (p.dataset.h !== b.pills) { p.innerHTML = b.pills; p.dataset.h = b.pills; p.querySelectorAll('[data-gl]').forEach(x => x.onclick = () => { bump(x); setView('today'); }); }
    return b.done;
  }
  { let n = 0; const t = setInterval(() => { if (++n > 60) return clearInterval(t); if (S.view === 'feed' && glanceTick()) n = Math.max(n, 50); }, 2000); }
  function areaMenu(btn) {
    const bar = btn.closest('.areabar,.glance'); let m = bar.nextElementSibling;
    if (m && m.classList.contains('areamenu')) { m.remove(); return; }
    const h = Live.here(), all = Live.area() === 'all';
    bar.insertAdjacentHTML('afterend', `<div class="areamenu"><button data-am="near" aria-pressed="${!all}">${svg('pin', 'sm')}<span><b>Just around me</b><small>Alerts for my spot, news from ${esc(h.n)} and close by</small></span></button>${h.live ? '' : `<button data-am="gps">${svg('locate', 'sm')}<span><b>Use where I am right now</b><small>Follows you as you drive</small></span></button>`}${window.UX && UX.askHome ? `<button data-am="town">${svg('home', 'sm')}<span><b>Pick my town</b><small>Now: ${esc((Live.home() || {}).n || h.n)}</small></span></button>` : ''}<button data-am="all" aria-pressed="${all}">${svg('globe', 'sm')}<span><b>Whole Smokies area</b><small>Every town's news and alerts</small></span></button></div>`);
    bar.nextElementSibling.onclick = async e => {
      const b = e.target.closest('[data-am]'); if (!b) return; const k = b.dataset.am;
      if (k === 'all' || k === 'near') { Live.setArea(k); return; }
      if (k === 'town') { Live.setArea('near'); UX.askHome(false); return; }
      b.querySelector('b').textContent = 'Finding you…';
      Live.setArea('near'); if (!(await Live.askLocation())) { showToast('Location is off. Turn it on in your phone settings, or pick your town.'); renderFeed(); }
    };
  }
  window.addEventListener('smokies:here', () => { fiAt = 0; if (S.view === 'feed' && S.scope === 'public') renderFeed(); });
  // fresh news and alerts just arrived: redraw the feed, unless the person is already scrolling through it
  window.addEventListener('smokies:feeds', () => { fiAt = 0; const sv = $('#socialView'); if (S.view === 'feed' && S.scope === 'public' && (!sv || sv.scrollTop < 120 || !document.querySelector('#feed .post'))) renderFeed(); });
  function allNews() { // stories from the 5-minute collector, plus the backup feed, one post per story
    const out = new Map();
    (S.news || []).forEach(n => out.set(nkey(n.title), { ...n, source: outletName(n.source) }));
    Live.st.news.forEach((n, i) => { n = { ...n, source: outletName(n.source) }; const k = nkey(n.title); const have = out.get(k); if (have) { have.li = i; for (const f of ['img', 'place', 'cat', 'author']) if (!have[f] && n[f]) have[f] = n[f]; if (n.summary && (n.summary.length > (have.summary || '').length)) have.summary = n.summary; if (/news\.google\.com/.test(have.link || '') && n.link && !/news\.google\.com/.test(n.link)) have.link = n.link; } else out.set(k, { ...n, id: k, li: i }); });
    const old = Date.now() - 3 * 864e5; // news leaves the feed after 3 days
    return [...out.values()].filter(n => !n.published || +new Date(n.published) > old);
  }
  const upErr = e => /row-level security/i.test(String(e && e.message)) ? new Error('That\'s all the photos for today on this account (150 a day). Try again tomorrow.') : e; // the daily upload allowance (update 61)
  const imgOf = u => u && u.startsWith('gp:') ? S.signed[u.slice(3)] || '' : u;
  const isPub = g => !!g && g.visibility === 'public'; // public interest groups (groups.js); family groups stay private
  const privGroups = () => S.groups.filter(g => !isPub(g));
  const inFeed = r => !/^S:/.test(r.tag || '') && (!r.group_id || S.groups.some(g => g.id === r.group_id)); // Marketplace listings and groups you're not in stay out of the feed
  const groupOf = id => id ? S.groups.find(g => g.id === id) || { id, name: 'Private group', emoji: '🔒', color: '#555' } : null;
  const whoIn = (gid, uid) => (S.members[gid] || []).find(m => m.id === uid);
  const tagNames = p => (p.tagged || []).map(u => p.group && whoIn(p.group.id, u)).filter(Boolean);
  const andList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const withLine = p => { const me = Cloud.user && Cloud.user.id, t = tagNames(p).sort((x, y) => (y.id === me) - (x.id === me)); return t.length ? `<div class="with">${svg('users', 'xs')} with ${andList(t.map(m => `<b>${m.id === me ? 'you' : esc(m.name)}</b>`))}</div>` : ''; };
  const remoteItem = r => ({ id: 's' + r.id, kind: 'user', group: groupOf(r.group_id), a: authorOf(r), t: r.created_at, img: imgOf(r.image_url), more: (r.more_images || []).map(imgOf).filter(Boolean), vid: r.video_url ? imgOf(r.video_url) : null, vm: r.video_meta, text: r.caption, tag: r.tag, place: r.lng != null ? { name: r.place_name || 'Pinned spot', lng: r.lng, lat: r.lat } : null, likes: r.like_count, ncom: r.comment_count, mine: !!(Cloud.user && r.user_id === Cloud.user.id), friends: !!r.friends_only, tagged: r.tagged || [], rp: r.repost_of || null, nrp: r.repost_count || 0, ref: { id: 's' + r.id, sid: r.id, remote: true, img: r.image_url, more: r.more_images || [], vid: r.video_url, gid: r.group_id, uid: r.user_id, h: r.handle } });

  // a plain repost shows the original post with "Sam reposted" above it; a repost with words is a quote
  function expandItem(r) {
    if (!r.repost_of) return remoteItem(r);
    const o = S.orig[r.repost_of];
    if (!r.caption) { if (!o) return null; const x = remoteItem(o); x.via = { uid: r.user_id, h: r.handle, name: r.name || r.handle, mine: !!(Cloud.user && r.user_id === Cloud.user.id) }; x.t0 = o.created_at; x.t = r.created_at; return x; }
    const x = remoteItem(r); x.quote = o ? remoteItem(o) : false; return x;
  }
  const canRepost = p => Cloud.on && !Cloud.rpOff && p.ref && p.ref.remote && !p.group && !p.friends && !p.local;
  const quoteBox = q => q ? `<button class="qbox" data-act="quote">${q.img ? `<img src="${esc(q.img)}" alt="" loading="lazy">` : ''}<span><b>${avatar(q.a, 18)} @${esc(q.a.h)}</b><span>${esc((q.text || (q.img ? 'Photo' : '')).slice(0, 160))}</span></span></button>`
    : `<div class="qbox gone">${svg('lock', 'sm')}<span>This post isn't available anymore.</span></div>`;

  async function loadLocal() {
    S.me = await Store.get('me', null);
    S.posts = await Store.get('posts', []);
    S.likes = await Store.get('likes', {}); S.saved = await Store.get('saved', {}); S.comments = await Store.get('comments', {});
    S.seen = await Store.get('seen', 0); S.rvotes = await Store.get('rvotes', {});
    S.remote = []; S.storyRows = []; S.serverLikes = {};
  }
  const persist = k => Store.set(k, S[k]);

  /* ---------- accounts for the live sources, so the feed reads like people you follow ---------- */
  const ACCTS = {
    'The Mountain Press': { h: 'mountainpress', c: '#c0392b', i: 'MP' }, 'WBIR 10News': { h: 'wbir', c: '#1f5fbf', i: '10' }, WVLT: { h: 'wvlt', c: '#e0731f', i: '8' },
    'WATE 6 On Your Side': { h: 'wate6', c: '#2a7de1', i: '6' }, 'Knox News': { h: 'knoxnews', c: '#0b5aa2', i: 'KN' }, 'The Daily Times': { h: 'thedailytimes', c: '#8a2b2b', i: 'DT' },
    WLOS: { h: 'wlos', c: '#1d4f91', i: '13' }, 'Citizen Times': { h: 'citizentimes', c: '#00609c', i: 'CT' }, 'Smoky Mountain News': { h: 'smokymtnnews', c: '#4f6f2f', i: 'SM' }, 'Smoky Mountain Times': { h: 'smokymtntimes', c: '#6a5a2f', i: 'ST' }, 'National Park Service': { h: 'greatsmokynps', c: '#3b5d2a', i: 'NP' }, 'City of Sevierville': { h: 'seviervilletn', c: '#2f6f6a', i: 'SV' }, Gatlinburg: { h: 'gatlinburg', c: '#7a4fbf', i: 'G' },
    'TDOT SmartWay': { h: 'tdot', c: '#e8892b', i: 'TD' }, NCDOT: { h: 'ncdot', c: '#e8892b', i: 'NC' }, Weather: { h: 'smokies.weather', c: '#2f8fe0', i: '☁' }, Rivers: { h: 'smokies.rivers', c: '#2f8fe0', i: '≈' },
  };
  function acct(src) { const a = ACCTS[src]; if (a) return { name: src, ...a }; const h = String(src || 'local').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18) || 'local'; let x = 0; for (const ch of h) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return { name: src, h, c: `hsl(${x % 360} 45% 42%)`, i: (src || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() }; }
  const avatar = (a, size = 34, ring = false) => a.photo ? `<span class="av${ring ? ' ring' : ''}" style="width:${size}px;height:${size}px"><img src="${esc(a.photo)}" alt=""></span>` : `<span class="av${ring ? ' ring' : ''}" style="width:${size}px;height:${size}px;--c:${a.c}"><b style="font-size:${Math.round(size * 0.36)}px">${esc(a.i)}</b></span>`;
  function meAcct() { const m = S.me || {}; return { name: m.name || 'You', h: m.handle || 'you', c: '#d9772b', i: (m.name || 'You').slice(0, 1).toUpperCase(), photo: m.photo }; }

  /* ---------- the feed: your posts plus the live world, newest first ---------- */
  function feedItems() {
    const L = Live.st; const out = [];
    const had = new Set(); [...S.remote, ...(window.ForYou ? ForYou.rows() : [])].filter(inFeed).forEach(r => { const x = expandItem(r); if (x && !had.has(x.id)) { had.add(x.id); out.push(x); } }); // newest first, so a fresh repost lifts the post up
    S.posts.forEach(p => out.push({ id: 'u' + p.id, kind: 'user', a: meAcct(), t: p.t, img: p.img, text: p.caption, place: p.place, tag: p.tag, mine: true, local: true, ref: p }));
    out.forEach(x => { if (x.kind === 'user' && isReport(x.tag)) { x.kind = 'report'; x.rs = rstate(x); } });
    for (let i = out.length - 1; i >= 0; i--) if (out[i].kind === 'report' && out[i].rs.gone) out.splice(i, 1);
    L.alerts.forEach((a, i) => alertHere(a) && out.push({ id: 'al' + i + (a.event || ''), kind: 'alert', a: acct('Weather'), t: a.sent || a.effective, card: 'alert', title: a.event, text: Live.alertSummary ? Live.alertSummary(a) : (a.headline || ''), color: Live.alertColor ? Live.alertColor(a) : null, place: null, refK: 'alert', refI: i }));
    L.traffic.cameras.forEach((c, i) => c.kind !== 'road' && out.push({ id: 'cam' + c.id, kind: 'cam', a: acct(c.source), t: new Date().toISOString(), img: c.img ? (c.still ? c.img + '?r=' + Math.floor(Date.now() / 300000) : c.img) : null, card: c.img ? null : 'cam', title: c.name, spot: c.spot, live: c.still || c.live, text: c.img ? c.name + (c.still ? ' · new image every few minutes' : '') : '', link: c.img ? null : c.page, place: c.lng != null ? { name: (c.spot || c.name).replace(/ Webcam$/, ''), lng: c.lng, lat: c.lat } : null, refK: 'cam', refI: i }));
    allNews().filter(newsHere).forEach(n => out.push({ id: 'n' + n.id, kind: 'news', fresh: S.freshNews.has(n.id), a: acct(n.source), t: n.published, img: n.img, card: n.img ? null : 'headline', title: n.title, text: n.summary && n.summary !== n.title ? n.summary : '', cat: ncat(n), author: n.author || null, place: n.place, link: n.link, ...(n.li != null ? { refK: 'news', refI: n.li } : {}) }));
    L.events.forEach((n, i) => out.push({ id: 'e' + n.id, kind: 'event', a: acct(n.source), t: n.published || n.start, img: n.img, card: n.img ? null : 'event', title: n.title, text: n.summary, start: n.start, place: n.place, link: n.link, refK: 'event', refI: i }));
    L.traffic.incidents.forEach((n, i) => out.push({ id: 'r' + n.id, kind: 'road', a: acct(n.source), t: n.start, card: 'road', title: n.title, text: n.desc, place: n.place || (n.lng != null ? { name: n.road || 'Road', lng: n.lng, lat: n.lat } : null), link: n.link, refK: 'traffic', refI: i }));
    // mix it like a real feed: your posts and alerts first, then news with webcams and events woven in
    const by = k => out.filter(x => x.kind === k).sort((x, y) => new Date(y.t || 0) - new Date(x.t || 0));
    const head = [...by('alert'), ...by('report'), ...(window.ForYou ? ForYou.order(by('user')) : by('user'))], cams = by('cam'), roads = by('road');
    const news = (() => { const all = by('news'), lead = [], seenSrc = new Set(); all.forEach(x => { if (!seenSrc.has(x.a.name) && Date.now() - new Date(x.t || 0) < 3 * 864e5) { seenSrc.add(x.a.name); lead.push(x); } }); return [...lead, ...all.filter(x => !lead.includes(x))]; })();
    const evs = out.filter(x => x.kind === 'event').sort((x, y) => Math.abs(new Date(x.start || x.t || 0) - Date.now()) - Math.abs(new Date(y.start || y.t || 0) - Date.now()));
    const mixed = [...head]; let n = 0;
    if (head.some(x => x.kind === 'user') && (news.length || cams.length || evs.length)) mixed.push({ id: 'caught', kind: 'caught' }); // people first, then the world
    while (news.length || cams.length || evs.length || roads.length) {
      if (news.length) mixed.push(news.shift());
      n++;
      if (n % 3 === 0 && evs.length) mixed.push(evs.shift());
      if (n % 4 === 2 && cams.length) mixed.push(cams.shift());
      if (n % 5 === 4 && roads.length) mixed.push(roads.shift());
      if (!news.length) { mixed.push(...cams.splice(0), ...evs.splice(0), ...roads.splice(0)); }
    }
    return mixed.slice(0, 120);
  }
  const vAR = m => m && m.w && m.h ? ` style="aspect-ratio:${Math.max(0.8, Math.min(1.91, m.w / m.h)).toFixed(3)}"` : ''; // tall clips show 4:5 in the feed, full height in stories and reels
  const pic = p => p.vid ? `<video class="fv"${vAR(p.vm)} data-src="${esc(p.vid)}" poster="${esc(p.img || '')}" muted playsinline loop preload="none" disablepictureinpicture></video><button class="vplay" data-act="vplay" aria-label="Play video">${svg('play')}</button><button class="snd" data-act="sound" aria-label="Sound on or off">${svg(Vid.sound ? 'sound' : 'mute', 'sm')}</button>${p.ref && p.ref.remote && !p.group ? `<button class="vfull" data-act="reels" aria-label="Watch in Smoky Reels">${svg('play', 'xs')} Reels</button>` : ''}`
    : p.more && p.more.length ? carousel([p.img, ...p.more])
    : `<img loading="lazy" src="${esc(p.img)}" alt="" onerror="this.parentNode.classList.add('broken')">`;
  // several photos in one post: swipe sideways through them, with a 1/3 counter and dots
  const carousel = list => `<div class="car">${list.map((u, k) => `<img loading="${k ? 'lazy' : 'eager'}" decoding="async" src="${esc(u)}" alt="Photo ${k + 1} of ${list.length}">`).join('')}</div><span class="carn">1/${list.length}</span><span class="cardots" aria-hidden="true">${list.map((u, k) => `<i class="${k ? '' : 'on'}"></i>`).join('')}</span>`;
  document.addEventListener('scroll', e => { const c = e.target; if (!c.classList || !c.classList.contains('car')) return; const k = Math.round(c.scrollLeft / Math.max(1, c.clientWidth)), m = c.parentNode; const n = m.querySelector('.carn'); if (n) n.textContent = `${k + 1}/${c.children.length}`; m.querySelectorAll('.cardots i').forEach((d, i) => d.classList.toggle('on', i === k)); }, true);
  function card(p, j) {
    if (p.kind === 'news') return newsCard(p, j);
    if (p.kind === 'caught') return `<div class="caught" role="separator"><span class="ck">${svg('check')}</span><b>You're all caught up</b><small>That's the newest from people. Next: local news, webcams and events.</small></div>`;
    const liked = !!(S.likes[p.id] || S.serverLikes[p.id]), saved = !!S.saved[p.id];
    let media = '';
    const R = p.kind === 'report' ? p.rs : null;
    if (R && p.img) media = `<div class="media${p.vid ? ' vid' : ''}">${pic(p)}<span class="rbadge" style="--c:${R.col}">${R.emo} ${esc(R.label)}</span><i class="burst">${svg('heart')}</i></div>`;
    else if (R) media = `<div class="media txt report" style="--c:${R.col}"><div><span class="remo">${R.emo}</span><small>Community report</small><h3>${esc(R.label)}</h3>${p.place ? `<p>${svg('pin', 'sm')} ${esc(p.place.name)}</p>` : ''}</div><i class="burst">${svg('heart')}</i></div>`;
    else if (!p.img && p.group && p.kind === 'user' && p.text) { const n = p.text.length; Wall.loadFont(); media = `<div class="media say${n <= 40 ? ' big' : n > 160 ? ' long' : ''}"><p class="hw">${rich(p.text)}</p><i class="burst">${svg('heart')}</i></div>`; }
    else if (p.quote !== undefined) media = `<div class="media quote"><p>${rich(p.text || '')}</p>${quoteBox(p.quote)}</div>`;
    else if (!p.img && p.kind === 'user' && p.text && p.text.length <= 280) { const n = p.text.length; media = `<div class="media words${n <= 60 ? ' big' : ''}" style="--c:${p.a.c}"><p>${rich(p.text)}</p><i class="burst">${svg('heart')}</i></div>`; }
    else if (p.img) media = `<div class="media${p.live ? ' live' : ''}${p.vid ? ' vid' : ''}">${pic(p)}${p.live ? '<span class="badge">LIVE</span>' : ''}<i class="burst">${svg('heart')}</i></div>`;
    else if (p.card === 'alert') media = `<div class="media txt alert"${p.color ? ` style="--ak:${esc(p.color)}"` : ''}><div><small>National Weather Service</small><h3>${esc(p.title)}</h3><p>${esc(p.text.slice(0, 520))}</p><button class="seeit" data-act="map">See the area on the map ›</button></div><i class="burst">${svg('heart')}</i></div>`;
    else if (p.card === 'event') { const d = p.start ? new Date(p.start) : null; media = `<div class="media txt event"><div>${d && !isNaN(d) ? `<span class="date"><b>${d.toLocaleDateString('en-US', { timeZone: TZ, day: 'numeric' })}</b>${d.toLocaleDateString('en-US', { timeZone: TZ, month: 'short' })}</span>` : '<small>Event</small>'}<h3>${esc(p.title)}</h3>${p.place ? `<p>${svg('pin', 'sm')} ${esc(p.place.name)}</p>` : ''}</div><i class="burst">${svg('heart')}</i></div>`; }
    else if (p.card === 'road') media = `<div class="media txt road"><div><small>Roads</small><h3>${esc(p.title)}</h3><p>${esc((p.text || '').slice(0, 200))}</p></div><i class="burst">${svg('heart')}</i></div>`;
    else if (p.card === 'cam') media = `<a class="media txt camlink" href="${esc(p.link || '#')}" target="_blank" rel="noopener"><span class="badge">LIVE</span><div><small>Live webcam</small><h3>${esc(p.title)}</h3>${p.spot ? `<p>${svg('pin', 'sm')} ${esc(p.spot)}</p>` : ''}<span class="watch">${svg('eye', 'sm')} Watch live</span></div></a>`;
    else if (p.card === 'headline') media = `<div class="media txt headline" style="--c:${p.a.c}"><div><small>${esc(p.a.name)}</small><h3>${esc(p.title)}</h3></div><i class="burst">${svg('heart')}</i></div>`;
    if (p.fresh && p.kind === 'news') media = media.replace('<i class="burst">', '<span class="newtag">NEW</span><i class="burst">');
    const cap = p.kind === 'alert' || media.includes('media say') || media.includes('media words') || media.includes('media quote') ? '' : p.kind === 'news' || p.kind === 'event' ? (p.img ? `<b>${esc(p.title)}</b> ` : '') + esc((p.text || '').slice(0, 240)) : p.ref && p.ref.remote ? rich(p.text || '') : esc(p.text || '');
    const rpOn = canRepost(p) && S.myRp.has(p.rp || p.ref.sid), nRp = p.quote ? (p.quote && p.quote.nrp) || 0 : p.nrp || 0;
    const nC = p.ncom != null ? p.ncom : (S.comments[p.id] || []).length;
    const likeLine = p.likes != null ? (p.likes ? `<div class="likes">${p.likes.toLocaleString()} like${p.likes > 1 ? 's' : ''}</div>` : '') : liked ? '<div class="likes">You liked this</div>' : '';
    return `<article class="post${p.via ? ' rpd' : ''}" data-id="${esc(p.id)}" style="animation-delay:${Math.min(j, 6) * 60}ms">
      ${window.ForYou && p.kind === 'user' && p.ref && p.ref.remote ? ForYou.line(p) : ''}${p.via ? `<div class="via">${svg('repost', 'xs')} <button data-act="viauser">${esc(p.via.mine ? 'You' : p.via.name)}</button> reposted</div>` : ''}<header>${p.ref && p.ref.uid ? `<button class="avb" data-act="user" aria-label="See ${esc(p.a.name || p.a.h)}'s profile">${avatar(p.a, 32)}</button>` : avatar(p.a, 32, p.kind === 'cam' || p.kind === 'alert')}<div class="who"><b>${p.ref && p.ref.uid ? `<button class="whob" data-act="user">${esc(p.group && S.scope !== 'public' ? p.a.name || p.a.h : p.a.h)}</button>` : esc(p.group && S.scope !== 'public' ? p.a.name || p.a.h : p.a.h)}${p.friends ? `<span class="gtag frtag">${svg('users', 'xs')} Friends</span>` : ''}${p.group && S.scope === 'public' ? `<button class="gtag" data-act="group" style="--c:${esc(p.group.color)}">${svg('lock', 'xs')}${esc(p.group.emoji)} ${esc(p.group.name)}</button>` : ''}</b>${p.place ? `<button class="loc" data-act="map">${esc(p.place.name)}</button>` : ''}</div><span class="when">${ago(p.t0 || p.t)}</span><button class="ib" data-act="more" aria-label="More">${svg('more')}</button></header>
      ${media}
      <div class="acts"><button class="ib like${liked ? ' on' : ''}" data-act="like" aria-label="Like" aria-pressed="${liked}">${svg('heart')}</button><button class="ib" data-act="comment" aria-label="Comment">${svg('comment')}</button>${canRepost(p) ? `<button class="ib rp${rpOn ? ' on' : ''}" data-act="repost" aria-label="Repost" aria-pressed="${rpOn}">${svg('repost')}${nRp ? `<small>${nRp}</small>` : ''}</button>` : ''}<button class="ib" data-act="share" aria-label="Share">${svg('send')}</button>${p.place ? `<button class="ib" data-act="map" aria-label="See on map">${svg('pin')}</button>` : ''}<span class="sp"></span><button class="ib save${saved ? ' on' : ''}" data-act="save" aria-label="Save">${svg('save')}</button></div>
      ${R ? `<div class="rvote"><span>${R.still > 1 ? `${R.still} people say it's still there · ` : R.still === 1 && R.mine !== 'still' ? '1 person says it\'s still there · ' : ''}up for ${fmtLeft(R.left)} more</span><button data-act="still" class="${R.mine === 'still' ? 'on' : ''}">${svg('eye', 'sm')} Still there</button><button data-act="cleared" class="${R.mine === 'cleared' ? 'on' : ''}">${svg('check', 'sm')} ${p.mine ? 'Resolved' : 'Cleared'}</button></div>` : ''}
      ${likeLine}${p.tag && !R ? `<div class="ptag">${/^[a-z][a-z0-9_]{1,29}$/i.test(p.tag) ? `<button class="htag" data-tag="${esc(p.tag.toLowerCase())}">#${esc(p.tag.toLowerCase())}</button>` : `#${esc(p.tag.toLowerCase())}`}</div>` : ''}
      ${cap ? `<div class="cap"><b>${esc(p.group && S.scope !== 'public' ? (p.a.name || p.a.h).split(' ')[0] : p.a.h)}</b> ${cap}</div>` : ''}${p.tagged && p.tagged.length ? withLine(p) : ''}
      ${p.link && p.card !== 'cam' ? `<a class="more" href="${esc(p.link)}" target="_blank" rel="noopener">${p.kind === 'news' ? 'Read the full story' : 'More details'}</a>` : ''}
      ${nC ? `<button class="more" data-act="comment">View ${nC} comment${nC > 1 ? 's' : ''}</button>` : ''}
    </article>`;
  }

  /* ---------- the newsroom: local news laid out like a real news app ---------- */
  // section colors are muted so photos carry the page
  const NSEC = { Safety: '#e0675a', Weather: '#5aa6e0', Roads: '#e8994a', Outdoors: '#8fbf6a', 'Things to do': '#c08ae0', Business: '#e0bf5a', Government: '#8fa9c4', Sports: '#5ac4b0', Community: '#d9a37f' };
  const NSEC_ORDER = ['Safety', 'Weather', 'Roads', 'Outdoors', 'Things to do', 'Community', 'Business', 'Government', 'Sports'];
  const NCAT_RX = [ // the same sorting the news collector does, for stories that arrive without a section
    ['Sports', /\b(football|basketball|baseball|softball|soccer|volleyball|playoffs?|semifinals?|championship|coach|tournament)/i],
    ['Safety', /\b(police|sheriff|deput|arrest|charged|indict|shooting|murder|homicide|missing|rescued?|jury|trial|sentenc|pleads?|guilty|convicted|crime|suspect|investigat|brush fire|house fire|burn ban|burn permits?|fire danger|evacuat|fatal)/i],
    ['Weather', /\b(weather|forecast|storms?\b|snow|icy|flood|tornado|freeze|frost|NWS|winter storm)/i],
    ['Roads', /\b(road|crash|wreck|closures?|lanes?\b|traffic|I-40|I-75|interstate|highway|parkway|TDOT|detour|bridge)/i],
    ['Outdoors', /\b(national park|Smokies|Great Smoky|trails?\b|hik(e|ing)|bears?\b|elk\b|wildlife|Cades Cove|rangers?\b|campgrounds?|waterfalls?)/i],
    ['Things to do', /\b(festival|Dollywood|concerts?|parades?|holiday|Christmas|lights?\b|Winterfest|shows?\b|theat(er|re)|museum|music)/i],
    ['Business', /\b(business|restaurants?|now open|opens\b|to close|jobs?\b|hiring|hotels?|shopping|Black Friday|tourism|stores?\b)/i],
    ['Government', /\b(mayor|commission|city council|alderm|board\b|schools?\b|vote|election|budget|ordinance)/i],
  ];
  const ncat = n => n.cat || (NCAT_RX.find(([, rx]) => rx.test(n.title + ' ' + (n.summary || n.text || ''))) || ['Community'])[0];
  // photos come through a free image service that shrinks them to the size on screen (a 40 KB WebP instead of a 400 KB JPEG)
  const nimg = (u, w, h) => /^https?:\/\//.test(u || '') ? `https://wsrv.nl/?url=${encodeURIComponent(u)}&w=${w}&h=${h || Math.round(w * 9 / 16)}&fit=cover&a=attention&output=webp&q=72` : u || '';
  const nimgTag = (u, w, h, eager) => `<img ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" src="${esc(nimg(u, w, h))}" data-o="${esc(u)}" alt="" onload="this.classList.add('in')" onerror="if(this.dataset.o&&this.src!==this.dataset.o){this.src=this.dataset.o}else{this.parentNode.classList.add('noimg');this.remove()}">`;
  const nthumb = (p, w, h) => p.img ? `<span class="nth nph" style="--c:${p.a.c}" data-i="${esc(p.a.i)}">${nimgTag(p.img, w, h)}</span>` : `<span class="nth none" style="--c:${p.a.c}"><b>${esc(p.a.i)}</b></span>`; // a photo that won't load becomes the newsroom's badge
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const longWhen = t => { const d = new Date(t); if (isNaN(d)) return ''; return d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }) + ' at ' + d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }); };
  const agoLong = t => { const s = (Date.now() - new Date(t)) / 1000; if (!(s >= 0)) return ''; if (s < 90) return 'Just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) { const h = Math.round(s / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); } const d = Math.round(s / 86400); return d === 1 ? 'Yesterday' : d + ' days ago'; };
  function newsItems() { // every story as a feed item, newest first, with its section
    return feedItemsCache().filter(x => x.kind === 'news').sort((a, b) => new Date(b.t || 0) - new Date(a.t || 0));
  }
  let fiCache = null, fiAt = 0;
  function feedItemsCache() { if (!fiCache || Date.now() - fiAt > 4000) { fiCache = feedItems(); fiAt = Date.now(); } return fiCache; }
  // the lead story: recent, with a photo, about here, and not sports
  function newsScore(p) { const hrs = (Date.now() - new Date(p.t || 0)) / 36e5; return (p.img ? 30 : 0) + (p.place ? 8 : 0) + (p.text ? 6 : 0) + (p.cat === 'Sports' ? -20 : 0) + (p.cat === 'Safety' || p.cat === 'Weather' || p.cat === 'Roads' ? 6 : 0) - hrs * 1.2; }
  const kicker = (p, withSrc) => `<span class="nk"><b style="--k:${NSEC[p.cat] || NSEC.Community}">${esc(p.cat)}</b>${withSrc ? `<span>${esc(p.a.name)}</span>` : p.place ? `<span>${esc(p.place.name)}</span>` : ''}</span>`;
  const nrow = (p, j) => `<article class="nrow post" data-id="${esc(p.id)}" style="animation-delay:${Math.min(j, 8) * 45}ms"><button class="nrowb" data-act="read">
      <div class="nrt">${kicker(p, true)}<b class="nhl">${esc(p.title)}</b><small>${agoLong(p.t)}${p.place ? ' · ' + esc(p.place.name) : ''}</small></div>
      ${nthumb(p, 168, 168)}</button></article>`;
  const nmid = (p, j) => `<article class="nmid post" data-id="${esc(p.id)}" style="animation-delay:${Math.min(j, 8) * 45}ms"><button class="nmidb" data-act="read">
      ${p.img ? `<span class="nph">${nimgTag(p.img, 720)}</span>` : ''}
      <div class="nmt">${kicker(p, true)}<b class="nhl">${esc(p.title)}</b>${p.text ? `<p>${esc(p.text)}</p>` : ''}<small>${agoLong(p.t)}${p.place ? ' · ' + esc(p.place.name) : ''}</small></div></button></article>`;
  function nhero(p) {
    return `<article class="nhero post" data-id="${esc(p.id)}"><button class="nherob" data-act="read" style="--c:${p.a.c}">
      ${p.img ? `<span class="nph">${nimgTag(p.img, 960, 640, true)}</span>` : ''}<span class="nshade"></span>
      <div class="nht"><span class="nlabel">${Date.now() - new Date(p.t) < 3 * 36e5 ? '<i class="pulse"></i>Developing' : 'Top story'}</span>${kicker(p, false)}<h2>${esc(p.title)}</h2>${p.text ? `<p>${esc(p.text)}</p>` : ''}<span class="nsrc">${avatar(p.a, 22)}<b>${esc(p.a.name)}</b><span>${agoLong(p.t)}</span></span></div></button></article>`;
  }
  // in the feed: one story, shown like a news app shows it, but it can still be liked, saved and shared
  function newsCard(p, j) {
    const liked = !!(S.likes[p.id] || S.serverLikes[p.id]), saved = !!S.saved[p.id];
    const media = p.img ? `<div class="media nph" data-act="read">${nimgTag(p.img, 720)}<span class="ncat" style="--k:${NSEC[p.cat] || NSEC.Community}">${esc(p.cat)}</span>${p.fresh ? '<span class="newtag">NEW</span>' : ''}<i class="burst">${svg('heart')}</i></div>` : '';
    return `<article class="post newspost${p.img ? '' : ' noph'}" data-id="${esc(p.id)}" style="animation-delay:${Math.min(j, 6) * 60}ms;--c:${p.a.c}">
      <header>${avatar(p.a, 32)}<div class="who"><b>${esc(p.a.name)}</b>${p.place ? `<button class="loc" data-act="map">${esc(p.place.name)}</button>` : '<span class="loc">Local news</span>'}</div><span class="when">${ago(p.t)}</span><button class="ib" data-act="more" aria-label="More">${svg('more')}</button></header>
      ${media}
      <div class="nbody" data-act="read">${p.img ? '' : `${kicker(p, false)}${p.fresh ? '<span class="newtag inl">NEW</span>' : ''}`}<h3 class="nhl">${esc(p.title)}</h3>${p.text ? `<p class="ndek">${esc(p.text)}</p>` : ''}<div class="nby">${p.author ? `By ${esc(p.author)} · ` : ''}${esc(agoLong(p.t))}</div></div>
      <div class="acts"><button class="ib like${liked ? ' on' : ''}" data-act="like" aria-label="Like" aria-pressed="${liked}">${svg('heart')}</button><button class="ib" data-act="comment" aria-label="Comment">${svg('comment')}</button><button class="ib" data-act="share" aria-label="Share">${svg('send')}</button>${p.place ? `<button class="ib" data-act="map" aria-label="See on map">${svg('pin')}</button>` : ''}<span class="sp"></span>${p.link ? `<a class="nread" href="${esc(p.link)}" target="_blank" rel="noopener">Full story ${svg('ext', 'xs')}</a>` : ''}<button class="ib save${saved ? ' on' : ''}" data-act="save" aria-label="Save">${svg('save')}</button></div>
    </article>`;
  }
  // a swipeable strip of top stories, near the top of the For you feed
  function newsRail() {
    const all = newsItems(); if (all.length < 3) return '';
    const top = [...all].sort((a, b) => newsScore(b) - newsScore(a)).slice(0, 8);
    return `<section class="nrail" aria-label="Top local stories"><div class="nrhead"><h4>Top stories</h4><button data-gonews>All local news ${svg('back', 'xs flip')}</button></div>
      <div class="nrscroll">${top.map(p => `<button class="nrc" data-read="${esc(p.id)}" style="--c:${p.a.c}">${p.img ? `<span class="nph" data-i="${esc(p.a.i)}">${nimgTag(p.img, 480, 300)}</span>` : `<span class="nph none"><b>${esc(p.a.i)}</b></span>`}<span class="nrct">${kicker(p, false)}<b>${esc(p.title)}</b><small>${esc(p.a.name)} · ${ago(p.t)}</small></span></button>`).join('')}</div></section>`;
  }
  function renderNewsroom(f) {
    const all = newsItems(); feedCache = all;
    const sec = S.nsec || 'all', src = S.nsrc || '';
    const counts = {}; all.forEach(p => counts[p.cat] = (counts[p.cat] || 0) + 1);
    const outlets = [...new Set(all.map(p => p.a.name))].map(n => ({ n, a: all.find(p => p.a.name === n).a, k: all.filter(p => p.a.name === n).length })).sort((a, b) => b.k - a.k);
    const today = new Date().toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' });
    let h = `<div class="nroom"><header class="nmast"><small>${esc(today)}</small><h2>Local News</h2><span>${all.length} stories from ${outlets.length} newsrooms in the last 3 days${Live.area && Live.area() === 'near' && Live.here ? ' around ' + esc(Live.here().n) : ''}</span></header>
      <div class="nsecs chips" role="tablist">${[['all', 'Top'], ...NSEC_ORDER.filter(c => counts[c]).map(c => [c, c])].map(([k, l]) => `<button data-nsec="${esc(k)}" aria-selected="${sec === k && !src}" style="--k:${NSEC[k] || 'var(--ink)'}">${esc(l)}${k !== 'all' ? ` <small>${counts[k]}</small>` : ''}</button>`).join('')}</div>
      <div class="nouts">${outlets.map(o => `<button data-nsrc="${esc(o.n)}" aria-pressed="${src === o.n}">${avatar(o.a, 40)}<span>${esc(o.n.replace(/ On Your Side$/, ''))}</span></button>`).join('')}</div>`;
    if (!all.length) h += `<div class="empty">${svg('search', 'big')}<b>No stories yet</b><span>${Live.area && Live.area() === 'near' && Live.here ? `Nothing from ${esc(Live.here().n)} or close by in the last 3 days. Tap Change above to see the whole Smokies area.` : 'Local newsrooms will show up here as they publish.'}</span></div>`;
    else if (sec === 'all' && !src) {
      const ranked = [...all].sort((a, b) => newsScore(b) - newsScore(a)); const used = new Set();
      const hero = ranked[0]; used.add(hero.id);
      const tops = ranked.filter(p => !used.has(p.id)).slice(0, 4); tops.forEach(p => used.add(p.id));
      h += nhero(hero) + `<div class="nblock">${tops.map(nrow).join('')}</div>`;
      NSEC_ORDER.forEach(c => {
        const items = all.filter(p => p.cat === c && !used.has(p.id)); if (!items.length) return;
        const lead = items.find(p => p.img) || items[0], rest = items.filter(p => p !== lead).slice(0, 2); [lead, ...rest].forEach(p => used.add(p.id));
        h += `<section class="nsec" style="--k:${NSEC[c]}"><h3><span>${esc(c)}</span>${items.length > 3 ? `<button data-nsec="${esc(c)}">See all ${items.length} ${svg('back', 'xs flip')}</button>` : ''}</h3>${nmid(lead, 0)}${rest.map(nrow).join('')}</section>`;
      });
      const more = all.filter(p => !used.has(p.id));
      if (more.length) h += `<section class="nsec"><h3><span>More local stories</span></h3>${more.slice(0, 30).map(nrow).join('')}</section>`;
    } else {
      const items = all.filter(p => (sec === 'all' || p.cat === sec) && (!src || p.a.name === src));
      const lead = items.find(p => p.img);
      h += `<section class="nsec solo" style="--k:${NSEC[sec] || 'var(--ember)'}"><h3><span>${esc(src || sec)}</span><small>${items.length} ${items.length === 1 ? 'story' : 'stories'}</small></h3>${lead ? nmid(lead, 0) : ''}${items.filter(p => p !== lead).map(nrow).join('')}</section>`;
    }
    h += `<p class="nfoot">Headlines and summaries come from each newsroom's own feed. Tap a story for the full report on their site.</p></div>`;
    f.innerHTML = h;
  }
  function onNewsClick(e) {
    const r = e.target.closest('[data-read]'); if (r) { const p = newsItems().find(x => x.id === r.dataset.read); if (p) openArticle(p, r); return true; }
    if (e.target.closest('[data-gonews]')) { S.filter = 'news'; S.nsec = 'all'; S.nsrc = ''; renderFeed(); $('#socialView').scrollTo({ top: 0, behavior: 'smooth' }); return true; }
    const s = e.target.closest('[data-nsec]'); if (s) { S.nsec = s.dataset.nsec; S.nsrc = ''; renderFeed(); const top = $('#fchips'); if (top) $('#socialView').scrollTo({ top: top.offsetTop - 8, behavior: 'smooth' }); return true; }
    const o = e.target.closest('[data-nsrc]'); if (o) { S.nsrc = S.nsrc === o.dataset.nsrc ? '' : o.dataset.nsrc; S.nsec = 'all'; renderFeed(); return true; }
    return false;
  }
  // the story page: big photo, headline, the newsroom's summary, and the way to the full report
  function openArticle(p, from) {
    let v = $('#newsView');
    if (!v) {
      v = document.createElement('div'); v.id = 'newsView'; v.hidden = true; document.body.appendChild(v);
      v.addEventListener('click', e => {
        if (e.target.closest('[data-x]')) return closeArticle();
        const r = e.target.closest('[data-read]'); if (r) { const q = newsItems().find(x => x.id === r.dataset.read); if (q) openArticle(q); return; }
        const a = e.target.closest('[data-na]'); if (!a) return; const q = v._p; if (!q) return;
        if (a.dataset.na === 'map') { closeArticle(); showOnMap(q); }
        if (a.dataset.na === 'share') share(q);
        if (a.dataset.na === 'save') { S.saved[q.id] = !S.saved[q.id]; if (!S.saved[q.id]) delete S.saved[q.id]; persist('saved'); a.classList.toggle('on', !!S.saved[q.id]); a.lastChild.textContent = S.saved[q.id] ? 'Saved' : 'Save'; bump(a); }
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !v.hidden) closeArticle(); });
    }
    const swap = !v.hidden; v._p = p;
    const all = newsItems(), same = all.filter(x => x.id !== p.id && x.a.name === p.a.name).slice(0, 3);
    const near = all.filter(x => x.id !== p.id && !same.includes(x) && (p.place && x.place && x.place.name === p.place.name)).slice(0, 3);
    const rel = near.length ? near : all.filter(x => x.id !== p.id && !same.includes(x) && x.cat === p.cat).slice(0, 3);
    const site = host(p.link), saved = !!S.saved[p.id];
    v.innerHTML = `<div class="nv"><header class="nvbar"><button class="ib" data-x aria-label="Back">${svg('back')}</button><span class="nvsrc">${avatar(p.a, 24)}<b>${esc(p.a.name)}</b></span><button class="ib" data-na="share" aria-label="Share">${svg('send')}</button></header>
      <div class="nvscroll">${p.img ? `<figure class="nvhero"><span class="nph">${nimgTag(p.img, 1080, 720, true)}</span><figcaption>Photo: ${esc(p.a.name)}</figcaption></figure>` : `<div class="nvhero none" style="--c:${p.a.c}"><b>${esc(p.a.i)}</b></div>`}
      <div class="nvbody">${kicker(p, false)}<h1>${esc(p.title)}</h1>${p.text ? `<p class="nvdek">${esc(p.text)}</p>` : ''}
        <div class="nvby">${avatar(p.a, 36)}<div><b>${p.author ? 'By ' + esc(p.author) : esc(p.a.name)}</b><span>${p.author ? esc(p.a.name) + ' · ' : ''}${esc(longWhen(p.t))}</span></div></div>
        ${p.link ? `<a class="nvread" href="${esc(p.link)}" target="_blank" rel="noopener"><span><b>Read the full story</b><small>${esc(site || p.a.name)}</small></span>${svg('ext')}</a>` : ''}
        <div class="nvacts">${p.place ? `<button data-na="map">${svg('pin', 'sm')}<span>${esc(p.place.name)}</span></button>` : ''}<button data-na="save" class="${saved ? 'on' : ''}">${svg('save', 'sm')}<span>${saved ? 'Saved' : 'Save'}</span></button><button data-na="share">${svg('send', 'sm')}<span>Share</span></button></div>
        <p class="nvnote">You're reading ${esc(p.a.name)}'s headline and summary. The full report, with all photos and video, is on their site.</p>
        ${same.length ? `<section class="nvmore"><h4>More from ${esc(p.a.name)}</h4>${same.map(x => `<button class="nvrow" data-read="${esc(x.id)}">${nthumb(x, 144, 144)}<span><b>${esc(x.title)}</b><small>${agoLong(x.t)}</small></span></button>`).join('')}</section>` : ''}
        ${rel.length ? `<section class="nvmore"><h4>${near.length ? 'Also in ' + esc(p.place.name) : 'More in ' + esc(p.cat)}</h4>${rel.map(x => `<button class="nvrow" data-read="${esc(x.id)}">${nthumb(x, 144, 144)}<span><b>${esc(x.title)}</b><small>${esc(x.a.name)} · ${agoLong(x.t)}</small></span></button>`).join('')}</section>` : ''}
      </div></div></div>`;
    v.hidden = false; v.classList.remove('out');
    if (swap) { v.classList.remove('swap'); void v.offsetWidth; v.classList.add('swap'); v.querySelector('.nvscroll').scrollTop = 0; }
    else { v.classList.remove('swap'); document.body.classList.add('reading'); }
  }
  function closeArticle() { const v = $('#newsView'); if (!v || v.hidden) return; v.classList.add('out'); document.body.classList.remove('reading'); setTimeout(() => { v.hidden = true; v.classList.remove('out', 'swap'); v.innerHTML = ''; }, 260); }

  /* ---------- stories: 24-hour photos, videos and words, kept apart from posts ---------- */
  // A story is a row in posts tagged "story" (or "story:N" for words on colour N). They never show in the feed,
  // on profiles or on the map; they live in the round bubbles at the top and are gone after a day.
  const STORY_BG = ['linear-gradient(165deg,#f2a65a 0%,#d9482b 100%)', 'linear-gradient(165deg,#5fae7f 0%,#1b4a37 100%)', 'linear-gradient(165deg,#5aa8e6 0%,#1f3f78 100%)', 'linear-gradient(165deg,#b57be0 0%,#45246e 100%)', 'linear-gradient(165deg,#f0c04a 0%,#a8561a 100%)', 'linear-gradient(165deg,#3d4a7a 0%,#0b1018 100%)'];
  const storyBg = tag => STORY_BG[(+String(tag || '').split(':')[1] || 0) % STORY_BG.length];
  const Seen = { // which story slides you've watched, on this device, for two days
    m: null,
    load() { if (this.m) return this.m; try { this.m = JSON.parse(localStorage.getItem('sl-storySeen') || '{}') || {}; } catch (e) { this.m = {}; } return this.m; },
    has(id) { return !!this.load()[id]; },
    add(id) { const m = this.load(); if (m[id]) return; m[id] = Date.now(); const cut = Date.now() - 2 * 864e5; for (const k in m) if (m[k] < cut) delete m[k]; try { localStorage.setItem('sl-storySeen', JSON.stringify(m)); } catch (e) { } },
  };
  function buildStories() {
    const L = Live.st; const st = [];
    const gid = S.scope !== 'public' && S.groups.some(g => g.id === S.scope) ? S.scope : null;
    if (gid && isPub(groupOf(gid))) { S.stories = []; return; } // no stories in public groups
    const live = (Cloud.on ? S.storyRows || [] : []).filter(r => Date.now() - new Date(r.created_at) < 864e5 && (!gid || r.group_id === gid)), byU = new Map();
    live.forEach(r => { if (!byU.has(r.user_id)) byU.set(r.user_id, []); byU.get(r.user_id).push(r); });
    const me = Cloud.user && Cloud.user.id;
    const people = [...byU.values()].map(rs => {
      rs.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)); // oldest first, like every story app
      const mine = rs[0].user_id === me;
      const slides = rs.slice(-20).map(r => ({ sid: r.id, seenKey: 'p' + r.id, img: imgOf(r.image_url), vid: r.video_url ? imgOf(r.video_url) : null, words: !r.image_url && !r.video_url, bg: storyBg(r.tag), caption: r.caption, t: r.created_at, group: groupOf(r.group_id) }));
      return { a: mine ? meAcct() : authorOf(rs[0]), uid: rs[0].user_id, mine, person: true, label: mine ? 'Your story' : (rs[0].name || rs[0].handle || 'someone').split(' ')[0], slides, latest: +new Date(rs[rs.length - 1].created_at) };
    });
    people.forEach(p => p.unseen = p.slides.some(s => !Seen.has(s.seenKey)));
    const mineP = people.find(p => p.mine);
    if (mineP) st.push(mineP);
    people.filter(p => !p.mine).sort((a, b) => b.unseen - a.unseen || b.latest - a.latest).slice(0, 30).forEach(p => st.push(p));
    if (gid) { S.stories = st; return; } // a family group's row is just its people
    // then the live world: weather, alerts, webcams, events, rivers, the sky tonight
    const hr = Math.floor(Date.now() / 36e5);
    const lv = o => { o.slides.forEach((s, j) => s.seenKey = s.seenKey || `l:${o.label}:${hr}:${j}`); o.unseen = o.slides.some(s => !Seen.has(s.seenKey)); st.push(o); };
    const myAl = L.alerts.filter(alertHere);
    if (myAl.length) lv({ a: acct('Weather'), label: 'Alerts', hot: true, slides: myAl.map(a => ({ alert: true, title: a.event, text: (a.headline || '').slice(0, 220), seenKey: 'al:' + (a.id || a.event) })) });
    if (L.wx) { const c = L.wx.current; lv({ a: acct('Weather'), label: 'Weather', slides: [{ wx: true, title: `${Math.round(c.temperature_2m)}° in Gatlinburg`, text: `Feels like ${Math.round(c.apparent_temperature)}°. Wind ${Math.round(c.wind_speed_10m)} mph, gusts ${Math.round(c.wind_gusts_10m)}. ${Math.round(c.cloud_cover)}% cloud cover.${L.grid && L.grid.summit ? ` Le Conte summit ${Math.round(L.grid.summit.temperature_2m)}°.` : ''}`, fly: { center: [-83.47, 35.64], zoom: 11.2, pitch: 74, bearing: 200 } }] }); }
    L.traffic.cameras.filter(c => c.img && c.still && c.kind !== 'road').forEach(c => lv({ a: { ...acct(c.source), photo: c.img }, label: c.name.replace(/ Webcam$/, ''), slides: [{ img: c.still ? c.img + '?r=' + Math.floor(Date.now() / 300000) : c.img, title: c.name, live: true, place: { name: c.name, lng: c.lng, lat: c.lat } }] }));
    const today = L.events.filter(e => e.place).slice(0, 8);
    if (today.length) lv({ a: acct('Gatlinburg'), label: 'Events', slides: today.map(e => ({ img: e.img, title: e.title, text: e.place.name, place: e.place })) });
    const risers = L.gauges.filter(g => g.cfs24 && g.cfs24.length > 3 && g.cfs24[g.cfs24.length - 1] > g.cfs24[g.cfs24.length - 4] * 1.15);
    if (L.gauges.length) lv({ a: acct('Rivers'), label: 'Rivers', hot: risers.length > 0, slides: [{ title: risers.length ? `${risers.length} river${risers.length > 1 ? 's' : ''} rising` : 'Rivers steady', text: L.gauges.slice(0, 5).map(g => `${g.name.replace(/ (NR|AT|AB|BL) .*/, '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase())}: ${g.cfs != null ? Math.round(g.cfs).toLocaleString() + ' cfs' : ''}`).join('\n') }] });
    if (sky.sun) lv({ a: { name: 'Sky', h: 'smokies.sky', c: '#33406b', i: '☾' }, label: 'Tonight', slides: [{ title: sky.sun.alt > 0 ? 'Sunset is coming' : 'The sky right now', text: `${phaseName(sky.sun.alt)}. ${moonName(sky.illum.phase)}, ${Math.round(sky.illum.frac * 100)}% lit.${Live.st.iss && Live.st.iss.alt > 0 ? ' The space station is overhead.' : ''}`, fly: { center: [-83.50, 35.60], zoom: 11, pitch: 80, bearing: 180 }, night: true }] });
    S.stories = st;
  }
  function renderStories() {
    const el = $('#stories'); if (!el) return;
    const mine = S.stories[0] && S.stories[0].mine ? S.stories[0] : null;
    const bub = (s, i) => `<button class="story${s.person ? ' person' : ' live'}${s.unseen ? ' new' : ' seen'}${s.hot ? ' hot' : ''}" data-s="${i}" aria-label="${esc(s.label)}${s.person ? '\'s story' : ''}">${avatar(s.a, 62)}<span>${esc(s.label)}</span></button>`;
    const firstLive = S.stories.findIndex(s => !s.person);
    el.innerHTML = `<button class="story me${mine ? (mine.unseen ? ' new' : ' seen') : ' add'}" data-s="${mine ? 0 : 'add'}" aria-label="${mine ? 'See your story' : 'Add to your story'}">${avatar(meAcct(), 62)}<i data-add aria-label="Add to your story">+</i><span>Your story</span></button>`
      + S.stories.map((s, i) => s.mine ? '' : (i === firstLive && i > (mine ? 1 : 0) ? '<i class="sdiv" aria-hidden="true"></i>' : '') + bub(s, i)).join('');
    el.querySelectorAll('.story').forEach(b => b.onclick = e => { bump(b.querySelector('.av') || b); if (e.target.closest('[data-add]') || b.dataset.s === 'add') return openStoryMaker(); openStory(+b.dataset.s); });
  }
  /* the viewer: tap right for next, left for back, hold to pause, swipe sideways for the next person, down to close */
  let storyT = 0; const SV = { i: 0, k: 0, left: 0, at: 0, paused: false };
  function storyNext() { const s = S.stories[SV.i]; if (s && SV.k + 1 < s.slides.length) openStory(SV.i, SV.k + 1); else nextPerson(1); }
  function storyPrev() { if (SV.k > 0) openStory(SV.i, SV.k - 1); else if (SV.i > 0) openStory(SV.i - 1, 0, -1); else openStory(SV.i, 0); }
  function nextPerson(dir) { const j = SV.i + dir; if (j < 0 || j >= S.stories.length) return closeStory(); openStory(j, dir > 0 ? Math.max(0, S.stories[j].slides.findIndex(x => !Seen.has(x.seenKey))) : 0, dir); }
  function storyTimer(ms) { clearTimeout(storyT); SV.left = ms; SV.at = Date.now(); SV.paused = false; storyT = setTimeout(storyNext, ms); }
  function storyHold(on) {
    const v = $('#storyView'); if (!v || v.hidden) return; const sv = v.querySelector('.slide video');
    if (on && !SV.paused) { SV.paused = true; clearTimeout(storyT); SV.left -= Date.now() - SV.at; if (sv) sv.pause(); v.classList.add('held'); }
    else if (!on && SV.paused) { SV.paused = false; v.classList.remove('held'); if (sv) sv.play().catch(() => {}); else { SV.at = Date.now(); storyT = setTimeout(storyNext, Math.max(300, SV.left)); } }
  }
  function openStory(i, k = 0, dir = 0) {
    const s = S.stories[i]; if (!s) return closeStory();
    const sl = s.slides[k]; if (!sl) return nextPerson(1);
    const swap = SV.i !== i; SV.i = i; SV.k = k; S.storyAt = i;
    const v = $('#storyView'), first = v.hidden; v.hidden = false; v.classList.remove('out', 'held', 'keep');
    const P = s.person, cls = sl.words ? 'words' : sl.alert ? 'alert' : sl.night ? 'night' : sl.wx ? 'wx' : '';
    const media = sl.vid ? `<video src="${esc(sl.vid)}" poster="${esc(sl.img || '')}" playsinline muted></video><button class="snd" data-snd aria-label="Sound on or off">${svg(Vid.sound ? 'sound' : 'mute', 'sm')}</button>` : sl.img ? `<img src="${esc(sl.img)}" alt="">` : '';
    const body = P ? (sl.words ? `<div class="say"><p>${esc(sl.caption || '').replace(/\n/g, '<br>')}</p></div>` : sl.caption ? `<div class="txt cap"><p>${esc(sl.caption).replace(/\n/g, '<br>')}</p></div>` : '')
      : `<div class="txt">${sl.live ? '<span class="badge">LIVE</span>' : ''}${sl.title ? `<h3>${esc(sl.title)}</h3>` : ''}${sl.text ? `<p>${esc(sl.text).replace(/\n/g, '<br>')}</p>` : ''}${sl.place || sl.fly ? `<button class="btn primary" data-go>${svg('pin', 'sm')} See it on the map</button>` : ''}</div>`;
    const foot = !P ? '' : s.mine ? `<footer class="sfoot"><button data-sadd>${svg('plus', 'sm')} Add more</button><span class="sp"></span><button data-sdel>${svg('trash', 'sm')} Delete</button></footer>`
      : `<footer class="sfoot"><button class="reply" data-sreply>${svg('send', 'sm')} Send ${esc(s.a.name.split(' ')[0])} a message</button></footer>`;
    v.innerHTML = `<div class="stage${swap && !first ? (dir < 0 ? ' fromL' : ' fromR') : ''}"><div class="bars">${s.slides.map((_, j) => `<i class="${j < k ? 'done' : j === k ? 'run' : ''}"><b></b></i>`).join('')}</div>
      <header>${avatar(s.a, 34)}<div class="swho"><b>${esc(P ? s.a.name : s.a.h)}</b><span>${sl.t ? ago(sl.t) : 'live'}${sl.group ? ` · ${svg('lock', 'xs')} ${esc(sl.group.name)}` : ''}</span></div><button class="ib" data-x aria-label="Close">${svg('close')}</button></header>
      <div class="slide ${cls}"${sl.words ? ` style="background:${sl.bg}"` : ''}>${media}${body}</div>
      <div class="tapzone" aria-hidden="true"></div>${foot}</div>`;
    Seen.add(sl.seenKey);
    v.querySelector('[data-x]').onclick = closeStory;
    const go = v.querySelector('[data-go]'); if (go) go.onclick = () => { closeStory(); setView('map'); whenMap().then(() => { stopOrbit(); map.flyTo({ ...(sl.fly || { center: [sl.place.lng, sl.place.lat], zoom: 14, pitch: 62 }), duration: 3000, curve: 1.5, easing: easeInOut, essential: true }); }); };
    const add = v.querySelector('[data-sadd]'); if (add) add.onclick = () => { closeStory(); openStoryMaker(); };
    const del = v.querySelector('[data-sdel]'); if (del) del.onclick = () => deleteStory(sl);
    const rep = v.querySelector('[data-sreply]'); if (rep) rep.onclick = () => { closeStory(); messageUser(s.uid); };
    // one gesture layer: a quick tap moves on, holding pauses, a swipe changes person or closes
    const tz = v.querySelector('.tapzone'); let g = null;
    tz.onpointerdown = e => { g = { x: e.clientX, y: e.clientY, t: Date.now() }; setTimeout(() => { if (g && Date.now() - g.t >= 220) storyHold(true); }, 230); };
    tz.onpointerup = e => {
      if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y, dt = Date.now() - g.t; g = null;
      if (dy > 90 && Math.abs(dy) > Math.abs(dx)) return closeStory();
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { storyHold(false); return nextPerson(dx < 0 ? 1 : -1); }
      if (dt < 220) { const r = v.getBoundingClientRect(); return e.clientX - r.left < r.width * 0.33 ? storyPrev() : storyNext(); }
      storyHold(false);
    };
    tz.onpointercancel = () => { g = null; storyHold(false); };
    tz.oncontextmenu = e => e.preventDefault();
    clearTimeout(storyT);
    const sv = v.querySelector('.slide video'), bar = v.querySelector('.bars i.run b');
    if (sv) { // a video runs as long as the video, with sound if you turned it on
      Vid.stop(); sv.muted = !Vid.sound; sv.play().catch(() => { sv.muted = true; sv.play().catch(() => {}); });
      sv.onloadedmetadata = () => { if (bar && isFinite(sv.duration)) bar.style.animationDuration = sv.duration.toFixed(1) + 's'; };
      sv.onended = storyNext; storyT = setTimeout(storyNext, 62000);
      v.querySelector('[data-snd]').onclick = e => { e.stopPropagation(); Vid.toggle(); sv.muted = !Vid.sound; if (sv.paused) sv.play().catch(() => {}); };
    } else { const ms = sl.words ? Math.min(9000, 4000 + (sl.caption || '').length * 45) : sl.img ? 6000 : 5000; if (bar) bar.style.animationDuration = ms + 'ms'; storyTimer(ms); }
  }
  function closeStory() { clearTimeout(storyT); const v = $('#storyView'); if (!v || v.hidden) return; const sv = v.querySelector('video'); if (sv) sv.pause(); v.classList.add('out'); setTimeout(() => { v.hidden = true; v.classList.remove('out', 'held'); v.innerHTML = ''; }, 280); SV.i = -1; renderStories(); }
  async function deleteStory(sl) {
    const v = $('#storyView'), b = v.querySelector('[data-sdel]');
    if (b && !b.classList.contains('sure')) { b.classList.add('sure'); b.innerHTML = `${svg('trash', 'sm')} Tap again to delete`; storyHold(true); v.classList.add('keep'); return; }
    const { error } = await Cloud.sb.from('posts').delete().eq('id', sl.sid);
    if (error) return showToast('Could not delete: ' + String(error.message).slice(0, 60));
    const r = (S.storyRows || []).find(x => x.id === sl.sid); if (r) Cloud.dropFiles([r.image_url, r.video_url]);
    S.storyRows = (S.storyRows || []).filter(x => x.id !== sl.sid); closeStory(); buildStories(); renderStories(); showToast('Deleted from your story');
  }
  /* making a story: a photo, a video or just words on colour. One screen, one button. */
  let sm = null;
  function openStoryMaker() {
    if (Cloud.on && !signedIn()) return needSignIn('Sign in to add to your story.', () => openStoryMaker());
    if (!Cloud.on) return showToast('Stories need the internet. Try again when you have signal.');
    sm = { img: null, video: null, prep: null, text: '', bg: Math.floor(Math.random() * STORY_BG.length), group: S.scope !== 'public' && privGroups().some(g => g.id === S.scope) ? S.scope : null, busy: false };
    let v = $('#storyMake'); if (!v) { v = document.createElement('div'); v.id = 'storyMake'; document.body.appendChild(v); }
    v.hidden = false; v.classList.remove('out'); drawStoryMaker();
  }
  function drawStoryMaker() {
    const v = $('#storyMake'), media = sm.video || sm.img, words = !media && !sm.prep;
    v.innerHTML = `<div class="mk${media ? ' has' : ''}" style="${words ? `background:${STORY_BG[sm.bg]}` : ''}">
      ${sm.video ? `<video class="mkm" src="${sm.video.url}" poster="${sm.img}" muted playsinline autoplay loop></video>` : sm.img ? `<img class="mkm" src="${sm.img}" alt="">` : ''}
      <header><button class="ib" data-mx aria-label="Close">${svg('close')}</button><b>Your story</b><span class="sp"></span>${media ? `<button class="mkchip" data-mclear>${svg('pen', 'sm')} Words only</button>` : ''}</header>
      ${sm.prep ? `<div class="mkprep">${svg('video', 'big')}<span>Getting your video ready <b>${Math.round(sm.prep.pct * 100)}%</b></span><div class="vbar"><i style="width:${Math.round(sm.prep.pct * 100)}%"></i></div></div>` : ''}
      <div class="mkwrite${media ? ' cap' : ''}"><textarea maxlength="${media ? 300 : 220}" rows="${media ? 2 : 4}" placeholder="${media ? 'Add a few words (optional)' : 'Tap to write something'}" aria-label="Words for your story">${esc(sm.text)}</textarea></div>
      ${words ? `<label class="mkpick"><input type="file" accept="image/*,video/*" hidden>${svg('camera', 'big')}<b>Add a photo or video</b><small>or just write on the colour</small></label>` : ''}
      <footer>
        ${words ? `<div class="mkbg" role="radiogroup" aria-label="Background colour">${STORY_BG.map((b, j) => `<button role="radio" aria-checked="${j === sm.bg}" aria-label="Colour ${j + 1}" data-bg="${j}" style="background:${b}"></button>`).join('')}</div>` : ''}
        ${privGroups().length ? `<div class="mkto"><small>Who sees it</small><div>${[{ id: null, emoji: '', name: 'Everyone', color: '#3f6f8f' }, ...privGroups()].map(g => `<button data-mg="${g.id || ''}" class="${(sm.group || null) === g.id ? 'on' : ''}">${g.id ? esc(g.emoji) + ' ' : svg('globe', 'xs')}${esc(g.name)}${g.id ? svg('lock', 'xs') : ''}</button>`).join('')}</div></div>` : ''}
        <button class="btn primary xl" data-mshare disabled>${avatar(meAcct(), 26)} Share to your story</button>
        <p>Gone in 24 hours. It won't show up in your posts.</p>
      </footer></div>`;
    v.querySelector('[data-mx]').onclick = closeStoryMaker;
    const ta = v.querySelector('textarea'); ta.oninput = () => { sm.text = ta.value; mkReady(); };
    const clr = v.querySelector('[data-mclear]'); if (clr) clr.onclick = () => { mkClearVideo(); sm.img = null; drawStoryMaker(); };
    v.querySelectorAll('[data-bg]').forEach(b => b.onclick = () => { sm.bg = +b.dataset.bg; v.querySelector('.mk').style.background = STORY_BG[sm.bg]; v.querySelectorAll('[data-bg]').forEach(x => x.setAttribute('aria-checked', x === b)); bump(b); });
    v.querySelectorAll('[data-mg]').forEach(b => b.onclick = () => { sm.group = b.dataset.mg || null; v.querySelectorAll('[data-mg]').forEach(x => x.classList.toggle('on', x === b)); bump(b); });
    v.querySelector('[data-mshare]').onclick = shareStory;
    const inp = v.querySelector('input[type=file]');
    if (inp) inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const isVid = /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name), mine = sm;
      if (!isVid) { sm.img = await shrink(f); return drawStoryMaker(); }
      const ctl = { stop: false }; sm.prep = { pct: 0, ctl }; drawStoryMaker();
      try {
        const r = await prepVideo(f, pct => { if (mine.prep) mine.prep.pct = pct; const bar = $('#storyMake .vbar i'), t = $('#storyMake .mkprep b'); if (bar) bar.style.width = Math.round(pct * 100) + '%'; if (t) t.textContent = Math.round(pct * 100) + '%'; }, ctl);
        if (sm !== mine || ctl.stop) return URL.revokeObjectURL(r.url);
        mine.video = r; mine.img = r.poster; mine.prep = null; drawStoryMaker();
        if (r.trimmed) showToast('Stories can be up to a minute, so it keeps the first 60 seconds');
      } catch (e) { if (sm !== mine || ctl.stop) return; mine.prep = null; drawStoryMaker(); showToast(String(e.message || e)); }
    };
    mkReady();
    if (words && !sm.text) setTimeout(() => { if (sm && !sm.img) { const t = $('#storyMake textarea'); if (t && matchMedia('(hover:hover)').matches) t.focus(); } }, 350);
  }
  function mkReady() { const b = $('#storyMake [data-mshare]'); if (b) b.disabled = !sm || sm.busy || !!sm.prep || !(sm.img || sm.video || sm.text.trim()); }
  function mkClearVideo() { if (sm && sm.video) { URL.revokeObjectURL(sm.video.url); sm.video = null; } if (sm && sm.prep) { sm.prep.ctl.stop = true; sm.prep = null; } }
  function closeStoryMaker() { mkClearVideo(); sm = null; const v = $('#storyMake'); if (!v) return; v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 280); }
  async function shareStory() {
    if (!sm || sm.busy) return; sm.busy = true; mkReady();
    const b = $('#storyMake [data-mshare]'); b.innerHTML = 'Sharing…';
    const d = sm, id = (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString(36), gid = d.group || null;
    let image_url = null, video_url = null;
    try {
      image_url = d.img ? (gid ? await Cloud.uploadGroup(d.img, gid, id) : await Cloud.upload(d.img, id)) : null;
      if (d.video) b.innerHTML = 'Uploading video…';
      video_url = d.video ? await Cloud.uploadVideo(d.video.blob, gid, id) : null;
      const row = { caption: d.text.trim().slice(0, 800), tag: image_url || video_url ? 'story' : 'story:' + d.bg, image_url };
      if (gid) row.group_id = gid;
      if (video_url) { row.video_url = video_url; row.video_meta = { dur: Math.round(d.video.dur * 10) / 10, w: d.video.w, h: d.video.h }; }
      const { error } = await Cloud.sb.from('posts').insert(row); if (error) throw error;
      await Cloud.loadFeed(); closeStoryMaker(); if (S.view !== 'feed') setView('feed'); else renderFeed();
      showToast(gid ? `Added to your story for ${groupOf(gid).name}` : 'Added to your story');
      requestAnimationFrame(() => { const me = $('#stories .story.me'); if (me) { me.classList.remove('fresh'); void me.offsetWidth; me.classList.add('fresh'); } });
    } catch (e) {
      Cloud.dropFiles([image_url, video_url]); d.busy = false; if (sm === d) { b.innerHTML = `${avatar(meAcct(), 26)} Share to your story`; mkReady(); }
      const m = String(e.message || e); showToast(/video_url|mime|not supported|exceeded|too large/i.test(m) && d.video ? 'Video stories are not switched on yet. Try a photo.' : 'Could not share: ' + m.slice(0, 60));
    }
  }

  /* ---------- views ---------- */
  function shell() {
    const nav = document.createElement('nav'); nav.id = 'tabbar'; nav.setAttribute('aria-label', 'Main');
    nav.innerHTML = `<div class="logo">${window.Brand ? Brand.mark(30) : ''}<span>Smokies <em>Live</em></span></div>` +
      [['feed', 'home', 'Feed'], ['map', 'map', 'Map'], ['create', 'plus', 'Share'], ['today', 'sun', 'Today'], ['profile', 'user', 'Profile'], ['more', 'menu', 'More']].map(([k, ic, l]) => `<button data-v="${k}" aria-label="${l}"${k === 'feed' ? ' aria-current="page"' : ''}>${svg(ic)}<span>${l}</span>${k === 'feed' ? '<i class="dot" hidden></i>' : ''}</button>`).join('');
    document.body.appendChild(nav);
    nav.querySelectorAll('button').forEach(b => b.onclick = () => { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); b.dataset.v === 'create' ? (window.UX ? UX.share() : openCreate()) : setView(b.dataset.v); });
    const v = document.createElement('div'); v.id = 'socialView'; v.hidden = true;
    v.innerHTML = `<div class="col"><div id="sv-feed" class="pane"><div class="ptr" aria-hidden="true"><i></i></div><header class="top"><div class="logo"><span>Smokies <em>Live</em></span></div><button class="rbtn" data-report>${svg('alert', 'sm')} Report</button><button class="ib frb" data-friends aria-label="Friends and people search">${svg('users')}<i class="cnt" hidden></i></button><button class="ib" data-v="activity" aria-label="Activity">${svg('heart')}</button><button class="ib dmb" data-dm aria-label="Messages">${svg('send')}<i class="cnt" hidden></i></button><button class="ib morebtn" data-v="more" aria-label="More">${svg('menu')}</button></header><div id="scopes" class="scopes" role="tablist" hidden></div><div id="stories" class="stories"></div><div id="fchips" class="chips" role="tablist"></div><div id="feed"></div></div>
      <div id="sv-activity" class="pane"></div><div id="sv-profile" class="pane"></div><div id="sv-today" class="pane"></div><div id="sv-more" class="pane"></div></div><aside class="side" id="sv-side"></aside>`;
    document.body.appendChild(v);
    v.querySelectorAll('[data-v]').forEach(b => b.onclick = () => setView(b.dataset.v));
    const st = document.createElement('div'); st.id = 'storyView'; st.hidden = true; document.body.appendChild(st);
    const cr = document.createElement('div'); cr.id = 'createView'; cr.hidden = true; document.body.appendChild(cr);
    const sh = document.createElement('div'); sh.id = 'sheetView'; sh.hidden = true; document.body.appendChild(sh);
    $('#feed').addEventListener('click', onFeedClick);
    v.querySelector('[data-report]').onclick = () => openCreate('report');
    $('#scopes').onclick = e => { const b = e.target.closest('[data-scope]'); if (b) { bump(b); setScope(b.dataset.scope); } };
    $('#fchips').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; const f = b.dataset.f; if (f === 'reels') { if (window.Reels) Reels.open(); return; } if (f === 'near' && !S.here && navigator.geolocation) navigator.geolocation.getCurrentPosition(p => { S.here = { lng: p.coords.longitude, lat: p.coords.latitude }; renderFeed(); }, () => {}, { timeout: 8000, maximumAge: 300000 }); S.filter = f; renderFeed(); $('#socialView').scrollTo({ top: 0, behavior: 'smooth' }); };
    pullToRefresh(v);
    $('#feed').addEventListener('dblclick', e => { const m = e.target.closest('.media'); if (m && !e.target.closest('.snd,.vplay')) { const id = m.closest('.post').dataset.id; if (S.likes[id] || S.serverLikes[id]) { const h = m.querySelector('.burst'); h.classList.remove('go'); void h.offsetWidth; h.classList.add('go'); } else like(id, true, m); } });
    let lastTap = 0; $('#feed').addEventListener('touchend', e => { const m = e.target.closest('.media'); if (!m || e.target.closest('.snd,.vplay')) return; const n = Date.now(); if (n - lastTap < 300) { const id = m.closest('.post').dataset.id; if (!(S.likes[id] || S.serverLikes[id])) like(id, true, m); else { const h = m.querySelector('.burst'); h.classList.remove('go'); void h.offsetWidth; h.classList.add('go'); } e.preventDefault(); } lastTap = n; });
  }
  function pullToRefresh(sv) {
    const ind = sv.querySelector('.ptr'); let y0 = null, dy = 0, busy = false;
    sv.addEventListener('touchstart', e => { if (S.view === 'feed' && sv.scrollTop <= 0 && !busy) { y0 = e.touches[0].clientY; dy = 0; } }, { passive: true });
    sv.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); const k = Math.min(1, dy / 90); ind.style.setProperty('--k', k); ind.classList.toggle('show', dy > 8); ind.classList.toggle('arm', dy > 90); }, { passive: true });
    sv.addEventListener('touchend', async () => {
      if (y0 == null) return; y0 = null;
      if (dy <= 90) { ind.classList.remove('show', 'arm'); return; }
      busy = true; ind.classList.add('spin');
      await Promise.race([Promise.all([Live.refresh ? Live.refresh() : null, Cloud.on ? Cloud.loadFeed() : null, Cloud.on ? Cloud.loadNews() : null]), new Promise(r => setTimeout(r, 12000))]);
      renderFeed(); drawUserPins(); ind.classList.remove('spin', 'show', 'arm'); busy = false;
    });
  }
  function setView(v) {
    if (v !== S.view) Wall.g = null; // coming back to a wall plays its entrance again
    S.view = v; document.body.dataset.view = v; if (window.UX) UX.closeSheet();
    document.querySelectorAll('#tabbar button').forEach(b => b.toggleAttribute('aria-current', b.dataset.v === v));
    const sv = $('#socialView');
    if (v === 'map') { if (window.__startMap) __startMap(); sv.classList.add('out'); setTimeout(() => { if (S.view === 'map') { sv.hidden = true; sv.classList.remove('out'); } }, 300); return; }
    sv.hidden = false; sv.classList.remove('out');
    ['feed', 'activity', 'profile', 'today', 'more'].forEach(k => $('#sv-' + k).hidden = k !== v);
    if (v === 'feed') renderFeed(); if (v === 'activity') renderActivity(); if (v === 'profile') renderProfile();
    if ((v === 'today' || v === 'more') && window.UX) UX.render(v, $('#sv-' + v)); Friends.badge();
    document.querySelectorAll('#tabbar button').forEach(b => b.toggleAttribute('aria-current', b.dataset.v === v || (b.dataset.v === 'feed' && (v === 'activity' || (v === 'more' && matchMedia('(max-width:760px)').matches)))));
    renderSide(); sv.scrollTop = 0;
    if (typeof closeMobile === 'function') closeMobile();
    if ($('#lcard')) $('#lcard').hidden = true;
  }
  let feedCache = [];
  const FILTERS = [['all', 'For you'], ['reels', 'Reels'], ['friends', 'Friends'], ['report', 'Happening now'], ['near', 'Near me'], ['news', 'News'], ['event', 'Events'], ['cam', 'Cameras'], ['user', 'People'], ['road', 'Roads']];
  function filtered(all) {
    const f = S.filter; if (f === 'all') return all;
    const newest = a => a.sort((x, y) => new Date(y.t || 0) - new Date(x.t || 0));
    if (f === 'friends') { const F = Friends.ids(); return newest(all.filter(x => x.ref && x.ref.uid && F.has(x.ref.uid) && !x.group)); }
    if (f === 'user') return newest(all.filter(x => x.kind === 'user'));
    if (f === 'near') { const c = S.here || map.getCenter(); return all.filter(x => x.place && km(c, x.place) < 25).sort((a, b) => km(c, a.place) - km(c, b.place)); }
    return all.filter(x => x.kind === f || (f === 'road' && x.kind === 'report' && ['closed', 'wreck', 'traffic', 'tree', 'ice', 'flood'].includes(x.rs.cat)));
  }
  function renderChips(all) {
    const n = all.filter(x => x.kind === 'report').length;
    $('#fchips').innerHTML = FILTERS.filter(([k]) => k !== 'friends' || S.filter === 'friends' || (signedIn() && Friends.list('friends').length)).map(([k, l]) => `<button data-f="${k}" aria-selected="${S.filter === k}">${k === 'near' ? svg('locate', 'sm') + ' ' : k === 'reels' ? svg('play', 'sm') + ' ' : ''}${l}${k === 'report' && n ? ` <i>${n}</i>` : ''}</button>`).join('') + (window.Market ? `<button data-market="" class="fchip-x">🏷️ Marketplace</button>` : '') + (window.Groups ? `<button data-pgroups="" class="fchip-x">${svg('users', 'sm')} Groups</button>` : '');
  }
  function renderScopes() {
    const el = $('#scopes'); if (!el) return;
    if (!Cloud.on || Cloud.groupsOff || (!signedIn() && !S.groups.length)) { el.hidden = true; return; } // visitors see groups once they've joined
    el.hidden = false;
    const tab = (id, emo, name, c) => `<button data-scope="${id}" aria-selected="${S.scope === id}" style="--c:${c}"><span class="ge">${emo}</span><b>${esc(name)}</b>${id !== 'public' && !isPub(groupOf(id)) ? svg('lock', 'xs') : ''}</button>`;
    el.innerHTML = tab('public', svg('globe', 'sm'), 'Smokies', '#3f6f8f') + S.groups.map(g => tab(g.id, esc(g.emoji), g.name, g.color)).join('') + `<button data-scope="new" class="gnew"><span class="ge">+</span><b>${S.groups.length ? 'Group' : 'Start a family group'}</b></button>`;
  }
  function setScope(id) {
    if (id === 'new') return openGroups();
    S.scope = id; Store.set('scope', id); S.filter = 'all'; Wall.g = null;
    if (S.view !== 'feed') setView('feed'); else renderFeed();
    $('#socialView').scrollTo({ top: 0, behavior: 'smooth' });
  }
  function renderGroupFeed(g) {
    const items = S.remote.filter(r => r.group_id === g.id).map(remoteItem);
    items.forEach(x => { if (isReport(x.tag)) { x.kind = 'report'; x.rs = rstate(x); } });
    feedCache = items.filter(x => !(x.kind === 'report' && x.rs.gone));
    buildStories(); renderStories(); $('#stories').classList.toggle('gstories', S.stories.length > 0);
    const pub = isPub(g), n = pub ? (window.Groups && Groups.count(g.id)) || 0 : (S.members[g.id] || []).length, wall = S.wall && !pub; if (!pub) Wall.loadFont();
    $('#feed').innerHTML = `<div class="ghead${pub ? ' gpub' : ''}" style="--c:${esc(g.color)}"><span class="gbig">${esc(g.emoji)}</span><div><h2>${esc(g.name)}</h2><span>${pub ? `${svg('users', 'xs')} Public group${n ? ` · ${n.toLocaleString()} member${n === 1 ? '' : 's'}` : ''} · anyone can read, members post` : `${svg('lock', 'xs')} Private${n ? ` · ${n} member${n === 1 ? '' : 's'}` : ''} · only members see this`}</span>${pub && g.status === 'pending' ? '<span class="gwait">⏳ Waiting for a moderator\'s OK. Only members see it until then.</span>' : ''}</div>
      <div class="gacts"><button class="btn primary big" data-g="write">${svg('pen', 'sm')} Write something</button><button class="btn primary big" data-g="post">${svg('camera', 'sm')} Add a photo</button>${pub ? '' : `<button class="btn" data-g="chat">${svg('comment', 'sm')} Chat</button>`}<button class="btn" data-g="invite">${svg(pub ? 'send' : 'link', 'sm')} ${pub ? 'Share' : 'Invite'}</button><button class="btn" data-g="members">${svg('users', 'sm')} ${pub ? 'About' : 'Members'}</button></div>
      ${pub ? '' : `<div class="gview" role="tablist" data-on="${wall ? 'wall' : 'list'}"><button role="tab" data-w="wall" aria-selected="${wall}">${svg('grid', 'xs')} Wall</button><button role="tab" data-w="list" aria-selected="${!wall}">${svg('comment', 'xs')} Posts</button><i></i></div>`}</div>` +
      (!feedCache.length && pub ? `<div class="empty"><span class="gbig">${esc(g.emoji)}</span><b>Start the conversation</b><span>Be the first to post in ${esc(g.name)}. Ask a question, share a photo or a tip.</span></div>`
        : !feedCache.length ? `<div class="wall empty-wall"><div class="pol ghost" style="--r:-3deg;--pc:#d94a3a"><i class="pin"></i><div class="ph">${svg('camera', 'big')}</div><div class="hw"><b>Your first memory</b><span>goes right here</span></div></div><p>Pin the first photo or note for ${esc(g.name)}. Only people in this group will ever see it.</p></div>`
        : wall ? Wall.html(feedCache, g.id) : feedCache.map(card).join(''));
    const f = $('#feed');
    f.querySelector('[data-g="post"]').onclick = () => openCreate('post');
    f.querySelector('[data-g="write"]').onclick = () => openCreate('write');
    f.querySelector('[data-g="invite"]').onclick = () => pub && window.Groups ? Groups.share(g) : showInvite(g);
    if (!pub) f.querySelector('[data-g="chat"]').onclick = () => openMessages('g:' + g.id);
    f.querySelector('[data-g="members"]').onclick = () => pub && window.Groups ? Groups.about(g) : openMembers(g);
    f.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { const w = b.dataset.w === 'wall'; if (w === S.wall) return; S.wall = w; Store.set('wall', w); renderGroupFeed(g); });
    if (wall) Wall.wire(f);
  }
  /* ---------- the group wall: every photo is a Polaroid pinned up, dated and labeled by hand ---------- */
  const Wall = {
    font: false,
    loadFont() { if (this.font) return; this.font = true; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&display=swap'; document.head.appendChild(l); },
    hash(id) { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); },
    day(t) { const d = new Date(t); return d.toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }) + (d.getFullYear() !== new Date().getFullYear() ? ` '${String(d.getFullYear()).slice(2)}` : ''); },
    spot(p) { return p.place && p.place.name !== 'Pinned spot' ? p.place.name.split(',')[0] : ''; },
    one(p, j, isNew) {
      const h = this.hash(p.id), r = ((h % 9) - 4) * 0.8 + (j % 2 ? 0.6 : -0.6), pin = h % 3 === 0 ? 'tape' : 'pin', hue = ['#d94a3a', '#e0a526', '#3f8f6f', '#3f6f9f'][h % 4];
      const me = Cloud.user && Cloud.user.id, tags = tagNames(p), who = tags.length ? `<span class="w">w/ ${esc(andList(tags.sort((x, y) => (y.id === me) - (x.id === me)).map(m => m.id === me ? 'you' : m.name.split(' ')[0])))}</span>` : '';
      const delay = `animation-delay:${Math.min(j, 8) * 55}ms`;
      if (!p.img) { // words only, or a report: a sticky note
        const R = p.kind === 'report' && RC[(p.tag || '').slice(2)];
        const words = p.text || (R ? R[0] : ''), sz = words.length <= 40 ? ' big' : words.length > 120 ? ' long' : '';
        return `<button class="pol note${R ? ' rep' : ''}${sz}${isNew ? ' fresh' : ''}" data-id="${esc(p.id)}" style="--r:${r.toFixed(1)}deg;--pc:${hue};${delay}"><i class="${pin}"></i>${this.counts(p)}<div class="hw"><p>${R ? R[1] + ' ' : ''}${esc(words.slice(0, 280))}</p><span class="d">${this.day(p.t)}${this.spot(p) ? ' · ' + esc(this.spot(p)) : ''}</span>${who}</div><span class="by">${avatar(p.a, 20)}</span></button>`;
      }
      return `<button class="pol${isNew ? ' fresh' : ''}" data-id="${esc(p.id)}" style="--r:${r.toFixed(1)}deg;--pc:${hue};${delay}"><i class="${pin}"></i><div class="ph"><img src="${esc(p.img)}" alt="" loading="lazy" decoding="async">${p.vid ? `<span class="vb">${svg('play', 'sm')}</span>` : ''}${p.more && p.more.length ? `<span class="vb stk">+${p.more.length}</span>` : ''}</div>
        <div class="hw"><span class="d">${this.day(p.t)}</span>${this.spot(p) ? `<span class="l">${esc(this.spot(p))}</span>` : ''}${who}</div><span class="by">${avatar(p.a, 20)}</span>${this.counts(p)}</button>`;
    },
    counts(p) { return p.ncom || p.likes ? `<span class="ct">${p.likes ? `${svg('heart', 'xs')}${p.likes}` : ''}${p.ncom ? ` ${svg('comment', 'xs')}${p.ncom}` : ''}</span>` : ''; },
    html(items, gid) { // a redraw of the same wall stays still; only photos that just arrived drop in
      const calm = this.g === gid, seen = this.seen || new Set(); this.g = gid; this.seen = new Set(items.map(p => p.id));
      return `<div class="wall${calm ? ' calm' : ''}">${items.map((p, j) => this.one(p, j, calm && !seen.has(p.id))).join('')}</div>`; },
    wire(f) { const w = f.querySelector('.wall'); if (w) w.onclick = e => { const b = e.target.closest('.pol[data-id]'); if (b) this.open(b.dataset.id, b); }; },
    open(id, from) { // lift the Polaroid off the wall and show the whole post
      const p = feedCache.find(x => x.id === id); if (!p) return;
      let v = $('#wallZoom'); if (!v) { v = document.createElement('div'); v.id = 'wallZoom'; document.body.appendChild(v); v.addEventListener('click', e => { if (e.target.closest('[data-zx]')) return this.close(); onFeedClick(e); const a = e.target.closest('[data-act]'); if (a && /^(map|group)$/.test(a.dataset.act)) this.close(); }); document.addEventListener('keydown', e => { if (e.key === 'Escape') this.close(); }); }
      v.hidden = false; v.className = '';
      v.innerHTML = `<div class="scrim" data-zx></div><div class="wz"><button class="ib zx" data-zx aria-label="Close">${svg('close')}</button>${p.img ? `<div class="wzcap hw2"><span>${this.day(p.t)}</span>${this.spot(p) ? `<span>${esc(this.spot(p))}</span>` : ''}</div>` : ''}${card(p, 0)}</div>`;
      const box = v.querySelector('.wz');
      const cap = box.querySelector('.wzcap'), med = box.querySelector('.post .media'); if (cap && med) med.after(cap); // the handwriting sits right under the photo, like the real thing
      if (from && box.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) { // grows out of the Polaroid you tapped
        const a = from.getBoundingClientRect(), b = box.getBoundingClientRect(), sx = a.width / b.width;
        from.classList.add('lifted');
        box.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${sx}) rotate(${getComputedStyle(from).getPropertyValue('--r') || '0deg'})`, opacity: .6 }, { transform: 'translate(0,0) scale(1.015) rotate(0deg)', opacity: 1, offset: .75 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
        v.querySelector('.scrim').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
      }
      this.from = from;
    },
    close() {
      const v = $('#wallZoom'); if (!v || v.hidden) return; Vid.stop(); v.classList.add('out');
      if (this.from) this.from.classList.remove('lifted');
      setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 240);
    },
  };
  function renderFeed() { drawFeed(); if (window.Reels && S.filter === 'all' && S.scope === 'public') Reels.rail($('#feed')); const f = $('#feed'), ab = glance() || areaBar(); if (!f || !ab || f.querySelector('.areabar,.glance')) return; f.insertAdjacentHTML('afterbegin', ab); f.querySelector('[data-area]').onclick = e => areaMenu(e.currentTarget); glanceWire(f); glanceTick(); }
  function drawFeed() { renderScopes(); const g = S.scope !== 'public' && S.groups.find(x => x.id === S.scope); document.body.classList.toggle('ingroup', !!g); if (g) return renderGroupFeed(g);
    if (window.ForYou && S.filter === 'all') ForYou.load();
    buildStories(); renderStories(); const all = feedItems(); fiCache = all; fiAt = Date.now(); renderChips(all); const f = $('#feed');
    if (S.filter === 'news') return renderNewsroom(f);
    feedCache = filtered(all);
    if (!feedCache.length && all.length) { f.innerHTML = `<div class="empty">${svg(S.filter === 'report' ? 'alert' : 'search', 'big')}<b>${S.filter === 'report' ? 'All quiet right now' : S.filter === 'friends' ? 'No posts from friends yet' : 'Nothing here yet'}</b><span>${S.filter === 'report' ? 'No open community reports. See something on the road or trail? Let people know.' : S.filter === 'near' ? 'Nothing posted within 25 km of you.' : S.filter === 'friends' ? 'When your friends share photos, they show up here.' : 'Try another filter.'}</span>${S.filter === 'report' || S.filter === 'near' ? '<button class="btn primary" data-newrep>Report something</button>' : ''}</div>`; const nb = f.querySelector('[data-newrep]'); if (nb) nb.onclick = () => openCreate('report'); return; }
    if (feedCache.length) return pageFeed(f);
    f.innerHTML = feedCache.length ? feedCache.map(card).join('') : `<div class="empty"${Live.st.blocked ? '' : ' data-wait'}>${Live.st.blocked ? `The feed needs live data, which this preview blocks. Open <a href="${SITE}" target="_blank" rel="noopener">the full site</a>.` : '<span class="skel" aria-label="Loading the latest from the mountains"><i></i><i></i><i></i></span>'}</div>`; }
  // the feed draws a page at a time as you scroll, so phones stay smooth
  const PAGE = 10; let shown = 0, pager = null;
  function pageFeed(f) {
    shown = Math.min(feedCache.length, PAGE + 2); const first = feedCache.slice(0, shown).map(card); if (window.Ads) Ads.mix(first, 0); if (S.filter === 'all') first.splice(Math.min(2, first.length), 0, newsRail()); if (S.filter === 'all' && window.Buzz) { const r = Buzz.rail(); if (r) first.splice(Math.min(5, first.length), 0, r); } if (S.filter === 'all' && window.ForYou) { const c = ForYou.card(); if (c) { const lead = feedCache.findIndex(x => x.kind !== 'alert' && x.kind !== 'report'); first.splice(Math.min((lead < 0 ? feedCache.length : lead) + 2, first.length), 0, c); } } f.innerHTML = first.join('') + '<div class="more-sentinel" aria-hidden="true"></div>'; if (window.ForYou) ForYou.watch(f); if (window.Ads) Ads.after(f);
    if (pager) pager.disconnect();
    if (!('IntersectionObserver' in window)) { f.insertAdjacentHTML('beforeend', feedCache.slice(shown).map(card).join('')); shown = feedCache.length; return; }
    pager = new IntersectionObserver(es => { if (!es[0].isIntersecting || shown >= feedCache.length) return; const sen = f.querySelector('.more-sentinel'); const next = feedCache.slice(shown, shown + PAGE); shown += next.length; const nh = next.map((p, j) => card(p, j)); if (window.Ads) Ads.mix(nh, shown - next.length); sen.insertAdjacentHTML('beforebegin', nh.join('')); if (window.ForYou) ForYou.watch(f); if (window.Ads) Ads.after(f); if (shown >= feedCache.length) pager.disconnect(); }, { root: null, rootMargin: '1200px 0px' });
    pager.observe(f.querySelector('.more-sentinel'));
  }
  function newStory(n) { // a story just landed from the collector
    if (!n || S.news.some(x => x.id === n.id)) return;
    S.news.unshift(n); S.freshNews.add(n.id);
    if (S.view !== 'feed' || S.scope !== 'public') return;
    const sv = $('#socialView');
    if (sv.scrollTop < 120 && S.filter === 'all') return renderFeed();
    let pill = $('#newPill');
    if (!pill) { pill = document.createElement('button'); pill.id = 'newPill'; pill.onclick = () => { pill.classList.add('out'); sv.scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => { pill.remove(); S.filter = 'all'; renderFeed(); }, 350); }; sv.appendChild(pill); pill.dataset.n = 0; const onS = () => { if (sv.scrollTop < 60 && pill.isConnected) { sv.removeEventListener('scroll', onS); pill.click(); } }; sv.addEventListener('scroll', onS, { passive: true }); }
    pill.dataset.n = +pill.dataset.n + 1; const a = acct(n.source);
    pill.innerHTML = `${svg('back', 'sm up')}<span class="av sm" style="--c:${a.c}"><b>${esc(a.i)}</b></span>${+pill.dataset.n} new ${+pill.dataset.n === 1 ? 'story' : 'stories'}`;
    pill.classList.remove('bounce'); void pill.offsetWidth; pill.classList.add('bounce');
    // stories that land while you scroll join the part of the feed you haven't reached yet
    const item = feedItems().find(x => x.id === 'n' + n.id);
    if (item && shown < feedCache.length) { feedCache.splice(shown, 0, item); }
    else if (item) { const f = $('#feed'), sen = f.querySelector('.more-sentinel'); feedCache.push(item); if (sen) { sen.insertAdjacentHTML('beforebegin', card(item, 0)); shown++; } }
  }
  function renderSide() {
    const L = Live.st; const el = $('#sv-side'); if (!el) return;
    const me = meAcct();
    el.innerHTML = `<div class="meRow">${avatar(me, 44)}<div><b>${esc(me.h)}</b><span>${esc(me.name)}</span></div><button class="link" data-p>${S.me ? 'Edit' : 'Set up'}</button></div>
      ${L.wx ? `<div class="sideCard"><small>Right now</small><b>${Math.round(L.wx.current.temperature_2m)}° · ${esc(document.getElementById('wxDesc') ? document.getElementById('wxDesc').querySelector('b')?.textContent || '' : '')}</b><span>${L.alerts.filter(alertHere).length ? esc(L.alerts.filter(alertHere)[0].event) : 'No weather alerts for ' + esc(Live.here ? Live.here().n : 'you')}</span></div>` : ''}
      <button class="btn primary sideRep" data-rep>${svg('alert', 'sm')} Report something</button>
      ${Cloud.on && !Cloud.groupsOff ? `<div class="sideHead">Groups</div>${S.groups.map(g => `<button class="meRow sm grow" data-scope="${g.id}"><span class="gdot" style="--c:${esc(g.color)}">${esc(g.emoji)}</span><div><b>${esc(g.name)}</b><span>${isPub(g) ? (g.role === 'owner' ? 'Public · you run it' : 'Public group') : g.role === 'owner' ? 'You run this group' : 'Member'}</span></div></button>`).join('')}<button class="meRow sm grow" data-scope="new"><span class="gdot">+</span><div><b>Create or join a group</b><span>A private feed for your family</span></div></button>` : ''}
      <div class="sideHead">Accounts in your feed</div>${[...new Set([...L.news.map(n => n.source), ...L.events.map(e => e.source)])].slice(0, 6).map(s => { const a = acct(s); return `<div class="meRow sm">${avatar(a, 32)}<div><b>${esc(a.h)}</b><span>${esc(s)}</span></div></div>`; }).join('')}
      <p class="fine">Smokies Live · open data from NWS, USGS, NASA, the National Park Service and local newsrooms.</p>`;
    const p = el.querySelector('[data-p]'); if (p) p.onclick = editProfile;
    el.querySelector('[data-rep]').onclick = () => openCreate('report');
    el.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => setScope(b.dataset.scope));
    if (window.Desk) Desk.side(el); // big screens: weather, heads up, map, trending, coming up
  }
  function onFeedClick(e, cache) {
    if (!cache && onNewsClick(e)) return;
    const b = e.target.closest('[data-act]'); if (!b || !b.closest('.post')) return; const id = b.closest('.post').dataset.id; const p = (Array.isArray(cache) ? cache : feedCache).find(x => x.id === id); if (!p) return;
    const act = b.dataset.act;
    if (act === 'user' && p.ref && p.ref.uid) return openUser(p.ref.uid);
    if (act === 'like') like(id, !(S.likes[id] || S.serverLikes[id]), b.closest('.post').querySelector('.media'), p, b.closest('.post'));
    if (act === 'repost' && window.Buzz) return Buzz.repost(p, b);
    if (act === 'quote' && window.Buzz && p.quote) return Buzz.openPost(p.quote.ref.sid);
    if (act === 'viauser' && p.via) return openUser(p.via.uid);
    if (act === 'save') { S.saved[id] = !S.saved[id]; if (!S.saved[id]) delete S.saved[id]; persist('saved'); b.classList.toggle('on', !!S.saved[id]); bump(b); }
    if (act === 'share') share(p);
    if (act === 'still' || act === 'cleared') vote(p, act);
    if (act === 'group' && p.group) setScope(p.group.id);
    if (act === 'map') showOnMap(p);
    if (act === 'comment') openComments(p);
    if (act === 'more') openMore(p);
    if (act === 'read') { if (e.target.closest('a')) return; openArticle(p, b); }
    if (act === 'sound') Vid.toggle();
    if (act === 'reels' && window.Reels) Reels.open(p.ref.sid);
    if (act === 'vplay') { const v = b.parentNode.querySelector('video'); if (v) { v.dataset.go = 1; v.paused ? Vid.play(v) : v.pause(); } }
  }
  function bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  async function vote(p, v) {
    const remote = p.ref && p.ref.remote;
    if (remote) {
      if (Cloud.votesOff) return showToast('Voting turns on after the latest database update');
      if (!signedIn()) return needSignIn('Sign in to confirm or clear reports.');
      const cur = voteOf(p.id); const off = cur.mine === v;
      const { error } = off ? await Cloud.sb.from('report_votes').delete().eq('post_id', p.ref.sid).eq('user_id', Cloud.user.id) : await Cloud.sb.from('report_votes').upsert({ post_id: p.ref.sid, user_id: Cloud.user.id, vote: v, created_at: new Date().toISOString() });
      if (error) return showToast('Could not save your answer');
      await Cloud.loadVotes();
    } else { if (S.rvotes[p.id] && S.rvotes[p.id].v === v) delete S.rvotes[p.id]; else S.rvotes[p.id] = { v, t: Date.now() }; persist('rvotes'); }
    const R = rstate(p); p.rs = R;
    const el = document.querySelector(`.post[data-id="${CSS.escape(p.id)}"]`);
    if (R.gone) { showToast(p.mine ? 'Marked resolved. Thanks for the update.' : 'Thanks. It will come down once others agree.'); if (el) { el.classList.add('leave'); setTimeout(() => { renderFeed(); drawUserPins(); }, 420); } return; }
    if (v === 'still' && R.mine === 'still') showToast('Thanks. The report stays up longer.');
    if (el) { const j = document.createElement('div'); j.innerHTML = card(p, 0); el.replaceWith(j.firstElementChild); }
    drawUserPins();
  }
  function like(id, on, media, pp, el) {
    const p = pp || feedCache.find(x => x.id === id);
    if (p && p.ref && p.ref.remote) {
      if (!signedIn()) return needSignIn('Sign in to like posts and join the conversation.');
      if (on) { S.serverLikes[id] = 1; p.likes = (p.likes || 0) + 1; Cloud.sb.from('likes').insert({ post_id: p.ref.sid }).then(() => {}); }
      else { delete S.serverLikes[id]; p.likes = Math.max(0, (p.likes || 1) - 1); Cloud.sb.from('likes').delete().eq('post_id', p.ref.sid).eq('user_id', Cloud.user.id).then(() => {}); }
      const post = el || document.querySelector(`.post[data-id="${CSS.escape(id)}"]`); if (!post) return;
      const btn = post.querySelector('.like'); btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on); bump(btn);
      let lk = post.querySelector('.likes'); if (!lk && p.likes) { lk = document.createElement('div'); lk.className = 'likes'; post.querySelector('.acts').after(lk); } if (lk) { if (p.likes) lk.textContent = `${p.likes.toLocaleString()} like${p.likes > 1 ? 's' : ''}`; else lk.remove(); }
      if (on && media) { const h = media.querySelector('.burst'); if (h) { h.classList.remove('go'); void h.offsetWidth; h.classList.add('go'); } }
      return;
    }
    if (on) S.likes[id] = Date.now(); else delete S.likes[id]; persist('likes');
    const post = document.querySelector(`.post[data-id="${CSS.escape(id)}"]`); if (!post) return;
    const btn = post.querySelector('.like'); btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on); bump(btn);
    let lk = post.querySelector('.likes'); if (on && !lk) { lk = document.createElement('div'); lk.className = 'likes'; lk.textContent = 'You liked this'; post.querySelector('.acts').after(lk); } else if (!on && lk) lk.remove();
    if (on && media) { const h = media.querySelector('.burst'); if (h) { h.classList.remove('go'); void h.offsetWidth; h.classList.add('go'); } }
  }
  async function share(p) {
    const url = SITE + '#post=' + encodeURIComponent(p.id); const title = p.title || p.text || 'Smokies Live';
    try { if (navigator.share) { await navigator.share({ title, text: p.place ? `${title} · ${p.place.name}` : title, url: p.link || url }); return; } } catch (e) { return; }
    try { await navigator.clipboard.writeText(p.link || url); showToast('Link copied'); } catch (e) { showToast('Sharing is not available here'); }
  }
  function showOnMap(p) {
    setView('map');
    whenMap().then(() => { // the map may still be starting if this is tapped right after the app opens
      if (p.refK) { Live.focus(p.refK, p.refI); return; }
      if (p.place) { stopOrbit(); map.flyTo({ center: [p.place.lng, p.place.lat], zoom: 15.2, pitch: 62, duration: 2800, curve: 1.4, easing: easeInOut, essential: true }); setTimeout(() => focusPin(p.ref && p.ref.id), 2900); }
    });
  }
  function sheet(html, onReady) {
    const s = $('#sheetView'); s.hidden = false; s.innerHTML = `<div class="scrim" data-x></div><div class="sheet"><i class="grab"></i>${html}</div>`;
    s.querySelectorAll('[data-x]').forEach(x => x.onclick = closeSheet);
    let y0 = null; const sh = s.querySelector('.sheet'); sh.ontouchstart = e => { if (sh.scrollTop <= 0) y0 = e.touches[0].clientY; }; sh.ontouchend = e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 80) closeSheet(); y0 = null; };
    if (onReady) onReady(s);
  }
  function closeSheet() { const s = $('#sheetView'); s.classList.add('out'); setTimeout(() => { s.hidden = true; s.classList.remove('out'); s.innerHTML = ''; }, 260); }
  async function openComments(p) {
    if (p.ref && p.ref.remote) { // replies sit under the comment they answer, one level deep, so it reads like a conversation
      const cols = 'id,body,created_at,user_id,profiles(handle,name,avatar_url)';
      let { data, error } = await Cloud.sb.from('comments').select(cols + ',parent_id').eq('post_id', p.ref.sid).order('created_at');
      if (error) ({ data } = await Cloud.sb.from('comments').select(cols).eq('post_id', p.ref.sid).order('created_at'));
      const all = data || [], ids = new Set(all.map(c => c.id)), canReply = !error && signedIn();
      const who = c => (c.profiles || {}), nm = c => esc(p.group ? who(c).name || who(c).handle || 'someone' : who(c).handle || 'someone');
      const one = (c, reply) => `<div class="cm${reply ? ' reply' : ''}">${avatar(authorOf(who(c)), reply ? 24 : 30)}<div><b>${nm(c)}</b> ${rich(c.body)}<small>${ago(c.created_at)}${canReply ? ` · <button class="crep" data-rep="${esc(reply ? c.parent_id : c.id)}" data-h="${esc(who(c).handle || '')}">Reply</button>` : ''}</small></div>${window.Safety && !(Cloud.user && c.user_id === Cloud.user.id) ? `<button class="cmore" data-cm="${c.id}" data-u="${c.user_id}" data-h="${esc(who(c).handle || '')}" aria-label="Report or block">${svg('more', 'sm')}</button>` : ''}</div>`;
      const tops = all.filter(c => !c.parent_id || !ids.has(c.parent_id)), kids = id => all.filter(c => c.parent_id === id);
      const html = tops.map(c => { const k = kids(c.id); return one(c) + (k.length ? `<div class="creplies${k.length > 3 ? ' fold' : ''}">${k.map(x => one(x, true)).join('')}${k.length > 3 ? `<button class="cshow">View ${k.length - 2} more replies</button>` : ''}</div>` : ''); }).join('');
      sheet(`<h4>Comments</h4><div class="clist">${all.length ? html : '<p class="fine">No comments yet. Start the conversation.</p>'}</div>
        <div class="crto" hidden>Replying to <b></b><button type="button" aria-label="Stop replying">${svg('close', 'xs')}</button></div>
        <form class="cform">${avatar(meAcct(), 30)}<input name="c" placeholder="${!signedIn() ? 'Sign in to comment' : p.group ? 'Write a note…' : 'Add a comment…'}" autocomplete="off" maxlength="400" aria-label="Your comment"><button class="link">${p.group ? 'Send' : 'Post'}</button></form>`, sh => {
        const f = sh.querySelector('form'), to = sh.querySelector('.crto');
        sh.querySelectorAll('[data-cm]').forEach(b => b.onclick = () => Safety.menu('comment', b.dataset.cm, { id: b.dataset.u, handle: b.dataset.h }));
        sh.querySelectorAll('.cshow').forEach(b => b.onclick = () => { b.parentNode.classList.remove('fold'); b.remove(); });
        const stop = () => { delete f.dataset.parent; to.hidden = true; };
        to.querySelector('button').onclick = () => { stop(); f.c.value = f.c.value.replace(/^@[a-z0-9._]+\s*/i, ''); };
        sh.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => {
          f.dataset.parent = b.dataset.rep; to.hidden = false; to.querySelector('b').textContent = '@' + (b.dataset.h || 'them');
          const tag = b.dataset.h ? '@' + b.dataset.h + ' ' : ''; if (tag && !f.c.value.startsWith(tag)) f.c.value = tag + f.c.value.replace(/^@[a-z0-9._]+\s*/i, '');
          f.c.focus(); f.c.setSelectionRange(f.c.value.length, f.c.value.length); bump(to);
        });
        if (window.Buzz) Buzz.suggest(f.c, p.group ? p.group.id : null);
        f.onsubmit = async e => { e.preventDefault(); if (!signedIn()) return needSignIn('Sign in to comment.'); const t = f.c.value.trim(); if (!t) return;
          const row = { post_id: p.ref.sid, body: t }; if (f.dataset.parent) row.parent_id = f.dataset.parent;
          const { error } = await Cloud.sb.from('comments').insert(row);
          if (error) return showToast(/Slow down|isn't there/.test(error.message || '') ? error.message : 'Could not post the comment');
          p.ncom = (p.ncom || 0) + 1; closeSheet(); setTimeout(() => openComments(p), 300); };
      });
      return;
    }
    const list = S.comments[p.id] || [];
    sheet(`<h4>Comments</h4><div class="clist">${list.length ? list.map(c => `<div class="cm">${avatar(meAcct(), 30)}<div><b>${esc(meAcct().h)}</b> ${esc(c.text)}<small>${ago(c.t)}</small></div></div>`).join('') : '<p class="fine">No comments yet.</p>'}</div>
      <p class="fine">${Store.shared ? '' : 'Comments are saved on this device for now. They become public once shared accounts are switched on.'}</p>
      <form class="cform">${avatar(meAcct(), 30)}<input name="c" placeholder="Add a comment…" autocomplete="off" maxlength="400"><button class="link">Post</button></form>`, s => {
      const f = s.querySelector('form'); f.querySelector('input').focus();
      f.onsubmit = e => { e.preventDefault(); const t = f.c.value.trim(); if (!t) return; (S.comments[p.id] = S.comments[p.id] || []).push({ text: t, t: new Date().toISOString() }); persist('comments'); closeSheet(); renderFeed(); };
    });
  }
  function openMore(p) {
    const mine = !!p.mine;
    sheet(`<div class="menu">${p.place ? '<button data-m="map">See on map</button>' : ''}<button data-m="share">Share</button>${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">Open original</a>` : ''}${!mine && p.ref && p.ref.uid && Cloud.on ? `<button data-m="user">See @${esc(p.ref.h || 'their')} profile</button>` : ''}${!mine && p.ref && p.ref.remote && Cloud.on ? `<button data-m="dm">Message @${esc(p.ref.h || 'them')}</button>` : ''}${window.ForYou && p.kind === 'user' && p.ref && p.ref.remote && Cloud.on ? `<button data-m="fywhy">Why am I seeing this?</button>${mine ? '' : '<button data-m="fyless">Show me less like this</button>'}` : ''}${mine && window.Ads && Ads.canBoost() && p.kind === 'user' && p.ref && p.ref.remote && !p.group && !p.friends && !p.rp && !/^(story|R:)/.test(p.tag || '') ? '<button data-m="boost">📣 Boost this post</button>' : ''}${mine ? '<button data-m="del" class="danger">Delete post</button>' : '<button data-m="report" class="danger">Report</button>'}${!mine && p.ref && p.ref.remote && p.ref.uid && window.Safety ? `<button data-m="block" class="danger">Block @${esc(p.ref.h || 'them')}</button>` : ''}<button data-x>Cancel</button></div>`, s => {
      s.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => {
        const m = b.dataset.m; closeSheet();
        if (m === 'map') showOnMap(p); if (m === 'share') share(p); if (m === 'dm') messageUser(p.ref.uid); if (m === 'user') openUser(p.ref.uid);
        if (m === 'del') {
          if (p.ref.remote) { const { error } = await Cloud.sb.from('posts').delete().eq('id', p.ref.sid); if (error) return showToast('Could not delete'); Cloud.dropFiles([p.ref.img, p.ref.vid, ...(p.ref.more || [])]); await Cloud.loadFeed(); }
          else { S.posts = S.posts.filter(x => x.id !== p.ref.id); await persist('posts'); }
          refresh(); showToast('Post deleted');
        }
        if (m === 'block') return Safety.block({ id: p.ref.uid, handle: p.ref.h });
        if (m === 'fywhy') return setTimeout(() => ForYou.explain(p), 260);
        if (m === 'boost') return Ads.boost({ postId: p.ref.sid });
        if (m === 'fyless') return ForYou.less(p);
        if (m === 'report') {
          if (p.ref && p.ref.remote && window.Safety) return setTimeout(() => Safety.report('post', p.ref.sid, { id: p.ref.uid, handle: p.ref.h }), 280);
          if (p.ref && p.ref.remote) { if (!signedIn()) return needSignIn('Sign in to report a post.'); await Cloud.sb.from('reports').insert({ post_id: p.ref.sid, reason: 'reported from app' }); showToast('Thanks. A moderator will review it.'); }
          else showToast('Thanks for the report.');
        }
      });
    });
  }

  /* ---------- create: a photo post or a community report ---------- */
  const TAGS = ['Sighting', 'Wildlife', 'Trail', 'Weather', 'Traffic', 'Event', 'Food', 'View'];
  let draft = null;
  function openCreate(mode = 'post', cat = null, text = '') {
    const c = typeof map !== 'undefined' && map ? map.getCenter() : Live.here();
    const write = mode === 'write'; if (write) mode = 'post';
    draft = { mode, cat, write, img: null, more: [], caption: String(text || '').slice(0, 800), tag: null, place: { name: placeName(c), lng: c.lng, lat: c.lat }, placeSet: false, tagged: [], group: S.scope !== 'public' && S.groups.some(g => g.id === S.scope) ? S.scope : null };
    const v = $('#createView'); v.hidden = false; v.classList.remove('out');
    v.innerHTML = `<div class="cbox"><header><button class="ib" data-x aria-label="Close">${svg('close')}</button><div class="seg" role="tablist"><button data-mode="post">Post</button><button data-mode="report">Report</button><i></i></div><button class="link" data-share disabled>Share</button></header>
      <div class="cbody"></div></div>`;
    v.querySelector('[data-x]').onclick = closeCreate;
    v.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { draft.mode = b.dataset.mode; drawCreate(); });
    v.querySelector('[data-share]').onclick = publish;
    drawCreate();
    if (mode === 'report') autoLocate();
    if (write) setTimeout(() => { const t = v.querySelector('textarea'); if (t) t.focus(); }, 320);
  }
  function autoLocate() { // reports are about where you are; use your location if you already allowed it
    if (!navigator.permissions || !navigator.geolocation) return;
    navigator.permissions.query({ name: 'geolocation' }).then(r => { if (r.state === 'granted') locateMe(true); }).catch(() => {});
  }
  function locateMe(quiet) {
    if (!navigator.geolocation) return quiet || showToast('Location is not available');
    navigator.geolocation.getCurrentPosition(p => { const ll = { lng: p.coords.longitude, lat: p.coords.latitude }; S.here = ll; if (!draft) return; draft.place = { ...ll, name: placeName(ll) }; draft.placeSet = true; const el = $('#crPlace'); if (el) { el.textContent = draft.place.name; el.closest('.where').classList.add('set'); } },
      () => quiet || showToast('Could not get your location'), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }
  function drawCreate() {
    const v = $('#createView'), R = draft.mode === 'report', W = !R && draft.write && !draft.img && !draft.video && !draft.prep; // writing: words first, a photo is optional
    v.querySelector('.seg').dataset.on = draft.mode;
    v.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-selected', b.dataset.mode === draft.mode));
    const photo = draft.prep ? `<div class="pick vprep"><div class="ph">${svg('video', 'big')}<span>Getting your video ready <b>${Math.round(draft.prep.pct * 100)}%</b></span><div class="vbar"><i style="width:${Math.round(draft.prep.pct * 100)}%"></i></div><small>Making it light so it plays smoothly on phones</small></div></div>`
      : draft.video ? `<label class="pick has vid"><input type="file" accept="image/*,video/*" hidden><video class="prev" src="${draft.video.url}" poster="${draft.img}" muted playsinline autoplay loop></video><span class="vlen">${svg('video', 'xs')} ${fmtDur(draft.video.dur)}</span><span class="chg">${svg('camera', 'sm')} Change</span></label>`
      : draft.img ? `<label class="pick has"><input type="file" accept="image/*,video/*" hidden><img class="prev" src="${draft.img}" alt=""><span class="chg">${svg('camera', 'sm')} Change</span></label>${R ? '' : moreStrip()}`
      : `<label class="pick${R || W ? ' small' : ''}"><input type="file" accept="image/*,video/*"${R ? '' : ' multiple'} hidden><div class="ph">${svg('camera', 'big')}<span>${R || W ? 'Add a photo or video (optional)' : 'Add a photo or video'}</span>${R || W ? '' : '<small>Videos can be up to a minute long</small>'}</div></label>`;
    const box = `<textarea maxlength="800" class="${W ? 'say' : ''}" placeholder="${R ? 'Add details: which lane, how bad, what to watch for (optional)' : W ? 'What\'s on your mind?' : 'Write a caption…'}" rows="${W ? 5 : 3}" aria-label="${W ? 'What you want to say' : 'Caption'}">${esc(draft.caption)}</textarea>`;
    v.querySelector('.cbody').innerHTML = (R ? `<div class="rgrid">${Object.entries(RC).map(([k, [l, e, c]]) => `<button data-cat="${k}" style="--c:${c}" class="${draft.cat === k ? 'on' : ''}"><span>${e}</span>${l}</button>`).join('')}</div>` : '') + (W ? `<div class="fields wfirst">${box}</div>` : '') + photo +
      `<div class="fields">${W ? '' : box}
      ${R || ((Easy.on || W) && draft.group) ? '' : `<div class="tags">${TAGS.map(t => `<button data-t="${t}" class="${draft.tag === t ? 'on' : ''}">${t}</button>`).join('')}</div>`}
      ${Cloud.on && (S.groups.length || (signedIn() && !Friends.off && !R)) ? `<div class="shareto"><small>Share with</small><div>${[{ id: null, emoji: '', name: 'Everyone', color: '#3f6f8f' }, ...(R || Friends.off || !signedIn() ? [] : [{ id: 'friends', emoji: '👥', name: 'Friends', color: '#8a6fc4' }]), ...S.groups].map(g => `<button data-gid="${g.id || ''}" class="${(g.id === 'friends' ? draft.friends : !draft.friends && (draft.group || null) === g.id) ? 'on' : ''}" style="--c:${esc(g.color)}">${g.id ? esc(g.emoji) + ' ' : svg('globe', 'xs')}${esc(g.name)}${g.id && !isPub(g) ? svg('lock', 'xs') : ''}</button>`).join('')}</div></div>` : ''}
      ${!R && draft.group ? tagRow() : ''}
      <button class="where${draft.placeSet ? ' set' : ''}" data-where>${svg('pin')}<div><b id="crPlace">${esc(draft.place.name)}</b><small>${R ? 'Where is it? Tap to search or move the pin.' : 'Tap to search for a place or set it on the map'}</small></div><span class="link" data-gps>${svg('locate', 'sm')} Here</span></button>
      <button class="btn primary xl cshare" data-share2 disabled>Share</button>
      <p class="fine">${R ? 'Reports show on everyone\'s map and feed and come down on their own after a few hours unless people say it\'s still there. For emergencies, call 911 first.' : Store.shared ? (signedIn() ? 'Your post is public and appears on everyone\'s map. Keep it kind and safe: no faces of strangers, no exact locations of wildlife dens or nests.' : 'You will be asked to sign in when you share.') : 'For now your posts are saved on this device and shown on your map.'}</p></div>`;
    const inp = v.querySelector('label.pick input[type=file]');
    const lab = v.querySelector('label.pick'); if (lab) lab.addEventListener('click', primeAudio);
    const isVidFile = f => /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name);
    const addMore = async files => { // extra photos for a carousel post (up to 10 in all)
      const room = MAXPH - 1 - draft.more.length, pics = files.filter(f => !isVidFile(f));
      if (pics.length > room) showToast(`One post holds up to ${MAXPH} photos`);
      for (const f of pics.slice(0, Math.max(0, room))) draft.more.push(await shrink(f));
      drawCreate();
    };
    const am = v.querySelector('.morestrip input[type=file]'); if (am) am.onchange = () => addMore([...am.files]);
    v.querySelectorAll('.morestrip [data-rm]').forEach(b => b.onclick = e => { e.preventDefault(); draft.more.splice(+b.dataset.rm, 1); drawCreate(); });
    if (inp) inp.onchange = async () => {
      const all = [...inp.files], f = all[0]; if (!f) return;
      const isVid = isVidFile(f);
      clearVideo();
      if (!isVid) { draft.img = await shrink(f); if (all.length > 1) return addMore(all.slice(1)); return drawCreate(); }
      draft.more = [];
      const d = draft, ctl = { stop: false }; d.img = null; d.prep = { pct: 0, ctl }; drawCreate();
      try {
        const r = await prepVideo(f, pct => { if (d.prep) d.prep.pct = pct; const bar = $('#createView .vbar i'), t = $('#createView .vprep b'); if (bar) bar.style.width = Math.round(pct * 100) + '%'; if (t) t.textContent = Math.round(pct * 100) + '%'; }, ctl);
        if (draft !== d || ctl.stop) return URL.revokeObjectURL(r.url);
        d.video = r; d.img = r.poster; d.prep = null; drawCreate();
        if (r.trimmed) showToast('Videos can be up to a minute, so it keeps the first 60 seconds');
      } catch (e) { if (draft !== d || ctl.stop) return; d.prep = null; drawCreate(); showToast(String(e.message || e)); }
    };
    v.querySelector('textarea').oninput = e => { draft.caption = e.target.value; ready(); };
    if (window.Buzz && Cloud.on && draft.mode !== 'report') Buzz.suggest(v.querySelector('textarea'), draft.group);
    v.querySelectorAll('.tags button').forEach(b => b.onclick = () => { draft.tag = draft.tag === b.dataset.t ? null : b.dataset.t; v.querySelectorAll('.tags button').forEach(x => x.classList.toggle('on', x.dataset.t === draft.tag)); });
    const fine = () => { const el = v.querySelector('.fields > .fine'); if (el && draft.group) el.textContent = isPub(groupOf(draft.group)) ? `Posted in ${groupOf(draft.group).name}, a public group: anyone can read it, members can comment.` : `Only members of ${groupOf(draft.group).name} can see this post${draft.img ? ' and its photo' : ''}. It stays off the public map and feed.`; else if (el && draft.friends) el.textContent = 'Only you and your friends can see this post. It stays off the public map and feed for everyone else.'; };
    v.querySelectorAll('.shareto button').forEach(b => b.onclick = () => { const was = draft.group, id = b.dataset.gid || null; draft.friends = id === 'friends'; draft.group = draft.friends ? null : id; if (draft.group !== was) draft.tagged = []; bump(b); drawCreate(); });
    v.querySelectorAll('.tagwho [data-tu]').forEach(b => b.onclick = () => { const u = b.dataset.tu, i = draft.tagged.indexOf(u); if (i < 0) draft.tagged.push(u); else draft.tagged.splice(i, 1); b.classList.toggle('on', i < 0); b.setAttribute('aria-pressed', i < 0); bump(b); const c = v.querySelector('.tagwho small em'); if (c) c.textContent = draft.tagged.length ? `${draft.tagged.length} tagged` : ''; });
    fine();
    v.querySelectorAll('.rgrid button').forEach(b => b.onclick = () => { draft.cat = b.dataset.cat; v.querySelectorAll('.rgrid button').forEach(x => x.classList.toggle('on', x === b)); bump(b); ready(); });
    const s2 = v.querySelector('[data-share2]'); if (s2) s2.onclick = publish;
    v.querySelector('[data-where]').onclick = async e => {
      if (e.target.closest('[data-gps]')) return locateMe();
      const p = await pickPlace(draft.place, R ? 'Where is it?' : 'Where was this?');
      if (p) { draft.place = p; draft.placeSet = true; drawCreate(); }
    };
    ready();
  }
  function tagRow() { // tag fellow members of the group you're sharing with
    const me = Cloud.user && Cloud.user.id, ms = (S.members[draft.group] || []).filter(m => m.id !== me);
    if (!ms.length) return `<div class="tagwho"><small>Tag people</small><p class="fine">Invite family or friends to this group, then you can tag them in photos.</p></div>`;
    return `<div class="tagwho"><small>Tag people <em>${draft.tagged.length ? draft.tagged.length + ' tagged' : ''}</em></small><div>${ms.map(m => `<button data-tu="${esc(m.id)}" class="${draft.tagged.includes(m.id) ? 'on' : ''}" aria-pressed="${draft.tagged.includes(m.id)}">${avatar(m, 24)}<span>${esc(m.name)}</span><i>${svg('check', 'xs')}</i></button>`).join('')}</div></div>`;
  }
  function ready() {
    const b = $('#createView [data-share]'), b2 = $('#createView [data-share2]'); if (!b) return;
    const off = !!draft.prep || (draft.mode === 'report' ? !draft.cat : !(draft.img || draft.caption.trim())), g = draft.group && groupOf(draft.group);
    b.textContent = draft.mode === 'report' ? 'Send' : 'Share'; b.disabled = off;
    if (b2) { b2.disabled = off; b2.textContent = draft.prep ? 'Getting your video ready…' : off ? (draft.mode === 'report' ? 'Pick what you saw first' : 'Add a photo or write something first') : draft.mode === 'report' ? 'Send report' : g ? `Share with ${g.name}` : 'Share'; }
  }

  /* ---------- places: search the gazetteer and set a spot with a pin ---------- */
  let PLACES = null;
  const placesReady = () => PLACES ? Promise.resolve(PLACES) : fetch(BASE + 'search.json').then(r => r.json()).then(j => (PLACES = j)).catch(() => (PLACES = []));
  const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const km = (a, b) => Math.hypot((a.lng - b.lng) * 90.3, (a.lat - b.lat) * 111.2);
  function searchPlaces(q, near) {
    const n = norm(q); if (n.length < 2 || !PLACES) return [];
    const ll = q.match(/^\s*(-?\d{2}\.\d+)\s*[, ]\s*(-?\d{2}\.\d+)\s*$/);
    if (ll) { const a = +ll[1], b = +ll[2]; const p = Math.abs(a) < 40 ? [a, b] : [b, a]; return [[`${p[0].toFixed(5)}, ${p[1].toFixed(5)}`, p[1], p[0], 'Coordinates', 9]]; }
    const out = [];
    for (const p of PLACES) {
      const nm = p._n || (p._n = norm(p[0])); const i = nm.indexOf(n); if (i < 0) continue;
      const score = (i === 0 ? 0 : nm[i - 1] === ' ' ? 1 : 3) + (p[4] <= 1 ? -0.6 : 0) + (near ? Math.min(2.5, km(near, { lng: p[1], lat: p[2] }) / 12) : 0) + nm.length / 50;
      out.push([score, p]);
    }
    return out.sort((x, y) => x[0] - y[0]).slice(0, 8).map(x => x[1]);
  }
  function pickPlace(start, title) {
    return whenMap().then(() => new Promise(resolve => {
      const cam = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
      document.body.classList.add('picking'); stopOrbit();
      const v = document.createElement('div'); v.id = 'pickView';
      v.innerHTML = `<div class="pk-top"><button class="ib" data-x aria-label="Back">${svg('back')}</button><label class="pk-search">${svg('search', 'sm')}<input type="search" placeholder="Search places, businesses, trails" autocomplete="off" enterkeyhint="search" aria-label="Search places"></label></div>
        <div class="pk-res" hidden></div>
        <div class="pk-pin" aria-hidden="true"><svg viewBox="0 0 40 52"><path d="M20 50S4 32 4 19a16 16 0 0 1 32 0c0 13-16 31-16 31z"/><circle cx="20" cy="19" r="6.5"/></svg><i></i></div>
        <div class="pk-card"><small>${esc(title || 'Set the location')}</small><div class="pk-name"><b></b><span></span></div><div class="pk-acts"><button class="btn" data-gps>${svg('locate', 'sm')} My location</button><button class="btn primary" data-ok>Set location</button></div><p class="fine">Drag the map to move the pin, or tap a spot.</p></div>`;
      document.body.appendChild(v);
      const pin = v.querySelector('.pk-pin'), nameB = v.querySelector('.pk-name b'), nameS = v.querySelector('.pk-name span'), inp = v.querySelector('input'), res = v.querySelector('.pk-res');
      let lock = null; // a searched place keeps its exact name until the pin moves away from it
      const label = () => { const c = map.getCenter(); if (lock && km(lock, c) > 0.06) lock = null; nameB.textContent = lock ? lock.name : placeName(c); nameS.textContent = `${c.lat.toFixed(5)}°N ${Math.abs(c.lng).toFixed(5)}°W`; };
      const onMove = () => { pin.classList.add('lift'); pin.classList.remove('drop'); };
      const onEnd = () => { pin.classList.remove('lift'); void pin.offsetWidth; pin.classList.add('drop'); label(); };
      const onClick = e => map.easeTo({ center: e.lngLat, duration: 450 });
      map.on('movestart', onMove); map.on('moveend', onEnd); map.on('click', onClick);
      const done = val => {
        map.off('movestart', onMove); map.off('moveend', onEnd); map.off('click', onClick);
        v.classList.add('out'); document.body.classList.remove('picking');
        setTimeout(() => { v.remove(); map.jumpTo(cam); }, 260); resolve(val);
      };
      v.querySelector('[data-x]').onclick = () => done(null);
      v.querySelector('[data-ok]').onclick = () => { const c = map.getCenter(); done({ name: nameB.textContent, lng: c.lng, lat: c.lat }); };
      v.querySelector('[data-gps]').onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { lock = null; map.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 16, duration: 1400 }); }, () => showToast('Could not get your location'), { enableHighAccuracy: true, timeout: 10000 }) : showToast('Location is not available');
      const show = () => {
        const list = searchPlaces(inp.value, map.getCenter());
        res.hidden = !inp.value.trim();
        res.innerHTML = list.length ? list.map((p, i) => `<button data-i="${i}" style="animation-delay:${i * 30}ms">${svg('pin', 'sm')}<div><b>${esc(p[0])}</b><span>${esc(p[3].charAt(0).toUpperCase() + p[3].slice(1))} · ${km(map.getCenter(), { lng: p[1], lat: p[2] }).toFixed(1)} km</span></div></button>`).join('') : `<p class="fine">${PLACES ? 'No matches. Try a shorter name, or move the map by hand.' : 'Loading places…'}</p>`;
        res.querySelectorAll('button').forEach(b => b.onclick = () => { const p = list[+b.dataset.i]; inp.value = p[0]; inp.blur(); res.hidden = true; lock = { name: p[0], lng: p[1], lat: p[2] }; map.flyTo({ center: [p[1], p[2]], zoom: Math.max(15.5, map.getZoom()), pitch: 35, duration: 1600, essential: true }); });
      };
      inp.oninput = show; inp.onfocus = () => { placesReady().then(show); };
      inp.onkeydown = e => { if (e.key === 'Enter') { const b = res.querySelector('button'); if (b) b.click(); } };
      lock = start && start.name && !/°N/.test(start.name) ? { ...start } : null;
      map.flyTo({ center: [start.lng, start.lat], zoom: Math.max(15, Math.min(17, map.getZoom() + 2)), pitch: 30, bearing: map.getBearing(), duration: 1100, essential: true });
      label(); placesReady();
    }));
  }
  const MAXPH = 10; // photos in one post
  const moreStrip = () => !draft.img || draft.video ? '' : `<div class="morestrip">${draft.more.map((m, k) => `<span class="mth"><img src="${m}" alt="Photo ${k + 2}"><button data-rm="${k}" aria-label="Remove photo ${k + 2}">${svg('close', 'xs')}</button></span>`).join('')}${draft.more.length < MAXPH - 1 ? `<label class="madd"><input type="file" accept="image/*" multiple hidden data-nopick>${svg('plus', 'sm')}<span>${draft.more.length ? 'More' : 'Add photos'}</span></label>` : ''}<small>${draft.more.length ? `${draft.more.length + 1} photos in one post · people swipe through them` : `Up to ${MAXPH} photos in one post`}</small></div>`;
  function clearVideo() { if (!draft) return; if (draft.prep) draft.prep.ctl.stop = true; if (draft.video) URL.revokeObjectURL(draft.video.url); draft.prep = null; draft.video = null; }
  function closeCreate() { clearVideo(); const v = $('#createView'); v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 280); }
  function shrink(file) { // phone photos are huge: keep 1080 px on the long side
    return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1080 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', 0.84)); }; img.onerror = rej; img.src = URL.createObjectURL(file); });
  }
  const JUNK = /national park|^cades cove,|great smok(e)?y mountains$/i; // business listings that claim the whole park
  function placeName(ll) { // a business or landmark right there, else the town you're in or near, else coordinates
    const src = PLACES || window.__placeIndex || []; let poi = null, pd = 1e9, town = null, td = 1e9, peak = null, kd = 1e9;
    for (const p of src) {
      const d = km(ll, { lng: p[1], lat: p[2] });
      if (p[4] === 3) { if (d < pd && !JUNK.test(p[0]) && !JUNK.test(p[3])) { pd = d; poi = p; } }
      else if (p[4] === 1) { const w = /town|city/.test(p[3]) ? d * 0.45 : /village/.test(p[3]) ? d * 0.7 : d; if (w < td) { td = w; town = p; } }
      else if (d < kd) { kd = d; peak = p; }
    }
    if (poi && pd < 0.08) return poi[0];
    if (town && td < 0.7) return town[0];
    if (peak && kd < 0.6) return peak[0];
    if (town && td < 3.5) return 'Near ' + town[0];
    if (peak && kd < 2.5) return 'Near ' + peak[0];
    return `${ll.lat.toFixed(4)}°N ${Math.abs(ll.lng).toFixed(4)}°W`;
  }
  /* ---------- video: shrink on the phone, then play light in the feed ---------- */
  // Clips stay short (up to 60 s), 720p and about 2 Mbit/s, so a minute is ~15 MB: fast on phones,
  // kind to free storage, and the same shape a full-screen swipeable reels feed will use later.
  const VMAX = 60, VBYTES = 25 * 1048576;
  const fmtDur = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  let actx = null;
  function primeAudio() { // a tap is needed before the phone lets us keep the sound while shrinking
    try { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; actx = actx || new A(); if (actx.resume) actx.resume(); } catch (e) { /* no sound track then */ }
  }
  const once = (el, ev) => new Promise((res, rej) => {
    const ok = () => { off(); res(); }, bad = () => { off(); rej(new Error('That video could not be opened here. Try one recorded with your phone camera.')); };
    const off = () => { el.removeEventListener(ev, ok); el.removeEventListener('error', bad); };
    el.addEventListener(ev, ok); el.addEventListener('error', bad);
  });
  async function prepVideo(file, prog, ctl) {
    const url = URL.createObjectURL(file), v = document.createElement('video');
    v.playsInline = true; v.setAttribute('playsinline', ''); v.muted = true; v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';
    document.body.appendChild(v);
    try {
      v.src = url; await once(v, 'loadedmetadata');
      if (!v.videoWidth) await once(v, 'loadeddata');
      if (!v.videoWidth) throw new Error('That video could not be opened here. Try one recorded with your phone camera.');
      const dur = isFinite(v.duration) ? v.duration : VMAX, until = Math.min(dur, VMAX);
      const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)), w = Math.round(v.videoWidth * k / 2) * 2, h = Math.round(v.videoHeight * k / 2) * 2;
      // a cover frame: shown before the video loads, in the profile grid and on the map pin
      v.currentTime = Math.min(0.4, dur / 3); await once(v, 'seeked');
      const pk = Math.min(1, 1080 / Math.max(v.videoWidth, v.videoHeight)), pc = document.createElement('canvas');
      pc.width = Math.round(v.videoWidth * pk); pc.height = Math.round(v.videoHeight * pk); pc.getContext('2d').drawImage(v, 0, 0, pc.width, pc.height);
      const poster = pc.toDataURL('image/jpeg', 0.8);
      const fits = file.size <= VBYTES && dur <= VMAX + 0.5;
      const canShrink = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
      let blob = null;
      if (fits && file.size < 12 * 1048576 && (/mp4|webm/.test(file.type) || !canShrink)) blob = file; // already light
      else if (canShrink) { try { blob = await reencode(v, w, h, until, prog, ctl); } catch (e) { if (ctl.stop) throw e; blob = null; } }
      if (!blob && fits) blob = file;
      if (!blob) throw new Error('That video is too big to share. Try one under a minute long.');
      if (blob.size > VBYTES) throw new Error('That video is still too big after shrinking. Try a shorter one.');
      prog(1);
      return { blob, url: URL.createObjectURL(blob), poster, dur: blob === file ? dur : until, trimmed: blob !== file && dur > VMAX + 0.5, w: blob === file ? v.videoWidth : w, h: blob === file ? v.videoHeight : h };
    } finally { v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url); }
  }
  function reencode(v, w, h, until, prog, ctl) { // play it once into a small canvas and record that
    return new Promise(async (res, rej) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
      const stream = c.captureStream(30); let audio = false;
      try { if (actx) { await actx.resume(); const src = actx.createMediaElementSource(v), dst = actx.createMediaStreamDestination(); src.connect(dst); dst.stream.getAudioTracks().forEach(t => stream.addTrack(t)); audio = true; } } catch (e) { /* silent copy */ }
      const mime = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
      if (!mime) return rej(new Error('no recorder'));
      let rec; try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1800000, audioBitsPerSecond: 96000 }); } catch (e) { return rej(e); }
      const parts = []; rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
      let done = false;
      const vis = () => { if (!document.hidden && !done && v.paused) v.play().catch(() => {}); };
      const finish = () => { if (done) return; done = true; v.pause(); document.removeEventListener('visibilitychange', vis); try { rec.stop(); } catch (e) { rej(e); } };
      rec.onstop = () => ctl.stop ? rej(new Error('cancelled')) : res(new Blob(parts, { type: mime.split(';')[0] }));
      document.addEventListener('visibilitychange', vis);
      const tick = () => { if (done) return; if (ctl.stop || v.ended || v.currentTime >= until) return finish(); g.drawImage(v, 0, 0, w, h); prog(Math.min(0.99, v.currentTime / until)); v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick); };
      v.onended = finish;
      v.muted = !audio; v.currentTime = 0; await once(v, 'seeked').catch(() => {});
      g.drawImage(v, 0, 0, w, h); rec.start(1000);
      const fail = e => { done = true; document.removeEventListener('visibilitychange', vis); try { rec.stop(); } catch (_) { /* never started */ } rej(e); };
      try { await v.play(); } catch (e) { if (v.muted) return fail(e); v.muted = true; try { await v.play(); } catch (e2) { return fail(e2); } }
      tick();
    });
  }
  const Vid = { // feed videos load near the screen, only the one you're looking at plays, muted until you ask for sound
    sound: false, cur: null, lite: !!(navigator.connection && navigator.connection.saveData),
    init() {
      if (!('IntersectionObserver' in window) || !('MutationObserver' in window)) return;
      const near = new IntersectionObserver(es => es.forEach(e => { const v = e.target; if (e.isIntersecting && !v.getAttribute('src') && v.dataset.src) { v.preload = 'metadata'; v.src = v.dataset.src; } }), { rootMargin: '700px 0px' });
      const seen = new IntersectionObserver(es => es.forEach(e => { const v = e.target; if (e.intersectionRatio >= 0.6 && !document.hidden) { if (!this.lite || v.dataset.go) this.play(v); } else if (!v.paused) v.pause(); }), { threshold: [0, 0.6] });
      const add = v => { if (v.dataset.w) return; v.dataset.w = 1; near.observe(v); seen.observe(v); const m = v.parentNode; v.onplaying = () => m.classList.add('playing'); v.onpause = () => m.classList.remove('playing'); v.onerror = () => m.classList.add('broken'); };
      const drop = v => { near.unobserve(v); seen.unobserve(v); if (this.cur === v) this.cur = null; v.pause(); v.removeAttribute('src'); v.load(); }; // free the phone's video decoder
      const each = (n, f) => { if (n.nodeType !== 1) return; if (n.matches('video.fv')) f(n); else n.querySelectorAll('video.fv').forEach(f); };
      new MutationObserver(ms => ms.forEach(m => { m.addedNodes.forEach(n => each(n, add)); m.removedNodes.forEach(n => each(n, drop)); })).observe(document.body, { childList: true, subtree: true });
      document.querySelectorAll('video.fv').forEach(add);
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); });
    },
    play(v) {
      if (this.cur && this.cur !== v) this.cur.pause();
      this.cur = v; if (!v.getAttribute('src')) v.src = v.dataset.src; v.muted = !this.sound;
      const p = v.play(); if (p) p.catch(() => { if (!v.muted) { v.muted = true; this.sound = false; this.icons(); v.play().catch(() => {}); } });
    },
    toggle() { this.sound = !this.sound; if (this.cur) { this.cur.muted = !this.sound; if (this.sound && this.cur.paused) this.play(this.cur); } this.icons(); },
    icons() { document.querySelectorAll('.snd').forEach(b => { b.innerHTML = svg(this.sound ? 'sound' : 'mute', 'sm'); }); },
    stop() { if (this.cur) this.cur.pause(); },
  };
  // 4 posts an hour (stories don't count; the database has the final say, this just saves uploading for nothing)
  async function hourCheck() {
    if (window.Safety && Safety.status) { const st = await Safety.status().catch(() => null); if (st && st.mod) return; }
    const since = new Date(Date.now() - 36e5).toISOString();
    const { data, error } = await Cloud.sb.from('posts').select('created_at').eq('user_id', Cloud.user.id).gte('created_at', since).or('tag.is.null,tag.not.like.story*').order('created_at').limit(10);
    if (error || !data || data.length < 4) return;
    const mins = Math.max(1, Math.ceil((new Date(data[0].created_at).getTime() + 36e5 - Date.now()) / 6e4));
    throw new Error(`You've shared 4 posts in the last hour. You can post again in ${mins} min. Tip: put up to 10 photos in one post.`);
  }
  const postTag = () => draft.mode === 'report' ? 'R:' + draft.cat : draft.tag;
  async function publish() {
    if (Cloud.on) {
      if (!signedIn()) return needSignIn('Sign in to share your post with everyone.');
      const b = $('#createView [data-share]'); b.disabled = true; b.textContent = 'Sharing…'; const b2 = $('#createView [data-share2]'); if (b2) { b2.disabled = true; b2.textContent = 'Sharing…'; }
      try {
        const id = (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString(36);
        const gid = draft.group || null, fo = !gid && !!draft.friends && draft.mode !== 'report';
        const pgid = gid && !isPub(groupOf(gid)) ? gid : null; // family groups keep private photos; public groups use your public folder
        await hourCheck();
        const image_url = draft.img ? (pgid ? await Cloud.uploadGroup(draft.img, pgid, id) : await Cloud.upload(draft.img, id)) : null;
        const more = draft.img && !draft.video && draft.mode !== 'report' ? draft.more.slice(0, MAXPH - 1) : [];
        if (more.length) b.textContent = `Uploading ${more.length + 1} photos…`;
        const more_images = more.length ? await Promise.all(more.map((m, k) => pgid ? Cloud.uploadGroup(m, pgid, id + '-' + (k + 2)) : Cloud.upload(m, id + '-' + (k + 2)))).catch(e => { Cloud.dropFiles([image_url]); throw e; }) : null;
        if (draft.video) b.textContent = 'Uploading video…';
        const video_url = draft.video ? await Cloud.uploadVideo(draft.video.blob, pgid, id).catch(e => { Cloud.dropFiles([image_url]); throw e; }) : null;
        const row = { caption: draft.caption.trim().slice(0, 800), tag: postTag(), image_url, place_name: draft.place.name.slice(0, 120), lng: draft.place.lng, lat: draft.place.lat };
        if (gid) row.group_id = gid;
        if (fo) row.friends_only = true;
        if (gid && draft.tagged.length && !Cloud.tagsOff) row.tagged = draft.tagged.slice(0, 20);
        if (more_images) row.more_images = more_images;
        if (video_url) { row.video_url = video_url; row.video_meta = { dur: Math.round(draft.video.dur * 10) / 10, w: draft.video.w, h: draft.video.h }; }
        let { error } = await Cloud.sb.from('posts').insert(row);
        if (error && row.tagged && /tagged/.test(error.message || '')) { Cloud.tagsOff = true; delete row.tagged; ({ error } = await Cloud.sb.from('posts').insert(row)); if (!error) setTimeout(() => showToast('Posted. Tags turn on after the latest database update.'), 2600); }
        if (error && more_images && /more_images/.test(error.message || '')) { Cloud.dropFiles([image_url, ...more_images]); throw new Error('Posts with several photos switch on with the next update'); }
        if (error && fo && /friends_only/.test(error.message || '')) { Cloud.dropFiles([image_url, video_url]); throw new Error('Friends-only posts switch on with the next update'); }
        if (error) { Cloud.dropFiles([image_url, video_url, ...(more_images || [])]); throw error; }
        await Cloud.loadFeed(); closeCreate(); S.filter = 'all'; setView('feed'); drawUserPins(); showToast(draft.mode === 'report' ? 'Report sent. Thanks for looking out.' : gid ? 'Shared with ' + groupOf(gid).name : fo ? 'Shared with your friends' : 'Posted');
        requestAnimationFrame(() => { const el = document.querySelector('#feed .wall .pol, #feed .post'); if (el) el.classList.add('fresh'); });
      } catch (e) { b.disabled = false; ready(); const m = String(e.message || e); showToast(/You've shared 4 posts|lot for one day|photos for today/i.test(m) ? m : /video_url|mime|not supported|exceeded|too large/i.test(m) && draft.video ? 'Video posts are not switched on yet. Try again soon.' : 'Could not post: ' + m.slice(0, 60)); }
      return;
    }
    if (draft.video) return showToast('Videos are shared online. Connect to the internet and sign in to post one.');
    const p = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: new Date().toISOString(), img: draft.img, caption: draft.caption.trim().slice(0, 800), tag: postTag(), place: draft.place };
    S.posts.unshift(p); await persist('posts');
    closeCreate(); drawUserPins(); S.filter = 'all'; setView('feed'); showToast(draft.mode === 'report' ? 'Report sent' : 'Posted');
    requestAnimationFrame(() => { const el = document.querySelector('.post[data-id="u' + p.id + '"]'); if (el) el.classList.add('fresh'); });
  }

  /* ---------- your posts as round photo pins on the map ---------- */
  function drawUserPins() {
    if (typeof map === 'undefined' || !map) return; // the map starts after the feed is up; it draws these once it loads
    S.pins.forEach(m => m.remove()); S.pins = [];
    const mine = r => !!(Cloud.user && r.user_id === Cloud.user.id);
    [...S.remote.map(r => ({ id: 's' + r.id, img: imgOf(r.image_url), grp: !!(r.group_id || r.friends_only), caption: r.caption, tag: r.tag, t: r.created_at, mine: mine(r), place: r.lng != null ? { lng: r.lng, lat: r.lat } : null, fid: 's' + r.id })), ...S.posts.map(p => ({ ...p, mine: true, fid: 'u' + p.id }))].forEach(p => {
      if (!p.place) return;
      const box = document.createElement('div'); box.dataset.id = p.id;
      if (isReport(p.tag)) {
        const R = rstate({ ...p, id: p.fid }); if (R.gone) return;
        if (!S.showPins && !/^R:(closed|flood|smoke)$/.test(p.tag)) return; // urgent reports always show
        box.className = 'rpin' + (R.fresh ? ' hot' : ''); box.style.setProperty('--c', R.col); box.title = R.label; box.innerHTML = `<b>${R.emo}</b>`;
      } else { if (!S.showPins) return; box.className = 'ppin' + (p.grp ? ' grp' : ''); box.innerHTML = p.img ? `<img src="${esc(p.img)}" alt="">` : `<b>${esc((p.caption || '•').slice(0, 1))}</b>`; }
      box.onclick = e => { e.stopPropagation(); openPost(p.fid); };
      const wrap = document.createElement('div'); wrap.className = 'mkbox'; wrap.appendChild(box); // MapLibre owns the wrapper's transform; the pin animates inside it
      S.pins.push(new maplibregl.Marker({ element: wrap, anchor: 'bottom' }).setLngLat([p.place.lng, p.place.lat]).addTo(map));
    });
  }
  function openPost(fid) {
    const r = S.remote.find(x => 's' + x.id === fid), g = r && r.group_id && S.groups.find(x => x.id === r.group_id);
    if (g) { // a group post (a tag or a new photo): open its wall and lift that Polaroid
      S.scope = g.id; S.filter = 'all'; if (S.view !== 'feed') setView('feed'); else renderFeed();
      return requestAnimationFrame(() => { const el = document.querySelector(`.pol[data-id="${CSS.escape(fid)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); setTimeout(() => Wall.open(fid, el), 350); } else { const c = document.querySelector(`.post[data-id="${CSS.escape(fid)}"]`); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); } });
    }
    if (r && !r.group_id) S.scope = 'public';
    S.filter = 'all'; setView('feed'); requestAnimationFrame(() => { const el = document.querySelector(`.post[data-id="${CSS.escape(fid)}"]`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('fresh'); void el.offsetWidth; el.classList.add('fresh'); } }); }
  function focusPin(id) { const el = document.querySelector(`.ppin[data-id="${id}"]`); if (el) { el.classList.remove('focus'); void el.offsetWidth; el.classList.add('focus'); } }

  /* ---------- messages and notifications ---------- */
  // Private one-to-one messages, group chats (every private group has one) and a list of what
  // people did with your posts. Photos and videos can go in any chat, Snapchat style: they
  // disappear once opened unless someone taps "Save in chat". The database decides who can read
  // what (see supabase/05_videos_messages.sql and 17_chat_snaps.sql); this is just the screens.
  const Inbox = {
    notes: [], threads: [], gchats: [], open: null, msgs: [], off: false, gOff: false, ch: null,
    async load() {
      Friends.load();
      if (!signedIn()) { this.notes = []; this.threads = []; this.gchats = []; return this.badge(); }
      const me = Cloud.user.id;
      const [n, t, g] = await Promise.all([
        Cloud.sb.from('notifications').select('*,who:profiles!notifications_actor_fkey(handle,name,avatar_url)').order('created_at', { ascending: false }).limit(60),
        Cloud.sb.from('dm_threads').select('*,pa:profiles!dm_threads_a_fkey(id,handle,name,avatar_url),pb:profiles!dm_threads_b_fkey(id,handle,name,avatar_url)').order('last_at', { ascending: false }).limit(80),
        Cloud.groupsOff ? { error: 1 } : Cloud.sb.from('group_members').select('chat_read,groups(id,name,emoji,color,created_at,last_at,last_text,last_from)').eq('user_id', me),
      ]);
      if (n.error || t.error) { this.off = true; return this.badge(); }
      this.off = false; this.notes = n.data || [];
      this.threads = (t.data || []).map(x => { const mine = x.a === me; return { ...x, kind: 'dm', other: (mine ? x.pb : x.pa) || {}, unread: !!x.last_from && x.last_from !== me && new Date(x.last_at) > new Date(mine ? x.a_read : x.b_read) }; });
      this.gOff = !!g.error; // group chats wait for update 17
      this.gchats = (g.data || []).filter(r => r.groups && !isPub(S.groups.find(x => x.id === r.groups.id))).map(r => ({ ...r.groups, kind: 'g', g: r.groups, last_at: r.groups.last_at || r.groups.created_at, unread: !!r.groups.last_from && r.groups.last_from !== me && new Date(r.groups.last_at) > new Date(r.chat_read) }));
      this.badge();
    },
    chats() { return [...this.threads, ...this.gchats].sort((a, b) => new Date(b.last_at || 0) - new Date(a.last_at || 0)); },
    listen() {
      if (this.ch || !signedIn() || this.off) return;
      const me = Cloud.user.id;
      this.ch = Cloud.sb.channel('inbox-' + me)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + me }, ({ new: n }) => this.load().then(() => { if (n.kind !== 'dm' && n.kind !== 'group_msg') { const full = this.notes.find(x => x.id === n.id) || n; showToast(noteLine(full, true)); } if (/^friend_/.test(n.kind)) Friends.load().then(() => { if (People.uid === n.actor) drawUser(); if (n.kind === 'friend_accept') Cloud.loadFeed().then(refresh); }); if (S.view === 'activity') renderActivity(); }))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dm_messages' }, ({ new: m }) => this.incoming(m, 'dm'))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dm_messages' }, ({ new: m }) => this.changed(m, 'dm'))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, ({ new: m }) => this.incoming(m, 'g'))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_messages' }, ({ new: m }) => this.changed(m, 'g'))
        .subscribe();
    },
    isOpen(m, kind) { const o = this.open; return !!o && o.kind === kind && o.id === (kind === 'g' ? m.group_id : m.thread_id); },
    async incoming(m, kind) {
      const here = this.isOpen(m, kind), me = Cloud.user.id;
      if (here) {
        if (!this.msgs.some(x => x.id === m.id) && !this.msgs.some(x => x.pending && x.media_path && x.media_path === m.media_path)) { await signChat([m]); this.msgs.push(m); drawChat(true); }
        if (m.sender !== me) markRead(this.open);
      }
      this.load().then(() => {
        if ($('#dmView') && !$('#dmView').hidden && !this.open) drawInbox();
        if (m.sender !== me && !here) {
          const line = m.media_kind ? (m.once ? '👻 sent a snap' : m.media_kind === 'video' ? '🎥 Video' : '📷 Photo') : (m.body || '').slice(0, 70);
          if (kind === 'g') { const g = this.gchats.find(x => x.id === m.group_id); showToast(`${nameIn(m.group_id, m.sender)} in ${g ? g.name : 'your group'}: ${line}`); }
          else { const t = this.threads.find(x => x.id === m.thread_id); showToast(`${t ? t.other.name || t.other.handle : 'New message'}: ${line}`); }
        }
      });
    },
    changed(m, kind) { // a snap was opened or saved
      if (!this.isOpen(m, kind)) return;
      const i = this.msgs.findIndex(x => x.id === m.id); if (i < 0) return;
      this.msgs[i] = { ...this.msgs[i], ...m }; signChat([this.msgs[i]]).then(() => drawChat(true));
    },
    unread() { return this.notes.filter(n => !n.read_at && n.kind !== 'dm' && n.kind !== 'group_msg').length; },
    badge() {
      const d = this.threads.filter(t => t.unread).length + this.gchats.filter(t => t.unread).length;
      document.querySelectorAll('[data-dm] .cnt').forEach(b => { b.textContent = d > 9 ? '9+' : d; b.hidden = !d; });
      const dot = $('#tabbar .dot'); if (dot && this.unread() && S.view !== 'activity') dot.hidden = false;
    },
  };
  function noteLine(n, plain) {
    const e = plain ? (x => String(x || '')) : esc, B = x => plain ? x : `<b>${x}</b>`;
    const w = B(e((n.who && (n.who.name || n.who.handle)) || 'Someone')), g = n.group_id ? groupOf(n.group_id) : null, gn = B(e(g ? `${g.emoji} ${g.name}` : 'your group'));
    if (n.kind === 'like') return `${w}${n.n > 1 ? ` and ${n.n - 1} other${n.n > 2 ? 's' : ''}` : ''} liked your post`;
    if (n.kind === 'comment') return `${w} commented: ${e(n.text)}`;
    if (n.kind === 'dm') return `${w} sent you ${n.n > 1 ? n.n + ' messages' : 'a message'}: ${e(n.text)}`;
    if (n.kind === 'group_msg') return `${w} in ${gn}${n.n > 1 ? ` (${n.n} new)` : ''}: ${e(n.text)}`;
    if (n.kind === 'tag') return `${w} tagged you in ${gn}${n.text ? ': ' + e(n.text) : ''}`;
    if (n.kind === 'friend_request') return `${w} wants to be friends`;
    if (n.kind === 'friend_accept') return n.text === 'invite' ? `${w} joined Smokies Live from your invite. You're friends now` : `${w} said yes. You're friends now`;
    if (n.kind === 'friend_post') return `${w}${n.n > 1 ? ` and ${n.n - 1} other friend${n.n > 2 ? 's' : ''} posted` : ' shared a new post'}${n.text ? ': ' + e(n.text) : ''}`;
    if (n.kind === 'event_friends') return `${w}${n.n > 1 ? ` and ${n.n - 1} other friend${n.n > 2 ? 's are' : ' are'}` : ' is'} going to ${B(e(n.text || 'an event'))}`;
    if (n.kind === 'event_soon') return `Tomorrow: ${B(e(n.text || 'an event'))}. You said you're going`;
    if (n.kind === 'repost') return `${w}${n.n > 1 ? ` and ${n.n - 1} other${n.n > 2 ? 's' : ''}` : ''} reposted your post${n.text ? ': ' + e(n.text) : ''}`;
    if (n.kind === 'mention') return `${w} mentioned you: ${e(n.text)}`;
    if (n.kind === 'reply') return `${w} replied to your comment: ${e(n.text)}`;
    if (n.kind === 'group_post') return `${w} posted in ${gn}${n.text ? ': ' + e(n.text) : ''}`;
    return `${w} joined ${gn}`;
  }
  const nameIn = (gid, uid) => { const m = (S.members[gid] || []).find(x => x.id === uid); return m ? m.name || m.h : 'Someone'; };
  const chatName = t => t.kind === 'g' ? t.name : t.other.name || t.other.handle || 'someone';
  const chatAvatar = (t, size) => t.kind === 'g' ? `<span class="av gav" style="width:${size}px;height:${size}px;--c:${esc(t.color || '#3f8f4f')}"><b style="font-size:${Math.round(size * 0.48)}px">${esc(t.emoji || '🏕️')}</b></span>` : avatar(authorOf(t.other), size);
  function markRead(t) { if (!t) return; (t.kind === 'g' ? Cloud.sb.rpc('read_group_chat', { gid: t.id }) : Cloud.sb.rpc('read_dm', { tid: t.id })).then(() => Inbox.load()); }
  function openMessages(tid) {
    if (!Cloud.on) return showToast('Messages need an internet connection');
    if (!signedIn()) return needSignIn('Sign in to send and get private messages.');
    let v = $('#dmView'); if (!v) { v = document.createElement('div'); v.id = 'dmView'; document.body.appendChild(v); }
    v.hidden = false; v.classList.remove('out'); Vid.stop();
    if (tid) return openThread(tid);
    Inbox.open = null; drawInbox(); Inbox.load().then(() => { if (!Inbox.open && !v.hidden) drawInbox(); });
  }
  function closeMessages() { const v = $('#dmView'); if (!v) return; Inbox.open = null; v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 260); }
  function drawInbox() {
    const v = $('#dmView'); if (!v) return; const me = Cloud.user && Cloud.user.id, all = Inbox.chats();
    const last = t => t.kind === 'g' ? (t.last_text ? `${t.last_from === me ? 'You' : esc(nameIn(t.id, t.last_from))}: ${esc(t.last_text)}` : 'Group chat · say hi 👋') : `${t.last_from === me ? 'You: ' : ''}${esc(t.last_text || 'Say hi 👋')}`;
    v.innerHTML = `<header class="dmtop"><button class="ib" data-x aria-label="Back">${svg('back')}</button><b>Messages</b><button class="ib" data-new aria-label="New message">${svg('plus')}</button></header>
      <div class="dmlist">${Inbox.off ? '<p class="fine">Messages are not switched on yet. They will be soon.</p>' : all.length ? all.map((t, i) => `<button class="dmrow${t.unread ? ' unread' : ''}" data-t="${t.kind === 'g' ? 'g:' : ''}${t.id}" style="animation-delay:${Math.min(i, 8) * 40}ms">${chatAvatar(t, 52)}<div><b>${esc(chatName(t))}${t.kind === 'g' ? ` <i class="gtag">${svg('users', 'xs')}</i>` : ''}</b><span>${last(t)}</span></div><small>${ago(t.last_at)}</small>${t.unread ? '<i class="udot"></i>' : ''}</button>`).join('')
        : `<div class="dmempty">${svg('send', 'big')}<b>Your messages</b><p>Send a private message, photo or video to a neighbor, a friend or family. Only the people in the chat can see it.</p><button class="btn primary" data-new>Start a conversation</button></div>`}</div>`;
    v.querySelector('[data-x]').onclick = closeMessages;
    v.querySelectorAll('[data-new]').forEach(b => b.onclick = newMessage);
    v.querySelectorAll('[data-t]').forEach(b => b.onclick = () => openThread(b.dataset.t));
  }
  async function findPeopleIn(q) { // name or handle, any word (same search as the Friends screen)
    if (q.trim().replace(/^@/, '').length < 2) return null;
    return (await findPeople(q.trim())) || [];
  }
  function newMessage() { // find someone by name or handle, or start a group chat
    sheet(`<h4>New message</h4>${Inbox.gOff ? '' : `<button class="gnew" data-group>${svg('users')}<div><b>New group chat</b><small>Family, friends or neighbors, all in one chat</small></div></button>`}<label class="pk-search dmfind">${svg('search', 'sm')}<input type="search" placeholder="Search people by name or @handle" autocomplete="off" aria-label="Search people"></label><div class="dmfound"></div>`, s => {
      const inp = s.querySelector('input'), out = s.querySelector('.dmfound'); let tm = 0;
      const gb = s.querySelector('[data-group]'); if (gb) gb.onclick = () => { closeSheet(); setTimeout(newGroupChat, 280); };
      setTimeout(() => inp.focus(), 250);
      inp.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => {
        const data = await findPeopleIn(inp.value); if (!data) { out.innerHTML = ''; return; }
        out.innerHTML = data.length ? data.map(p => `<button data-u="${p.id}">${avatar(authorOf(p), 40)}<div><b>${esc(p.name || p.handle)}</b><small>@${esc(p.handle)}</small></div></button>`).join('') : '<p class="fine">Nobody by that name yet.</p>';
        out.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { closeSheet(); messageUser(b.dataset.u); });
      }, 220); };
    });
  }
  function newGroupChat() { // a name, then tap the people to add
    const picked = new Map(); // id -> profile
    sheet(`<h4>New group chat</h4><input class="gname" maxlength="40" placeholder="Name it, like Harker Family" autocapitalize="words" aria-label="Group name"><div class="gpicked"></div><label class="pk-search dmfind">${svg('search', 'sm')}<input type="search" class="gq" placeholder="Add people by name or @handle" autocomplete="off" aria-label="Add people"></label><div class="dmfound"></div><button class="btn primary xl" data-go disabled>Start group chat</button><p class="fine">Only the people you add can read this chat. They can leave any time.</p>`, s => {
      const nm = s.querySelector('.gname'), inp = s.querySelector('.gq'), out = s.querySelector('.dmfound'), chips = s.querySelector('.gpicked'), go = s.querySelector('[data-go]'); let tm = 0;
      const sync = () => { go.disabled = !nm.value.trim() || !picked.size; chips.innerHTML = [...picked.values()].map(p => `<button data-rm="${p.id}">${avatar(authorOf(p), 26)}${esc((p.name || p.handle).split(' ')[0])} ${svg('close', 'xs')}</button>`).join(''); chips.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { picked.delete(b.dataset.rm); sync(); }); };
      nm.oninput = sync; setTimeout(() => nm.focus(), 250);
      inp.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => {
        const data = await findPeopleIn(inp.value); if (!data) { out.innerHTML = ''; return; }
        out.innerHTML = data.length ? data.map(p => `<button data-u="${p.id}">${avatar(authorOf(p), 40)}<div><b>${esc(p.name || p.handle)}</b><small>@${esc(p.handle)}</small></div>${picked.has(p.id) ? svg('check', 'sm') : ''}</button>`).join('') : '<p class="fine">Nobody by that name yet.</p>';
        out.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { const p = data.find(x => x.id === b.dataset.u); if (picked.has(p.id)) picked.delete(p.id); else picked.set(p.id, p); inp.value = ''; out.innerHTML = ''; sync(); inp.focus(); });
      }, 220); };
      go.onclick = async () => {
        go.disabled = true; go.textContent = 'Starting…';
        const { data: g, error } = await Cloud.sb.rpc('create_group', { gname: nm.value.trim(), gemoji: '💬', gcolor: '#2f7a8f' });
        if (error || !g) { go.disabled = false; go.textContent = 'Start group chat'; return showToast('Could not start it: ' + String(error && error.message || '').slice(0, 60)); }
        const { error: e2 } = await Cloud.sb.rpc('add_group_people', { gid: g.id, people: [...picked.keys()] });
        if (e2) showToast('Started, but some people could not be added');
        closeSheet(); await Cloud.loadGroups(); await Inbox.load(); openThread('g:' + g.id);
      };
    });
  }
  async function messageUser(uid) {
    if (!signedIn()) return needSignIn('Sign in to send private messages.');
    const { data, error } = await Cloud.sb.rpc('start_dm', { other: uid });
    if (error) return showToast(/function|schema|exist/i.test(error.message) ? 'Messages are not switched on yet' : error.message);
    await Inbox.load(); openMessages(data);
  }
  const chatTable = t => t.kind === 'g' ? 'group_messages' : 'dm_messages';
  async function openThread(tid) {
    const isG = String(tid).startsWith('g:'), id = isG ? tid.slice(2) : tid, list = () => isG ? Inbox.gchats : Inbox.threads;
    let t = list().find(x => x.id === id);
    if (!t) { await Inbox.load(); t = list().find(x => x.id === id); if (!t) { drawInbox(); return showToast(isG && Inbox.gOff ? 'Group chats turn on after the latest update' : 'That conversation is not available'); } }
    Inbox.open = t; Inbox.msgs = []; drawChat();
    const { data } = await Cloud.sb.from(chatTable(t)).select('*').eq(isG ? 'group_id' : 'thread_id', id).order('created_at', { ascending: false }).limit(200);
    if (Inbox.open !== t) return;
    Inbox.msgs = (data || []).reverse(); await signChat(Inbox.msgs); if (Inbox.open !== t) return; drawChat(true);
    markRead(t); sweepSnaps(t);
  }
  const emptyChat = t => t.kind === 'g' ? `<div class="dmempty">${chatAvatar(t, 72)}<b>${esc(t.name)}</b><p>Only the ${(S.members[t.id] || []).length || ''} people in this group can read this chat. Send a hello, a photo or a quick video.</p></div>` : `<div class="dmempty">${avatar(authorOf(t.other), 72)}<b>${esc(t.other.name || t.other.handle || 'someone')}</b><p>Only the two of you can read this conversation. Send a hello, a photo or a quick video.</p></div>`;

  /* chat photos and videos: private files in the chat-media bucket, links that last a few hours */
  async function signChat(msgs) {
    const need = [...new Set(msgs.filter(m => m.media_path && !m.pending && !m.once).flatMap(m => [m.media_path, m.media_meta && m.media_meta.poster]).filter(p => p && !S.signed['cm:' + p]))];
    if (!need.length) return;
    const { data } = await Cloud.sb.storage.from('chat-media').createSignedUrls(need, 6 * 3600);
    (data || []).forEach(d => { if (d.signedUrl) S.signed['cm:' + d.path] = d.signedUrl; });
  }
  const cm = p => p ? S.signed['cm:' + p] || '' : '';
  async function sweepSnaps(t) { // opened snaps whose file is still around: tidy them up
    const left = Inbox.msgs.filter(m => m.once && m.gone && m.media_path && !m.pending); if (!left.length) return;
    for (const m of left) {
      const files = [m.media_path, m.media_meta && m.media_meta.poster].filter(Boolean);
      const { error } = await Cloud.sb.storage.from('chat-media').remove(files);
      if (!error) { await Cloud.sb.rpc('snap_cleared', { chat: t.kind === 'g' ? 'group' : 'dm', mid: m.id }); m.media_path = null; }
    }
  }
  function bubble(m, i, t) {
    const me = Cloud.user.id, mine = m.sender === me, prev = Inbox.msgs[i - 1], next = Inbox.msgs[i + 1];
    const gap = !prev || new Date(m.created_at) - new Date(prev.created_at) > 30 * 60e3, tail = !next || next.sender !== m.sender;
    const who = t.kind === 'g' && !mine && (gap || !prev || prev.sender !== m.sender) ? `<div class="bwho">${esc(nameIn(t.id, m.sender))}</div>` : '';
    const time = gap ? `<div class="dmtime">${new Date(m.created_at).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' })}</div>` : '';
    const cls = `${mine ? ' me' : ''}${m.pending ? ' pending' : ''}${tail ? ' tail' : ''}`;
    let body = '';
    if (m.media_kind && m.once) { // 👻 a snap: shows what it is, never what's in it
      const vid = m.media_kind === 'video', seen = (m.seen_by || []).includes(me), others = (m.seen_by || []).length;
      let state, open = false;
      if (m.pending) state = `Sending… ${m.prog ? Math.round(m.prog * 100) + '%' : ''}`;
      else if (mine) state = m.gone ? 'Opened' : t.kind === 'g' ? (others ? `Opened by ${others}` : 'Delivered') : 'Delivered';
      else if (m.gone || seen || !m.media_path) state = 'Opened';
      else { state = 'Tap to view'; open = true; }
      body = `<button class="snapb${cls}${open ? ' new' : ''}${vid ? ' vid' : ''}" ${open ? `data-snap="${m.id}"` : 'disabled'}><i class="sq"></i><div><b>${vid ? 'Video' : 'Photo'}</b><small>${state}</small></div><span class="ghost">👻</span></button>`;
    } else if (m.media_kind) {
      const mm = m.media_meta || {}, vid = m.media_kind === 'video', pic = m.local || (vid ? cm(mm.poster) : cm(m.media_path)), clip = vid && !pic ? cm(m.media_path) : '';
      const ar = mm.w && mm.h ? `${mm.w}/${mm.h}` : '3/4';
      body = m.media_path || m.local ? `<button class="mbub${cls}" data-media="${m.id}" style="aspect-ratio:${ar}" aria-label="Open ${vid ? 'video' : 'photo'}">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : clip ? `<video src="${esc(clip)}#t=0.3" muted playsinline preload="metadata"></video>` : ''}${vid ? `<span class="mplay">${svg('play')}</span>${mm.dur ? `<small class="mdur">${fmtDur(mm.dur)}</small>` : ''}` : ''}${m.pending ? `<span class="mprog"><i style="width:${Math.round((m.prog || 0.05) * 100)}%"></i></span>` : ''}</button>${m.saved_by ? `<small class="msaved${mine ? ' me' : ''}">Saved by ${m.saved_by === me ? 'you' : esc(t.kind === 'g' ? nameIn(t.id, m.saved_by) : (t.other.name || t.other.handle || 'them').split(' ')[0])}</small>` : ''}`
        : `<div class="bub gone${cls}">${vid ? 'Video' : 'Photo'} removed</div>`;
      if (m.body) body += `<div class="bub${cls}">${esc(m.body).replace(/\n/g, '<br>')}</div>`;
    } else body = `<div class="bub${cls}">${esc(m.body).replace(/\n/g, '<br>')}</div>`;
    if (!mine && m.id && !m.pending && !String(m.id).startsWith('tmp')) body = body.replace(/<(div|button) class="(bub|mbub|snapb)/g, `<$1 data-mid="${m.id}" data-from="${m.sender}" class="$2`); // press and hold to report or block
    return time + who + body;
  }
  function drawChat(onlyList) {
    const v = $('#dmView'), t = Inbox.open; if (!v || !t) return;
    const list = Inbox.msgs.map((m, i) => bubble(m, i, t)).join('');
    const box0 = v.querySelector('.dmmsgs');
    const wire = box => {
      box.querySelectorAll('[data-snap]').forEach(b => b.onclick = () => viewMedia(Inbox.msgs.find(m => String(m.id) === b.dataset.snap), t));
      box.querySelectorAll('[data-media]').forEach(b => b.onclick = () => viewMedia(Inbox.msgs.find(m => String(m.id) === b.dataset.media), t));
      box.querySelectorAll('img').forEach(im => { if (!im.complete) im.onload = () => { if (box.scrollHeight - box.scrollTop - box.clientHeight < 400) box.scrollTop = box.scrollHeight; }; });
    };
    if (onlyList && box0) { box0.innerHTML = list || emptyChat(t); box0.scrollTop = box0.scrollHeight; wire(box0); return; }
    const head = t.kind === 'g' ? `${chatAvatar(t, 32)}<b class="dmwho">${esc(t.name)}<small>${(S.members[t.id] || []).length ? (S.members[t.id] || []).length + ' people · ' : ''}private group</small></b>` : `${avatar(authorOf(t.other), 32)}<b class="dmwho">${esc(t.other.name || t.other.handle || 'someone')}<small>@${esc(t.other.handle || '')}</small></b>`;
    v.innerHTML = `<header class="dmtop"><button class="ib" data-back aria-label="Back">${svg('back')}</button>${head}<button class="ib" data-more aria-label="More">${svg('more')}</button></header>
      <div class="dmmsgs">${list || emptyChat(t)}</div>
      <form class="dmsend"><button type="button" class="ib camb" data-cam aria-label="Send a photo or video">${svg('camera')}</button><textarea rows="1" maxlength="2000" placeholder="Message…" enterkeyhint="send" aria-label="Message"></textarea><button type="button" class="ib" data-pick aria-label="Pick from your photos">${svg('grid')}</button><button class="ib sendb" aria-label="Send">${svg('send')}</button><input type="file" accept="image/*,video/*" hidden></form>`;
    const box = v.querySelector('.dmmsgs'); box.scrollTop = box.scrollHeight; wire(box);
    v.querySelector('[data-back]').onclick = () => { Inbox.open = null; drawInbox(); };
    const who = t.kind === 'g' ? null : { id: t.other.id, handle: t.other.handle }, leaveChat = () => { Inbox.open = null; Inbox.load().then(drawInbox); };
    v.querySelector('[data-more]').onclick = () => t.kind === 'g'
      ? sheet(`<div class="menu"><button data-m="wall">See the photo wall</button><button data-m="members">Members</button><button data-m="invite">Invite people</button><button data-x>Cancel</button></div>`, s => s.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { closeSheet(); const g = groupOf(t.id), m = b.dataset.m; if (m === 'wall') { closeMessages(); setView('feed'); setScope(t.id); } if (m === 'members') openMembers(g); if (m === 'invite') showInvite(g); }))
      : window.Safety ? Safety.menu('user', t.other.id, who, leaveChat) : sheet(`<div class="menu"><button data-m="block" class="danger">Block @${esc(t.other.handle || 'this person')}</button><button data-x>Cancel</button></div>`, s => { s.querySelector('[data-m]').onclick = async () => { closeSheet(); const { error } = await Cloud.sb.from('blocks').insert({ blocked: t.other.id }); showToast(error && !/duplicate/i.test(error.message) ? 'Could not block' : 'Blocked. They can\'t message you now.'); }; });
    box.oncontextmenu = e => { const b = e.target.closest('[data-mid]'); if (!b || !window.Safety) return; e.preventDefault(); if (t.kind === 'g') Safety.menu('user', b.dataset.from, { id: b.dataset.from, handle: nameIn(t.id, b.dataset.from) }); else Safety.menu('message', b.dataset.mid, who, leaveChat); }; // press and hold a message
    const f = v.querySelector('form'), ta = f.querySelector('textarea'), fi = f.querySelector('input[type=file]');
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; f.classList.toggle('typing', !!ta.value.trim()); };
    ta.oninput = fit;
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); f.requestSubmit(); } };
    f.querySelector('[data-cam]').onclick = () => Snap.camera(t);
    f.querySelector('[data-pick]').onclick = () => { fi.value = ''; fi.click(); };
    fi.onchange = () => { const file = fi.files && fi.files[0]; if (file) Snap.fromFile(file, t); };
    f.onsubmit = async e => {
      e.preventDefault(); const body = ta.value.trim(); if (!body) return; ta.value = ''; fit(); ta.focus();
      const me = Cloud.user.id, tmp = { id: 'tmp' + Date.now(), sender: me, body, created_at: new Date().toISOString(), pending: true }; Inbox.msgs.push(tmp); drawChat(true);
      const row = t.kind === 'g' ? { group_id: t.id, body } : { thread_id: t.id, body };
      const { data, error } = await Cloud.sb.from(chatTable(t)).insert(row).select().single();
      Inbox.msgs = Inbox.msgs.filter(x => x !== tmp);
      if (error) { showToast(/row-level/.test(error.message) ? 'You can\'t message this person' : /slow down/i.test(error.message) ? 'Slow down a little' : 'Could not send'); ta.value = body; fit(); }
      else if (!Inbox.msgs.some(x => x.id === data.id)) Inbox.msgs.push(data);
      drawChat(true);
    };
  }
  async function sendMedia(t, snap) { // snap: { blob, kind, poster (blob), w, h, dur, caption, once, local }
    const me = Cloud.user.id, id = (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString(36) + Math.random().toString(36).slice(2);
    const base = `${t.kind === 'g' ? 'g' : 'dm'}/${t.id}/${id}`, vid = snap.kind === 'video';
    const ext = vid ? (/webm/.test(snap.blob.type) ? 'webm' : /quicktime/.test(snap.blob.type) ? 'mov' : 'mp4') : 'jpg';
    const path = `${base}.${ext}`, poster = vid && snap.poster ? `${base}.p.jpg` : null;
    const meta = { w: snap.w, h: snap.h }; if (vid) { meta.dur = Math.round((snap.dur || 0) * 10) / 10; if (poster) meta.poster = poster; }
    const tmp = { id: 'tmp' + id, sender: me, body: snap.caption || '', media_kind: snap.kind, media_meta: meta, media_path: path, once: snap.once, local: vid && snap.poster ? URL.createObjectURL(snap.poster) : snap.local, created_at: new Date().toISOString(), pending: true, prog: 0.05 };
    if (Inbox.open === t) { Inbox.msgs.push(tmp); drawChat(true); }
    const st = Cloud.sb.storage.from('chat-media');
    const tick = p => { tmp.prog = p; if (Inbox.open === t) { const el = $('#dmView .dmmsgs'); if (el) { const pb = [...el.querySelectorAll('.pending .mprog i, .snapb.pending small')].pop(); if (pb && pb.tagName === 'I') pb.style.width = Math.round(p * 100) + '%'; else if (pb) pb.textContent = `Sending… ${Math.round(p * 100)}%`; } } };
    try {
      if (poster) { const { error } = await st.upload(poster, snap.poster, { contentType: 'image/jpeg' }); if (error) throw error; }
      tick(0.3);
      const { error } = await st.upload(path, snap.blob, { contentType: snap.blob.type || (vid ? 'video/mp4' : 'image/jpeg') }); if (error) { if (poster) st.remove([poster]); throw error; }
      tick(0.9);
      const row = { body: (snap.caption || '').slice(0, 2000), media_path: path, media_kind: snap.kind, media_meta: meta, once: !!snap.once, ...(t.kind === 'g' ? { group_id: t.id } : { thread_id: t.id }) };
      const { data, error: e2 } = await Cloud.sb.from(chatTable(t)).insert(row).select().single();
      if (e2) { st.remove([path, poster].filter(Boolean)); throw e2; }
      if (!snap.once) { S.signed['cm:' + path] = snap.local; if (poster) S.signed['cm:' + poster] = tmp.local; }
      Inbox.msgs = Inbox.msgs.filter(x => x !== tmp && x.id !== data.id); if (Inbox.open === t) { Inbox.msgs.push(data); drawChat(true); }
      if (navigator.vibrate) navigator.vibrate(12);
    } catch (e) {
      Inbox.msgs = Inbox.msgs.filter(x => x !== tmp); if (Inbox.open === t) drawChat(true);
      const m = String(e && e.message || e);
      showToast(/bucket|not found|media_path|column|policy|row-level/i.test(m) ? 'Photos in messages turn on after the latest update' : /slow down/i.test(m) ? 'Slow down a little' : /exceeded|too large|size/i.test(m) ? 'That one is too big to send' : 'Could not send: ' + m.slice(0, 50));
    }
  }
  async function viewMedia(m, t) { // full screen; a snap is gone when you close it, unless you save it
    if (!m) return;
    const me = Cloud.user.id, vid = m.media_kind === 'video', snap = m.once && !m.pending && m.sender !== me, chat = t.kind === 'g' ? 'group' : 'dm';
    let src = m.local || cm(m.media_path), saved = false, files = [];
    if (!src && m.media_path) { const { data } = await Cloud.sb.storage.from('chat-media').createSignedUrl(m.media_path, 600); src = data && data.signedUrl; }
    if (!src) { m.gone = true; drawChat(true); return showToast('That one has already disappeared'); }
    let v = $('#snapView'); if (!v) { v = document.createElement('div'); v.id = 'snapView'; document.body.appendChild(v); }
    const from = m.sender === me ? 'You' : t.kind === 'g' ? nameIn(t.id, m.sender) : (t.other.name || t.other.handle || '');
    v.hidden = false; v.classList.remove('out');
    v.innerHTML = `<div class="sv-media">${vid ? `<video src="${esc(src)}" playsinline autoplay ${snap ? '' : 'controls'}></video>` : `<img src="${esc(src)}" alt="">`}</div>
      <header><b>${esc(from)}</b><small>${ago(m.created_at)}${snap ? ' · 👻 disappears when you close it' : ''}</small><button class="ib" data-x aria-label="Close">${svg('close')}</button></header>
      ${m.body ? `<p class="sv-cap">${esc(m.body)}</p>` : ''}
      ${snap ? `<button class="btn sv-save" data-save>💾 Save in chat</button>` : ''}`;
    if (snap) Cloud.sb.rpc('saw_snap', { chat, mid: m.id }).then(({ data, error }) => { if (!error) { files = data || []; m.seen_by = [...(m.seen_by || []), me]; } });
    const close = async () => {
      const vv = v.querySelector('video'); if (vv) vv.pause();
      v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 240);
      if (snap && !saved) {
        if (files.length) { const { error } = await Cloud.sb.storage.from('chat-media').remove(files); if (!error) { await Cloud.sb.rpc('snap_cleared', { chat, mid: m.id }); m.media_path = null; } m.gone = true; }
      }
      if (snap) drawChat(true);
    };
    v.querySelector('[data-x]').onclick = e => { e.stopPropagation(); close(); };
    v.querySelector('.sv-media').onclick = () => { if (!vid) close(); };
    const sb = v.querySelector('[data-save]');
    if (sb) sb.onclick = async e => {
      e.stopPropagation(); sb.disabled = true;
      const { data, error } = await Cloud.sb.rpc('save_snap', { chat, mid: m.id });
      if (error || !data) { sb.disabled = false; return showToast('Could not save it'); }
      saved = true; m.once = false; m.gone = false; m.saved_by = me; S.signed['cm:' + m.media_path] = src; signChat([m]);
      sb.textContent = '✓ Saved in chat'; sb.classList.add('done'); v.querySelector('header small').textContent = ago(m.created_at) + ' · saved in chat';
      if (navigator.vibrate) navigator.vibrate(12);
    };
    history.pushState({ snap: 1 }, ''); const pop = () => { window.removeEventListener('popstate', pop); if (!v.hidden) close(); }; window.addEventListener('popstate', pop);
  }

  /* the Snapchat-style camera: tap for a photo, hold for a video, then send */
  const SNAPMAX = 30; // seconds a held video can run
  const Snap = {
    stream: null, facing: 'environment', rec: null, t: null,
    async camera(t) {
      this.t = t; this.src = 'cam'; let v = $('#snapCam'); if (!v) { v = document.createElement('div'); v.id = 'snapCam'; document.body.appendChild(v); }
      v.hidden = false; v.classList.remove('out'); primeAudio();
      v.innerHTML = `<video class="sc-live" playsinline muted autoplay></video>
        <header><button class="ib" data-x aria-label="Close">${svg('close')}</button><b>${esc(chatName(t))}</b><button class="ib" data-flip aria-label="Flip camera"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><path d="M9 13a3 3 0 0 1 5.2-2M15 13a3 3 0 0 1-5.2 2M14.5 9.5v1.7h-1.7M9.5 16.5v-1.7h1.7"/></svg></button></header>
        <div class="sc-bar"><button class="ib sc-gal" data-gal aria-label="Pick from your photos">${svg('grid')}</button><button class="sc-shut" aria-label="Tap for a photo, hold for a video"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/></svg></button><span class="sc-sp"></span></div>
        <p class="sc-hint">Tap for a photo · hold for a video</p><input type="file" accept="image/*,video/*" capture="environment" hidden><input type="file" accept="image/*,video/*" data-nopick hidden>`;
      const [fCap, fGal] = v.querySelectorAll('input[type=file]');
      v.querySelector('[data-x]').onclick = () => this.close();
      v.querySelector('[data-gal]').onclick = () => { fGal.value = ''; fGal.click(); };
      fGal.onchange = fCap.onchange = e => { const file = e.target.files && e.target.files[0]; if (file) { this.stop(); this.fromFile(file, t, 'cam'); } };
      v.querySelector('[data-flip]').onclick = () => { this.facing = this.facing === 'user' ? 'environment' : 'user'; this.start(); };
      const ok = await this.start();
      if (!ok) { fCap.value = ''; fCap.click(); v.querySelector('.sc-hint').textContent = 'Camera not allowed here. Tap the round button to use your phone camera.'; v.querySelector('.sc-shut').onclick = () => { fCap.value = ''; fCap.click(); }; return; }
      this.wireShutter(v);
    },
    async start() {
      const v = $('#snapCam'); if (!v) return false; this.stop(true);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
      const want = { facingMode: this.facing, width: { ideal: 1280 }, height: { ideal: 720 } };
      try { this.stream = await navigator.mediaDevices.getUserMedia({ video: want, audio: true }); }
      catch (e) { try { this.stream = await navigator.mediaDevices.getUserMedia({ video: want }); } catch (e2) { return false; } }
      if (v.hidden) { this.stop(); return false; }
      const lv = v.querySelector('.sc-live'); lv.srcObject = this.stream; lv.classList.toggle('mirror', this.facing === 'user'); lv.play().catch(() => {});
      return true;
    },
    stop(keepView) { if (this.stream) this.stream.getTracks().forEach(tr => tr.stop()); this.stream = null; if (!keepView) { const lv = $('#snapCam .sc-live'); if (lv) lv.srcObject = null; } },
    close() { this.stop(); clearTimeout(this.holdT); if (this.rec && this.rec.state !== 'inactive') { this.cancelRec = true; this.rec.stop(); } const v = $('#snapCam'); if (!v) return; v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; }, 240); },
    wireShutter(v) {
      const b = v.querySelector('.sc-shut'); let held = false;
      b.onpointerdown = e => { e.preventDefault(); held = false; clearTimeout(this.holdT); this.holdT = setTimeout(() => { held = true; this.record(v); }, 260); };
      const up = e => { e.preventDefault(); clearTimeout(this.holdT); if (held) { if (this.rec && this.rec.state === 'recording') this.rec.stop(); } else if (this.stream) this.photo(v); held = false; };
      b.onpointerup = up; b.onpointercancel = () => { clearTimeout(this.holdT); if (held && this.rec && this.rec.state === 'recording') this.rec.stop(); };
      b.oncontextmenu = e => e.preventDefault();
    },
    frame(lv, max) { const k = Math.min(1, max / Math.max(lv.videoWidth, lv.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(lv.videoWidth * k); c.height = Math.round(lv.videoHeight * k); const g = c.getContext('2d'); if (this.facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); } g.drawImage(lv, 0, 0, c.width, c.height); return c; },
    async photo(v) {
      const lv = v.querySelector('.sc-live'); if (!lv.videoWidth) return;
      v.classList.add('flash'); setTimeout(() => v.classList.remove('flash'), 220); if (navigator.vibrate) navigator.vibrate(8);
      const c = this.frame(lv, 1080), blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.84));
      this.stop(); this.preview({ blob, kind: 'photo', w: c.width, h: c.height, local: URL.createObjectURL(blob) });
    },
    record(v) {
      if (!this.stream || !window.MediaRecorder) return this.photo(v);
      const mime = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
      let rec; try { rec = new MediaRecorder(this.stream, mime ? { mimeType: mime, videoBitsPerSecond: 1800000, audioBitsPerSecond: 96000 } : undefined); } catch (e) { return this.photo(v); }
      const lv = v.querySelector('.sc-live'), parts = [], t0 = Date.now(), poster = this.frame(lv, 720); this.rec = rec; this.cancelRec = false;
      v.classList.add('rec'); v.querySelector('.sc-hint').textContent = 'Recording… let go to stop';
      const ring = v.querySelector('.sc-shut circle'); ring.style.animationDuration = SNAPMAX + 's';
      const cap = setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, SNAPMAX * 1000);
      rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
      rec.onstop = async () => {
        clearTimeout(cap); v.classList.remove('rec'); this.rec = null; if (this.cancelRec) return;
        const dur = (Date.now() - t0) / 1000; if (dur < 0.6) return this.photo(v);
        const blob = new Blob(parts, { type: (rec.mimeType || mime || 'video/webm').split(';')[0] }), pb = await new Promise(r => poster.toBlob(r, 'image/jpeg', 0.8));
        const w = lv.videoWidth, h = lv.videoHeight; this.stop();
        this.preview({ blob, kind: 'video', poster: pb, w, h, dur: Math.min(dur, SNAPMAX), local: URL.createObjectURL(blob), mirror: this.facing === 'user' });
      };
      rec.start(1000); if (navigator.vibrate) navigator.vibrate(15);
    },
    async fromFile(file, t, src) { // from the phone's photos (or its own camera app)
      this.t = t; this.src = src || 'file'; let v = $('#snapCam'); if (!v) { v = document.createElement('div'); v.id = 'snapCam'; document.body.appendChild(v); }
      v.hidden = false; v.classList.remove('out', 'rec'); primeAudio();
      if (/^video\//.test(file.type) || /\.(mp4|mov|webm|m4v)$/i.test(file.name || '')) {
        v.innerHTML = `<div class="sc-prep"><b>Getting your video ready…</b><div class="sc-pbar"><i></i></div><button class="btn" data-x>Cancel</button></div>`;
        const ctl = { stop: false }; v.querySelector('[data-x]').onclick = () => { ctl.stop = true; this.close(); };
        try {
          const r = await prepVideo(file, p => { const i = v.querySelector('.sc-pbar i'); if (i) i.style.width = Math.round(p * 100) + '%'; }, ctl);
          const pb = await (await fetch(r.poster)).blob();
          if (r.trimmed) showToast('Only the first minute will be sent');
          this.preview({ blob: r.blob, kind: 'video', poster: pb, w: r.w, h: r.h, dur: r.dur, local: r.url });
        } catch (e) { if (!ctl.stop) { showToast(String(e.message || e).slice(0, 90)); this.close(); } }
        return;
      }
      try { const d = await shrink(file), blob = await (await fetch(d)).blob(), im = new Image(); im.src = d; await im.decode().catch(() => {}); this.preview({ blob, kind: 'photo', w: im.naturalWidth, h: im.naturalHeight, local: URL.createObjectURL(blob) }); }
      catch (e) { showToast('That photo could not be opened'); this.close(); }
    },
    preview(snap) { // look it over, add words, choose 👻 or keep, send
      const v = $('#snapCam'), t = this.t; if (!v || !t) return;
      snap.once = true; // Isaac's call: snaps disappear by default, with the option to keep
      v.classList.remove('rec');
      v.innerHTML = `<div class="sc-pv">${snap.kind === 'video' ? `<video src="${esc(snap.local)}" playsinline autoplay loop class="${snap.mirror ? 'mirror' : ''}"></video>` : `<img src="${esc(snap.local)}" alt="">`}</div>
        <header><button class="ib" data-x aria-label="Retake">${svg('close')}</button><b>${esc(chatName(t))}</b><span class="sc-sp"></span></header>
        <input class="sc-cap" maxlength="250" placeholder="Add a few words…" enterkeyhint="done" aria-label="Words to send with it">
        <div class="sc-send"><button class="sc-once on" data-once aria-pressed="true"><span>👻</span><div><b>Disappears</b><small>after it's opened</small></div></button><button class="btn primary sc-go" data-go>Send ${svg('send', 'sm')}</button></div>`;
      const ob = v.querySelector('[data-once]'), cap = v.querySelector('.sc-cap');
      ob.onclick = () => { snap.once = !snap.once; ob.classList.toggle('on', snap.once); ob.setAttribute('aria-pressed', snap.once); ob.querySelector('span').textContent = snap.once ? '👻' : '💾'; ob.querySelector('b').textContent = snap.once ? 'Disappears' : 'Stays in chat'; ob.querySelector('small').textContent = snap.once ? 'after it\'s opened' : 'like a normal photo'; if (navigator.vibrate) navigator.vibrate(8); };
      cap.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); cap.blur(); } };
      v.querySelector('[data-x]').onclick = () => { URL.revokeObjectURL(snap.local); if (this.src === 'file') return this.close(); this.camera(t); };
      v.querySelector('[data-go]').onclick = () => { snap.caption = cap.value.trim(); this.close(); sendMedia(t, snap); };
    },
  };

  /* ---------- activity and profile ---------- */
  /* ---------- friends: find people, ask, say yes, see each other's profiles and posts ---------- */
  // The database decides who sees what (supabase/10_friends.sql): profiles and "Everyone" posts are
  // public, "Friends only" posts reach friends, group posts stay in the group, friend lists stay private.
  const Friends = {
    off: false, rows: [],
    async load() {
      if (!signedIn()) { this.rows = []; return this.badge(); }
      const me = Cloud.user.id, P = 'id,handle,name,avatar_url';
      const { data, error } = await Cloud.sb.from('friendships').select(`*,pa:profiles!friendships_a_fkey(${P}),pb:profiles!friendships_b_fkey(${P})`);
      if (error) { this.off = true; this.rows = []; return this.badge(); }
      this.off = false;
      const was = this.sig();
      this.rows = (data || []).map(f => { const mine = f.a === me, p = (mine ? f.pb : f.pa) || {}; return { id: mine ? f.b : f.a, p, st: f.status === 'friends' ? 'friends' : f.asked_by === me ? 'asked' : 'incoming', at: f.since || f.created_at }; });
      this.badge(); if (this.sig() !== was && S.view === 'profile') renderProfile();
    },
    sig() { return this.rows.map(r => r.id + r.st).join(); },
    state(uid) { if (Cloud.user && uid === Cloud.user.id) return 'me'; const r = this.rows.find(x => x.id === uid); return r ? r.st : 'none'; },
    list(st) { return this.rows.filter(r => r.st === st).sort((x, y) => new Date(y.at) - new Date(x.at)); },
    ids() { return new Set(this.list('friends').map(r => r.id)); },
    badge() { const n = this.list('incoming').length; document.querySelectorAll('[data-friends] .cnt').forEach(b => { b.textContent = n > 9 ? '9+' : n; b.hidden = !n; }); },
    async add(uid, name) {
      if (!signedIn()) return needSignIn('Sign in to add friends.');
      const { data, error } = await Cloud.sb.rpc('add_friend', { other: uid });
      if (error) { showToast(/function|schema|exist/i.test(error.message) ? 'Friends are not switched on yet. They will be soon.' : error.message); return null; }
      await this.load(); showToast(data === 'friends' ? `You and ${name || 'them'} are friends now` : `Friend request sent${name ? ' to ' + name : ''}`);
      if (data === 'friends') Cloud.loadFeed().then(refresh); // their friends-only posts show up
      return data;
    },
    async remove(uid, msg) {
      const { error } = await Cloud.sb.rpc('remove_friend', { other: uid });
      if (error) return showToast('Could not do that. Try again.');
      await this.load(); if (msg) showToast(msg); Cloud.loadFeed().then(refresh);
    },
  };
  // search people by name or username; "isaac harker" finds isaacharker2 too
  async function findPeople(q) {
    const words = q.toLowerCase().replace(/^@/, '').replace(/[%,()*\\:"']/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length || words.join('').length < 2) return [];
    const w = words.slice().sort((x, y) => y.length - x.length)[0], joined = words.join('');
    const ors = [`handle.ilike.%${w}%`, `name.ilike.%${w}%`]; if (words.length > 1) ors.push(`handle.ilike.%${joined}%`, `name.ilike.%${joined}%`);
    const { data } = await Cloud.sb.from('profiles').select('id,handle,name,avatar_url,bio').or(ors.join(',')).limit(40);
    const me = Cloud.user && Cloud.user.id, hay = p => ((p.name || '') + ' ' + p.handle).toLowerCase(), flat = p => hay(p).replace(/\s+/g, '');
    return (data || []).filter(p => p.id !== me && words.every(x => hay(p).includes(x) || flat(p).includes(x)))
      .sort((a, b) => (flat(b).startsWith(joined) - flat(a).startsWith(joined)) || (a.name || a.handle).localeCompare(b.name || b.handle)).slice(0, 20);
  }
  const People = { uid: null, from: null, posts: [], items: [], q: '', found: null, fresh: null };
  const nameOf = p => (p && (p.name || p.handle)) || 'someone';
  function pplShell() {
    let v = $('#pplView'); if (!v) { v = document.createElement('div'); v.id = 'pplView'; v.hidden = true; document.body.appendChild(v); }
    v.hidden = false; v.classList.remove('out'); return v;
  }
  function closePeople() { const v = $('#pplView'); if (!v || v.hidden) return; People.uid = null; v.classList.add('out'); setTimeout(() => { v.hidden = true; v.innerHTML = ''; v.classList.remove('out'); }, 260); }
  function friendBtns(p, big) { // the one button that fits where you stand with this person
    const st = Friends.state(p.id), c = big ? ' big' : '';
    if (st === 'me') return big ? `<button class="btn${c}" data-fedit>${svg('pen', 'sm')} Edit your profile</button>` : '';
    if (st === 'friends') return `<button class="btn fr-on${c}" data-fmenu>${svg('check', 'sm')} Friends</button>`;
    if (st === 'asked') return `<button class="btn${c}" data-fcancel>${svg('check', 'sm')} Request sent</button>`;
    if (st === 'incoming') return `<button class="btn primary${c}" data-fyes>Accept</button><button class="btn${c}" data-fno>${big ? 'Not now' : '✕'}</button>`;
    return `<button class="btn primary${c}" data-fadd>${svg('plus', 'sm')} Add friend</button>`;
  }
  function personRow(p, why, i) {
    return `<div class="pplrow" data-u="${esc(p.id)}" style="animation-delay:${Math.min(i || 0, 8) * 35}ms"><button class="pplwho" data-open aria-label="See ${esc(nameOf(p))}'s profile">${avatar(authorOf(p), 52)}<div><b>${esc(nameOf(p))}</b><small>@${esc(p.handle || '')}${why ? ' · ' + esc(why) : ''}</small></div></button><div class="pplbtns">${friendBtns(p)}</div></div>`;
  }
  // one set of taps for every Add / Accept / Not now / Friends button on the friends screens
  function wireFriendBtns(root, find, redraw) {
    root.querySelectorAll('[data-u], .uprof').forEach(row => {
      const uid = row.dataset.u || People.uid, p = find(uid) || { id: uid }, nm = nameOf(p).split(' ')[0];
      const on = (sel, fn) => row.querySelectorAll(sel).forEach(b => { if (row.dataset.u && b.closest('[data-u]') !== row) return; b.onclick = async e => { e.stopPropagation(); bump(b); b.disabled = true; await fn(); redraw(); }; });
      on('[data-fadd]', () => Friends.add(uid, nm));
      on('[data-fyes]', () => Friends.add(uid, nm));
      on('[data-fno]', () => Friends.remove(uid, 'Request removed. They are not told.'));
      const ask = (sel, title, body, label, msg) => row.querySelectorAll(sel).forEach(b => { if (row.dataset.u && b.closest('[data-u]') !== row) return; b.onclick = e => { e.stopPropagation(); bump(b); confirmSheet(title, body, label, async () => { await Friends.remove(uid, msg); redraw(); }); }; });
      ask('[data-fcancel]', `Cancel your request to ${nm}?`, 'You can send another one later.', 'Cancel request', 'Request canceled');
      ask('[data-fmenu]', `Unfriend ${nm}?`, `You'll stop seeing each other's friends-only posts. ${nm} is not told.`, 'Unfriend', `You and ${nm} are no longer friends`);
      row.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openUser(uid, 'list'));
    });
  }
  async function openPeople() {
    if (!Cloud.on) return showToast('Friends need an internet connection');
    if (!signedIn()) return needSignIn('Sign in to find friends and see their posts.');
    const v = pplShell(); People.uid = null; People.q = ''; People.found = null;
    v.innerHTML = `<header class="dmtop"><button class="ib" data-x aria-label="Back">${svg('back')}</button><b>Friends</b></header>
      <div class="dmlist pplbody"><label class="pk-search pplfind">${svg('search', 'sm')}<input type="search" placeholder="Search by name or username" autocomplete="off" enterkeyhint="search" aria-label="Search people"></label><div class="pplres" hidden></div><div class="pplsecs"><p class="fine pplwait">Loading…</p></div></div>`;
    v.querySelector('[data-x]').onclick = closePeople;
    const inp = v.querySelector('input'), res = v.querySelector('.pplres'), secs = v.querySelector('.pplsecs'); let tm = 0, n = 0;
    const drawRes = () => {
      const searching = People.q.trim().length >= 2; res.hidden = !searching; secs.hidden = searching; if (!searching) return;
      const L = People.found;
      res.innerHTML = L == null ? '<p class="fine">Searching…</p>' : L.length ? `<div class="sideHead">People</div>${L.map((p, i) => personRow(p, '', i)).join('')}`
        : `<div class="dmempty">${svg('search', 'big')}<b>No one by that name yet</b><p>Try their first name, or ask them for their username. It's on their Profile, under their name.</p></div>`;
      wireFriendBtns(res, id => (People.found || []).find(p => p.id === id), drawRes);
    };
    inp.oninput = () => { People.q = inp.value; clearTimeout(tm); if (People.q.trim().length < 2) return drawRes(); People.found = null; drawRes(); const my = ++n; tm = setTimeout(async () => { const L = await findPeople(People.q); if (my !== n) return; People.found = L; drawRes(); }, 250); };
    const drawSecs = () => {
      if (Friends.off) { secs.innerHTML = `<div class="dmempty">${svg('users', 'big')}<b>Friends are almost here</b><p>Friend requests switch on with the next update. You can already search for people above and send them a message.</p></div>`; return; }
      const inc = Friends.list('incoming'), fr = Friends.list('friends'), asked = Friends.list('asked'), known = new Set(Friends.rows.map(r => r.id));
      const fam = []; const seen = new Set([Cloud.user.id, ...known]);
      S.groups.forEach(g => (S.members[g.id] || []).forEach(m => { if (!seen.has(m.id)) { seen.add(m.id); fam.push({ p: { id: m.id, handle: m.h, name: m.name, avatar_url: m.photo }, why: `${g.emoji} ${g.name}` }); } }));
      const fresh = (People.fresh || []).filter(p => !seen.has(p.id)).slice(0, 12);
      let h = '', i = 0;
      if (inc.length) h += `<div class="sideHead">Friend requests <i class="pplcount">${inc.length}</i></div>${inc.map(r => personRow(r.p, 'wants to be friends', i++)).join('')}`;
      h += `<div class="sideHead">Your friends${fr.length ? ` · ${fr.length}` : ''}</div>` + (fr.length ? fr.map(r => personRow(r.p, '', i++)).join('') : `<p class="fine pplnone">No friends yet. Search for someone above, or add people from the lists below. Once they say yes, you'll see each other's posts.</p>`);
      if (asked.length) h += `<div class="sideHead">Waiting for them to say yes</div>${asked.map(r => personRow(r.p, '', i++)).join('')}`;
      if (fam.length) h += `<div class="sideHead">From your family groups</div>${fam.map(x => personRow(x.p, x.why, i++)).join('')}`;
      if (fresh.length) h += `<div class="sideHead">New on Smokies Live</div>${fresh.map(p => personRow(p, '', i++)).join('')}`;
      secs.innerHTML = h;
      const all = [...Friends.rows.map(r => r.p), ...fam.map(x => x.p), ...fresh];
      wireFriendBtns(secs, id => all.find(p => p.id === id), drawSecs);
    };
    drawRes(); await Promise.all([Friends.load(), People.fresh ? null : Cloud.sb.from('profiles').select('id,handle,name,avatar_url').order('created_at', { ascending: false }).limit(30).then(({ data }) => { People.fresh = data || []; })]);
    if ($('#pplView') && !People.uid) drawSecs();
  }
  async function openUser(uid, from) {
    if (!Cloud.on) return showToast('Profiles need an internet connection');
    if (!uid) return;
    const v = pplShell(), back = from === 'list' && $('#pplView .pplbody');
    People.uid = uid; People.from = from === 'list' ? 'list' : null;
    v.innerHTML = `<header class="dmtop"><button class="ib" data-x aria-label="Back">${svg('back')}</button><b class="uh"></b></header><div class="dmlist ubody"><p class="fine pplwait">Loading…</p></div>`;
    v.querySelector('[data-x]').onclick = () => (People.from === 'list' ? openPeople() : closePeople());
    const [pr, cnt, posts] = await Promise.all([
      Cloud.sb.from('profiles').select('id,handle,name,bio,avatar_url').eq('id', uid).maybeSingle(),
      Cloud.sb.rpc('friend_count', { who: uid }),
      Cloud.sb.from('post_feed').select('*').eq('user_id', uid).is('group_id', null).order('created_at', { ascending: false }).limit(60),
      signedIn() ? Friends.load() : null,
    ]);
    if (People.uid !== uid) return; // they went somewhere else meanwhile
    const p = pr.data; if (!p) { v.querySelector('.ubody').innerHTML = `<div class="dmempty">${svg('user', 'big')}<b>This account isn't here anymore</b></div>`; return; }
    People.p = p; People.n = cnt.error ? null : cnt.data; People.posts = (posts.data || []).filter(r => (!isReport(r.tag) || !rstate(remoteItem(r)).gone) && !/^S:/.test(r.tag || '')); // listings live in the Marketplace
    await Cloud.fillOriginals(People.posts); if (People.uid !== uid) return;
    drawUser();
  }
  function drawUser(focus) {
    const v = $('#pplView'), p = People.p; if (!v || !p) return;
    const st = Friends.state(p.id), nm = nameOf(p), first = nm.split(' ')[0], R = People.posts;
    People.items = R.map(expandItem).filter(Boolean);
    v.querySelector('.uh').textContent = '@' + p.handle;
    const hd = v.querySelector('.dmtop'), um = hd.querySelector('[data-umore]'); if (um) um.remove();
    if (st !== 'me' && signedIn() && window.Safety) { hd.insertAdjacentHTML('beforeend', `<button class="ib" data-umore aria-label="Report or block">${svg('more')}</button>`); hd.querySelector('[data-umore]').onclick = () => Safety.menu('user', p.id, { id: p.id, handle: p.handle }, closePeople); }
    const hint = st === 'incoming' ? `<p class="uhint">${esc(first)} wants to be friends with you</p>` : '';
    const tip = st === 'none' ? `When ${esc(first)} says yes, you'll see each other's friends-only posts.` : st === 'asked' ? `Waiting for ${esc(first)} to say yes.` : st === 'friends' ? `You and ${esc(first)} are friends. You see each other's friends-only posts.` : '';
    const grid = R.length ? `<div class="pgrid">${People.items.map(x => `<button data-id="${esc(x.id)}">${x.via || x.quote !== undefined ? `<i class="grp">${svg('repost', 'xs')}</i>` : ''}${x.vid ? `<i class="gvid">${svg('play', 'xs')}</i>` : ''}${x.friends ? `<i class="gfr">${svg('users', 'xs')}</i>` : ''}${x.img ? `<img loading="lazy" src="${esc(x.img)}" alt="">` : `<span>${esc((x.text || '').slice(0, 60))}</span>`}</button>`).join('')}</div>`
      : `<div class="dmempty">${svg('camera', 'big')}<b>No posts yet</b><p>${st === 'me' ? 'Share your first photo. It shows up here.' : st === 'friends' ? `${esc(first)} hasn't shared anything yet.` : `Nothing ${esc(first)} shares with everyone yet.${st !== 'me' ? ' Friends may see more.' : ''}`}</p></div>`;
    v.querySelector('.ubody').innerHTML = `<div class="uprof">${avatar(authorOf(p), 96)}<h2>${esc(nm)}</h2><small>@${esc(p.handle)}</small><div class="grow-badges" data-grow-badges="${p.id}" hidden></div>${p.bio ? `<p class="ubio">${esc(p.bio)}</p>` : ''}
      <div class="unums"><div><b>${R.length}</b><span>post${R.length === 1 ? '' : 's'}</span></div>${People.n != null ? `<div><b>${People.n}</b><span>friend${People.n === 1 ? '' : 's'}</span></div>` : ''}</div>
      ${hint}<div class="uacts">${signedIn() ? friendBtns(p, true) : `<button class="btn primary big" data-fsign>Sign in to add ${esc(first)}</button>`}${st !== 'me' && signedIn() ? `<button class="btn big" data-fdm>${svg('send', 'sm')} Message</button>` : ''}</div>${tip ? `<p class="fine utip">${tip}</p>` : ''}</div>
      <div class="ptabs"><button aria-selected="true">${svg('grid', 'sm')}</button></div>${grid}<div class="ulist" hidden></div>`;
    const body = v.querySelector('.ubody');
    wireFriendBtns(body, () => p, () => drawUser());
    const q = k => body.querySelector(k);
    if (q('[data-fedit]')) q('[data-fedit]').onclick = () => { closePeople(); setView('profile'); setTimeout(editProfile, 300); };
    if (q('[data-fdm]')) q('[data-fdm]').onclick = () => { messageUser(p.id); setTimeout(closePeople, 400); };
    if (q('[data-fsign]')) q('[data-fsign]').onclick = () => { closePeople(); needSignIn(`Sign in to add ${first} as a friend.`); };
    body.querySelectorAll('.pgrid [data-id]').forEach(b => b.onclick = () => showUserPosts(b.dataset.id));
    if (focus) showUserPosts(focus);
  }
  function showUserPosts(id) { // tap a square: their posts as full cards, starting at that one
    const body = $('#pplView .ubody'); if (!body) return; const list = body.querySelector('.ulist');
    body.querySelector('.pgrid').hidden = true; body.querySelector('.ptabs').hidden = true; list.hidden = false;
    list.innerHTML = `<button class="btn ugrid" data-grid>${svg('grid', 'sm')} Back to all posts</button>` + People.items.map((x, j) => card(x, j)).join('');
    list.querySelector('[data-grid]').onclick = () => { list.hidden = true; list.innerHTML = ''; body.querySelector('.pgrid').hidden = false; body.querySelector('.ptabs').hidden = false; };
    list.onclick = e => { const b = e.target.closest('[data-act]'); if (b && /^(map|group|user)$/.test(b.dataset.act)) { if (b.dataset.act === 'user') return; closePeople(); } onFeedClick(e, People.items); };
    const el = list.querySelector(`.post[data-id="${CSS.escape(id)}"]`); if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
  }
  function renderActivity() {
    const L = Live.st; const since = S.seen || 0; const rows = [];
    Inbox.notes.forEach(n => rows.push({ t: n.created_at, a: authorOf(n.who || {}), html: noteLine(n), unread: !n.read_at, ...(n.kind === 'dm' ? { tid: n.thread_id } : n.kind === 'group_msg' ? { tid: 'g:' + n.group_id } : /^event_/.test(n.kind) && n.ref ? { ev: n.ref } : /^friend_(request|accept)$/.test(n.kind) && n.actor ? { uid: n.actor } : n.post_id ? { fid: 's' + n.post_id } : n.group_id ? { gid: n.group_id } : {}) }));
    L.alerts.forEach((a, i) => alertHere(a) && rows.push({ t: a.sent, a: acct('Weather'), html: `<b>${esc(a.event)}</b> ${esc((Live.alertSummary ? Live.alertSummary(a, true) : a.headline || '').slice(0, 160))}`, k: 'alert', i }));
    feedItems().filter(x => x.kind === 'report').forEach(x => rows.push({ t: x.t, a: x.a, html: `reported <b>${x.rs.emo} ${esc(x.rs.label)}</b>${x.place ? ' at ' + esc(x.place.name) : ''}`, fid: x.id }));
    L.traffic.incidents.forEach((n, i) => rows.push({ t: n.start, a: acct(n.source), html: `<b>${esc(n.title)}</b> ${esc((n.desc || '').slice(0, 100))}`, k: 'traffic', i }));
    L.news.slice(0, 15).forEach((n, i) => rows.push({ t: n.published, a: acct(n.source), html: `<b>${esc(outletName(n.source))}</b> posted “${esc(n.title)}”`, k: 'news', i, img: n.img }));
    Object.keys(S.likes).length && rows.push({ t: new Date(Math.max(...Object.values(S.likes))).toISOString(), a: meAcct(), html: `You liked ${Object.keys(S.likes).length} post${Object.keys(S.likes).length > 1 ? 's' : ''}` });
    rows.sort((x, y) => new Date(y.t || 0) - new Date(x.t || 0));
    const newer = rows.filter(r => new Date(r.t || 0) > since), older = rows.filter(r => !(new Date(r.t || 0) > since));
    const row = r => `<button class="arow${r.unread ? ' unread' : ''}" ${r.k ? `data-k="${r.k}" data-i="${r.i}"` : r.fid ? `data-fid="${esc(r.fid)}"` : r.tid ? `data-tid="${r.tid}"` : r.uid ? `data-uid="${r.uid}"` : r.ev ? `data-ev="${esc(r.ev)}"` : r.gid ? `data-gid="${r.gid}"` : ''}>${avatar(r.a, 40)}<div>${r.html}<small>${ago(r.t)}</small></div>${r.img ? `<img src="${esc(r.img)}" alt="" onerror="this.remove()">` : ''}</button>`;
    $('#sv-activity').innerHTML = `<header class="top"><button class="ib backb" data-back aria-label="Back to the feed">${svg('back')}</button><b class="title">Activity</b><button class="ib dmb" data-dm aria-label="Messages">${svg('send')}<i class="cnt" hidden></i></button></header>${newer.length ? '<div class="sideHead">New</div>' + newer.map(row).join('') : ''}<div class="sideHead">Earlier</div>${older.map(row).join('') || '<p class="fine aempty">Nothing yet.</p>'}`;
    $('#sv-activity').querySelectorAll('.arow[data-k]').forEach(b => b.onclick = () => { setView('map'); Live.focus(b.dataset.k, +b.dataset.i); });
    $('#sv-activity').querySelectorAll('.arow[data-fid]').forEach(b => b.onclick = () => openPost(b.dataset.fid));
    $('#sv-activity').querySelectorAll('.arow[data-uid]').forEach(b => b.onclick = () => openUser(b.dataset.uid));
    { const bk = $('#sv-activity [data-back]'); if (bk) bk.onclick = () => setView('feed'); }
    $('#sv-activity').querySelectorAll('.arow[data-ev]').forEach(b => b.onclick = () => { location.hash = '#event=' + encodeURIComponent(b.dataset.ev); });
    $('#sv-activity').querySelectorAll('.arow[data-tid]').forEach(b => b.onclick = () => openMessages(b.dataset.tid));
    $('#sv-activity').querySelectorAll('.arow[data-gid]').forEach(b => b.onclick = () => { setView('feed'); setScope(b.dataset.gid); });
    Inbox.badge();
    if (Inbox.unread()) { Cloud.sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).not('kind', 'in', '(dm,group_msg)').then(() => Inbox.notes.forEach(n => { if (n.kind !== 'dm' && n.kind !== 'group_msg') n.read_at = n.read_at || new Date().toISOString(); })); }
    S.seen = Date.now(); persist('seen'); $('#tabbar .dot').hidden = true;
  }
  function renderProfile() {
    const me = meAcct();
    const L = signedIn() ? S.remote.filter(r => r.user_id === Cloud.user.id && (!r.repost_of || r.caption || S.orig[r.repost_of])).map(r => { const o = r.repost_of && !r.caption ? S.orig[r.repost_of] : null, x = o || r; return { id: 's' + x.id, rp: !!r.repost_of, img: imgOf(x.image_url), vid: !!x.video_url, caption: x.caption, place: x.lng != null ? { name: x.place_name, lng: x.lng, lat: x.lat } : null }; }).concat(S.posts) : S.posts;
    const out = Cloud.on && !signedIn();
    $('#sv-profile').innerHTML = `<header class="top"><b class="title">${out ? 'Profile' : esc(me.h)}</b><button class="ib morebtn" data-v="more" aria-label="More">${svg('menu')}</button></header>
      ${out ? `<div class="pjoin">${window.Brand ? Brand.mark(60) : ''}<h2>Make Smokies Live yours</h2><p>Join free to post photos, keep a private family group, message friends and collect a stamp at every trail you visit.</p><button class="btn primary pjgo" data-in>Join or sign in</button><small>No password. Just your email.</small></div>` : `<div class="prof">${avatar(me, 86)}<div class="nums"><div><b>${L.length}</b><span>posts</span></div>${signedIn() && !Friends.off ? `<button class="numb" data-friends><b>${Friends.list('friends').length}</b><span>friends</span></button>` : `<div><b>${Object.keys(S.likes).length}</b><span>liked</span></div>`}<div><b>${Object.keys(S.saved).length}</b><span>saved</span></div></div></div>
      <div class="bio"><b>${esc(me.name)}</b>${S.me && S.me.bio ? `<p>${esc(S.me.bio)}</p>` : ''}${signedIn() ? `<div class="grow-badges" data-grow-badges="${Cloud.user.id}" hidden></div>` : ''}</div>
      <div class="prow">${Cloud.on && !signedIn() ? '<button class="btn primary" data-in>Sign in or join</button>' : `<button class="btn" data-edit>${S.me && !S.me.placeholder ? 'Edit profile' : 'Set up your profile'}</button>`}<button class="btn" data-new>New post</button>${signedIn() ? '<button class="btn" data-out>Sign out</button>' : ''}</div>`}
      ${Cloud.on && !Cloud.groupsOff ? `<div class="pgroups"><div class="sideHead">Your groups</div><div>${S.groups.map(g => `<button data-scope="${g.id}" style="--c:${esc(g.color)}"><span class="ge">${esc(g.emoji)}</span><b>${esc(g.name)}</b><small>${isPub(g) ? 'Public' : g.role === 'owner' ? 'Owner' : 'Member'}</small></button>`).join('')}<button data-scope="new" class="gnew"><span class="ge">+</span><b>New or join</b><small>Family, friends</small></button>${window.Groups ? '<button data-pgroups class="gnew"><span class="ge">🥾</span><b>Find groups</b><small>Hiking, fishing…</small></button>' : ''}</div></div>` : ''}
      ${settingsRows()}
      ${installRow()}
      <div class="ptabs"><button aria-selected="true">${svg('grid', 'sm')}</button></div>
      <div class="pgrid">${L.length ? L.map(p => `<button data-id="${p.id}">${p.rp ? `<i class="grp">${svg('repost', 'xs')}</i>` : ''}${p.vid ? `<i class="gvid">${svg('play', 'xs')}</i>` : ''}${p.img ? `<img src="${esc(p.img)}" alt="">` : `<span>${esc((p.caption || '').slice(0, 60))}</span>`}</button>`).join('') : `<div class="empty" style="grid-column:1/-1">${svg('camera', 'big')}<b>Share your first photo</b><span>Waterfalls, wildlife, traffic, sunsets. Every post lands on the map.</span></div>`}</div>
      ${signedIn() ? '<div class="pdel"><button class="link" data-delacct>Delete my account</button></div>' : ''}`;
    const v = $('#sv-profile');
    const q = k => v.querySelector(k);
    if (q('[data-edit]')) q('[data-edit]').onclick = editProfile; if (q('[data-new]')) q('[data-new]').onclick = openCreate;
    if (q('[data-in]')) q('[data-in]').onclick = () => needSignIn('Post photos, like and comment with everyone in the Smokies.');
    if (q('[data-install]')) q('[data-install]').onclick = install;
    v.querySelectorAll('[data-v]').forEach(b => b.onclick = () => setView(b.dataset.v));
    if (q('[data-notify]')) q('[data-notify]').onclick = e => window.UX && UX.notify(e);
    if (q('[data-peasy]')) q('[data-peasy]').onclick = e => { const b = e.currentTarget; Easy.set(!Easy.on); b.setAttribute('aria-checked', Easy.on); setTimeout(renderProfile, 260); };
    v.querySelectorAll('.pgroups [data-scope]').forEach(b => b.onclick = () => setScope(b.dataset.scope));
    if (q('[data-out]')) q('[data-out]').onclick = async () => { if (window.WebPush && WebPush.forget) await Promise.race([WebPush.forget(), new Promise(r => setTimeout(r, 3000))]).catch(() => { }); await Cloud.sb.auth.signOut(); S.me = await Store.get('me', null); refresh(); };
    v.querySelectorAll('.pgrid button[data-id]').forEach(b => b.onclick = () => { const p = L.find(x => x.id === b.dataset.id); if (p && p.place) showOnMap({ place: p.place, ref: { id: p.id } }); });
    if (q('[data-delacct]')) q('[data-delacct]').onclick = deleteAccount;
  }
  function deleteAccount() { // Google Play requires a way to delete your account inside the app
    sheet(`<button class="sx" data-x aria-label="Close">${svg('close')}</button><div class="delacct"><h4>Delete your account?</h4>
      <p>This deletes your account, profile, posts, photos, videos, comments, likes, messages, family group posts, check-ins, business pages and ads. <b>It can't be undone.</b></p>
      <button class="btn xl danger" data-yes>Yes, delete everything</button><button class="btn xl" data-x>Keep my account</button></div>`, sh => {
      const yes = sh.querySelector('[data-yes]');
      yes.onclick = async () => {
        yes.disabled = true; yes.textContent = 'Deleting…';
        try {
          const st = Cloud.sb.storage.from('photos'), dir = Cloud.user.id; // their public photo and video folder
          for (let i = 0; i < 20; i++) { const { data } = await st.list(dir, { limit: 100 }); if (!data || !data.length) break; const { error } = await st.remove(data.map(f => `${dir}/${f.name}`)); if (error) break; }
          const { error } = await Cloud.sb.rpc('delete_my_account'); if (error) throw error;
          if (window.WebPush && WebPush.forget) await Promise.race([WebPush.forget(), new Promise(r => setTimeout(r, 3000))]).catch(() => { });
          const quick = pr => Promise.race([Promise.resolve(pr).catch(() => { }), new Promise(r => setTimeout(r, 3000))]);
          await quick(Cloud.sb.auth.signOut({ scope: 'local' })); await quick(Store.set('me', null)); S.me = null;
          closeSheet(); refresh(); showToast('Your account was deleted.');
        } catch (e) { yes.disabled = false; yes.textContent = 'Yes, delete everything'; showToast(/function|schema cache/i.test(e.message || '') ? 'Could not delete yet. Email smokieslive@offnon.net and we will do it.' : 'Could not delete: ' + String(e.message || e).slice(0, 70)); }
      };
    });
  }

  function settingsRows() { // the two settings people look for most, right on their profile
    const W = window.WebPush, st = W ? W.state() : null;
    const nsub = { on: 'On · choose what you get', off: 'Off · tap to choose what you get', blocked: 'Blocked: tap to see how to allow', install: 'Add the app to your Home Screen first' }[st] || (!W && inApp() ? 'Get the newest app to turn these on' : 'Choose what you get told about');
    const row = (attr, ic, n, d, tail) => `<button class="uxitem uxeasy" ${attr}><span class="ic">${ic}</span><span class="t"><b>${esc(n)}</b><small>${esc(d)}</small></span>${tail}</button>`;
    const inc = Friends.list('incoming').length;
    return `<div class="psettings">${Cloud.on ? row('data-friends', '🤝', 'Friends', inc ? `${inc} friend request${inc > 1 ? 's' : ''} waiting` : 'Find people and see their posts', `<i class="cnt"${inc ? '' : ' hidden'}>${inc}</i><i>›</i>`) : ''}${Cloud.on ? row('data-grow="invite"', '🥾', 'Invite friends', 'They become your friends here. Earn trail badges.', '<i>›</i>') : ''}${W || inApp() ? row('data-notify', '🔔', 'Notifications', nsub, '<i>›</i>') : ''}${row(`data-peasy role="switch" aria-checked="${Easy.on}"`, '🔎', 'Bigger words and buttons', Easy.on ? 'On: easier to read and tap' : 'Easier to read and tap', '<span class="uxsw" aria-hidden="true"><i></i></span>')}${row('data-v="more"', '☰', 'More', 'Settings, family groups, plans, help', '<i>›</i>')}</div>`;
  }
  function editProfile() {
    const m = S.me || {};
    sheet(`<h4>Your profile</h4><form class="pform"><label class="avpick"><input type="file" accept="image/*" hidden>${avatar(meAcct(), 72)}<span class="link">Change photo</span></label>
      <label>Name<input name="name" value="${esc(m.name || '')}" maxlength="40" placeholder="Your name"></label>
      <label>Username<input name="handle" value="${esc(m.handle || '')}" maxlength="24" placeholder="username" pattern="[a-z0-9._]+"></label>
      <label>Bio<textarea name="bio" maxlength="160" rows="2" placeholder="Sevierville local, trail runner…">${esc(m.bio || '')}</textarea></label>
      <button class="btn primary">Save</button></form>`, s => {
      const f = s.querySelector('form'); let photo = m.photo || null;
      f.querySelector('input[type=file]').onchange = async e => { const file = e.target.files[0]; if (!file) return; photo = await shrink(file); f.querySelector('.av').outerHTML = `<span class="av" style="width:72px;height:72px"><img src="${esc(photo)}" alt=""></span>`; };
      f.handle.oninput = () => { f.handle.value = f.handle.value.toLowerCase().replace(/[^a-z0-9._]/g, ''); };
      f.onsubmit = async e => {
        e.preventDefault();
        const me = { name: f.name.value.trim() || 'You', handle: f.handle.value.trim() || 'you', bio: f.bio.value.trim(), photo };
        if (signedIn()) {
          try {
            if (photo && photo.startsWith('data:')) me.photo = await Cloud.upload(photo, 'avatar-' + Date.now());
            const { error } = await Cloud.sb.from('profiles').update({ name: me.name, handle: me.handle, bio: me.bio, avatar_url: me.photo }).eq('id', Cloud.user.id);
            if (error) return showToast(/duplicate|unique/i.test(error.message) ? 'That username is taken' : 'Could not save: ' + error.message.slice(0, 60));
            await Cloud.loadMe(); await Cloud.loadFeed();
          } catch (err) { return showToast('Could not save the photo'); }
        } else { S.me = me; await persist('me'); }
        closeSheet(); refresh(); setView(S.view === 'map' ? 'profile' : S.view);
      };
    });
  }

  /* ---------- private groups: families, friends, neighborhoods ---------- */
  const GEMO = ['🏡', '🏕️', '🌲', '⛰️', '🎣', '🦌', '🐻', '🛶', '🔥', '🌻', '🐾', '🚙', '❄️', '🍂', '⭐', '❤️'];
  const GCOL = ['#3f8f4f', '#2f7f9f', '#8a5a33', '#c96a2b', '#7a4fbf', '#c0465f', '#4f6f2f', '#3d5fa8'];
  const inviteLink = g => Fam.link(g);
  function needGroups() {
    if (!Cloud.on) { showToast('Groups need accounts, which are not on in this preview'); return false; }
    if (Cloud.groupsOff) { showToast('Groups turn on after the latest database update'); return false; }
    if (!signedIn()) { needSignIn('Sign in to create or join a private group.'); return false; }
    return true;
  }
  function openGroups() {
    if (!needGroups()) return;
    sheet(`<div class="gintro"><span>🏡</span><h4>Groups</h4><p class="fine">A family group is private: only people you invite see it. A public group is for your community, like a hobby, a church or your road, and anyone can find it and join.</p></div>
      <div class="menu">${window.Groups ? `<button data-m="start">${svg('plus', 'sm')} Start a public group</button>` : ''}<button data-m="create">${svg('plus', 'sm')} Create a private family group</button>${window.Groups ? `<button data-m="find">${svg('users', 'sm')} Find public groups to join</button>` : ''}<button data-m="join">${svg('link', 'sm')} Join with a code</button><button data-x>Cancel</button></div>`, s => {
      const fd = s.querySelector('[data-m="find"]'); if (fd) fd.onclick = () => { closeSheet(); setTimeout(() => Groups.open(), 280); };
      const st = s.querySelector('[data-m="start"]'); if (st) st.onclick = () => { closeSheet(); setTimeout(() => Groups.start ? Groups.start() : Groups.open(), 280); };
      s.querySelector('[data-m="create"]').onclick = () => { closeSheet(); setTimeout(createGroup, 280); };
      s.querySelector('[data-m="join"]').onclick = () => { closeSheet(); setTimeout(() => joinGroup(), 280); };
    });
  }
  function createGroup() {
    let emo = GEMO[0], col = GCOL[0];
    sheet(`<h4>New private group</h4><form class="pform gform"><div class="gprev" style="--c:${col}"><span>${emo}</span></div>
      <label>Name<input name="name" maxlength="40" placeholder="The Harker family" required autocomplete="off"></label>
      <div class="gpick">${GEMO.map((e, i) => `<button type="button" data-e="${e}" class="${i ? '' : 'on'}">${e}</button>`).join('')}</div>
      <div class="gcols">${GCOL.map((c, i) => `<button type="button" data-c="${c}" class="${i ? '' : 'on'}" style="--c:${c}" aria-label="Color"></button>`).join('')}</div>
      <button class="btn primary">Create group</button></form>`, s => {
      const f = s.querySelector('form'), pv = s.querySelector('.gprev');
      s.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { emo = b.dataset.e; s.querySelectorAll('[data-e]').forEach(x => x.classList.toggle('on', x === b)); pv.querySelector('span').textContent = emo; bump(pv); });
      s.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { col = b.dataset.c; s.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); pv.style.setProperty('--c', col); });
      setTimeout(() => f.name.focus(), 350);
      f.onsubmit = async e => {
        e.preventDefault(); const btn = f.querySelector('.btn'); btn.disabled = true; btn.textContent = 'Creating…';
        const { data, error } = await Cloud.sb.rpc('create_group', { gname: f.name.value.trim(), gemoji: emo, gcolor: col });
        if (error) { btn.disabled = false; btn.textContent = 'Create group'; return showToast(error.message.slice(0, 80)); }
        await Cloud.loadGroups(); S.scope = data.id; Store.set('scope', data.id); closeSheet(); refresh();
        setTimeout(() => showInvite(data, true), 300);
      };
    });
  }
  function showInvite(g, fresh) {
    const link = inviteLink(g);
    sheet(`<div class="ginvite" style="--c:${esc(g.color)}"><span class="gbig">${esc(g.emoji)}</span><h4>${fresh ? 'Invite your people' : 'Invite to ' + esc(g.name)}</h4>
      <p class="fine">Text or email this link to family. They tap it, type their email, and they're in. No app or password needed.</p>
      <div class="gcode">${esc(g.invite_code).split('').map((ch, i) => `<i style="animation-delay:${i * 40}ms">${ch}</i>`).join('')}</div>
      <div class="pk-acts"><button class="btn" data-copy>${svg('link', 'sm')} Copy link</button><button class="btn primary" data-share>${svg('send', 'sm')} Share invite</button></div>
      <p class="fine">Anyone with the link can join. ${g.role === 'owner' || fresh ? 'You can make a new code from Members if it gets passed around.' : ''}</p></div>`, s => {
      s.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(link); showToast('Invite link copied'); } catch (e) { showToast(link); } };
      s.querySelector('[data-share]').onclick = async () => { try { if (navigator.share) return await navigator.share({ title: `Join ${g.name} on Smokies Live`, text: `Join ${g.name} on Smokies Live, our private place for family photos. Tap the link to join:`, url: link }); } catch (e) { return; } try { await navigator.clipboard.writeText(link); showToast('Invite link copied'); } catch (e) { showToast(link); } };
    });
  }
  function joinGroup(code = '') {
    if (!needGroups()) { if (code) Store.set('joinCode', code); return; }
    sheet(`<h4>Join a group</h4><form class="pform"><label>Invite code<input name="code" value="${esc(code)}" maxlength="12" placeholder="Letters and numbers" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.2em;font-family:var(--font-data)"></label><button class="btn primary">Join</button></form><p class="fine">Ask someone in the group to send you their invite link or code.</p>`, s => {
      const f = s.querySelector('form'); if (!code) setTimeout(() => f.code.focus(), 350);
      f.onsubmit = async e => {
        e.preventDefault(); const btn = f.querySelector('.btn'); btn.disabled = true; btn.textContent = 'Joining…';
        const { data, error } = await Cloud.sb.rpc('join_group', { code: f.code.value.trim() });
        if (error || !data || !data.id) { btn.disabled = false; btn.textContent = 'Join'; return showToast(!error || /code/i.test(error.message) ? 'That code did not work. Check it and try again.' : error.message.slice(0, 80)); }
        Store.set('joinCode', ''); await Cloud.loadGroups(); await Cloud.loadFeed(); closeSheet(); setScope(data.id); showToast(`Welcome to ${data.name}`);
      };
    });
  }
  async function pendingJoin() {
    const c = await Store.get('joinCode', ''); if (!c || !signedIn() || Cloud.groupsOff) return;
    const fv = $('#famView'); if (fv && !fv.hidden) return; // the welcome is already open and will carry on
    let info = {}; try { info = JSON.parse(localStorage.getItem('sl-joinInfo') || '{}') || {}; } catch (e) { }
    setTimeout(() => famOpen(c, info, true), 600);
  }
  async function openMembers(g) {
    const { data } = await Cloud.sb.from('group_members').select('user_id, role, joined_at, profiles(handle, name, avatar_url)').eq('group_id', g.id).order('joined_at');
    const owner = g.role === 'owner'; const me = Cloud.user.id;
    sheet(`<h4>${esc(g.emoji)} ${esc(g.name)}</h4><p class="fine" style="text-align:center;margin:-6px 0 10px">${(data || []).length} member${(data || []).length === 1 ? '' : 's'}</p>
      <div class="clist">${(data || []).map(m => `<div class="cm mem">${avatar(authorOf(m.profiles || {}), 36)}<div><b>${esc((m.profiles || {}).name || (m.profiles || {}).handle || 'Member')}</b><small>@${esc((m.profiles || {}).handle || '')}${m.role === 'owner' ? ' · owner' : ''}${m.user_id === me ? ' · you' : ''}</small></div>${owner && m.user_id !== me && m.role !== 'owner' ? `<button class="link danger" data-rm="${m.user_id}">Remove</button>` : ''}</div>`).join('')}</div>
      <div class="menu"><button data-m="invite">${svg('link', 'sm')} Invite people</button>${owner ? '<button data-m="code">New invite code</button><button data-m="del" class="danger">Delete group</button>' : '<button data-m="leave" class="danger">Leave group</button>'}<button data-x>Close</button></div>`, s => {
      s.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { const { error } = await Cloud.sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', b.dataset.rm); if (error) return showToast('Could not remove'); b.closest('.mem').classList.add('leave'); showToast('Removed from the group'); });
      s.querySelector('[data-m="invite"]').onclick = () => { closeSheet(); setTimeout(() => showInvite(g), 280); };
      const q = k => s.querySelector(`[data-m="${k}"]`);
      if (q('code')) q('code').onclick = async () => { const { data: c, error } = await Cloud.sb.rpc('new_invite_code', { gid: g.id }); if (error) return showToast('Could not make a new code'); g.invite_code = c; await Cloud.loadGroups(); closeSheet(); setTimeout(() => showInvite(g), 280); showToast('Old invite links no longer work'); };
      if (q('leave')) q('leave').onclick = () => confirmSheet(`Leave ${g.name}?`, 'You will stop seeing its posts. You can rejoin with an invite.', 'Leave group', async () => { await Cloud.sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', me); await Cloud.loadGroups(); await Cloud.loadFeed(); setScope('public'); showToast('You left ' + g.name); });
      if (q('del')) q('del').onclick = () => confirmSheet(`Delete ${g.name}?`, 'This removes the group and every post, photo and comment in it, for everyone. It cannot be undone.', 'Delete group', async () => { const { error } = await Cloud.sb.from('groups').delete().eq('id', g.id); if (error) return showToast('Could not delete'); await Cloud.loadGroups(); await Cloud.loadFeed(); setScope('public'); showToast('Group deleted'); });
    });
  }
  function confirmSheet(title, body, label, fn) {
    closeSheet();
    setTimeout(() => sheet(`<h4>${esc(title)}</h4><p class="fine" style="text-align:center;margin:0 0 14px">${esc(body)}</p><div class="menu"><button data-ok class="danger">${esc(label)}</button><button data-x>Cancel</button></div>`, s => { s.querySelector('[data-ok]').onclick = () => { closeSheet(); fn(); }; }), 280);
  }

  /* ---------- family made easy: a welcome for invite links, and an easy view with bigger words and buttons ---------- */
  const Easy = {
    on: false,
    load() { try { this.on = localStorage.getItem('sl-easy') === '1'; } catch (e) { } document.documentElement.classList.toggle('easy', this.on); },
    set(on) {
      this.on = !!on; try { localStorage.setItem('sl-easy', this.on ? '1' : '0'); } catch (e) { }
      const r = document.documentElement; r.classList.add('easy-swap'); r.classList.toggle('easy', this.on); setTimeout(() => r.classList.remove('easy-swap'), 600);
      if (S.view === 'feed') renderFeed();
    },
  };
  const Fam = {
    info: {}, code: '', g: null,
    parse() { // ?fam=…&by=…&e=…&c=… rides along with #join=CODE (older links carry only the code)
      const q = new URLSearchParams(location.search), g = (q.get('fam') || '').slice(0, 40);
      if (!g) return null;
      return { g, by: (q.get('by') || '').slice(0, 30), e: [...(q.get('e') || '')].slice(0, 4).join(''), c: /^#[0-9a-f]{6}$/i.test(q.get('c') || '') ? q.get('c') : '' };
    },
    link(g) {
      const q = new URLSearchParams({ fam: g.name }), me = S.me, by = me && !(me.placeholder && me.name === me.handle) && me.name;
      if (by && by !== 'You') q.set('by', by.split(' ')[0]);
      if (g.emoji) q.set('e', g.emoji); if (g.color) q.set('c', g.color);
      return SITE + '?' + q.toString() + '#join=' + g.invite_code;
    },
  };
  let cloudReady = Promise.resolve();
  function famOpen(code, info, resume) {
    Fam.code = code; Fam.info = info || {}; Fam.g = null;
    try { localStorage.setItem('sl-whoSkip', '1'); } catch (e) { }
    if (window.UX && UX.closeSheet) UX.closeSheet();
    let v = $('#famView'); if (!v) { v = document.createElement('div'); v.id = 'famView'; document.body.appendChild(v); }
    v.hidden = false; v.className = '';
    v.innerHTML = `<div class="fw-bg"></div><div class="fw-card" role="dialog" aria-modal="true" aria-label="Join your family"><div class="fw-body"></div></div>`;
    if (resume) famJoin(); else famInvite();
  }
  function famSwap(html, after) { // each step rises in, a beat apart, and settles with a little overshoot
    const b = $('#famView .fw-body'); if (!b) return; b.classList.remove('in'); void b.offsetWidth; b.innerHTML = html; b.classList.add('in');
    const v = $('#famView'); if (v) v.scrollTop = 0; if (after) after(b);
  }
  const famBadge = () => `<div class="fw-badge" style="--c:${esc(Fam.info.c || '#3f8f4f')}"><span>${esc(Fam.info.e || '🏡')}</span></div>`;
  const famWho = () => Fam.info.by ? esc(Fam.info.by) : 'whoever sent it';
  function famInvite() {
    const i = Fam.info;
    famSwap(`<div class="fw-pols" aria-hidden="true"><i></i><i></i><i></i></div>${famBadge()}<h2>You're invited!</h2>
      <p class="fw-lead">${i.by ? `<b>${esc(i.by)}</b> invited you to join` : 'You are invited to join'} <b>${esc(i.g || 'a private family group')}</b> on Smokies Live.</p>
      <p class="fw-sub">${svg('lock', 'xs')} A private place for family photos. Only family can see it.</p>
      <button class="btn primary xl" data-fw="join">Join ${i.g ? esc(i.g) : 'the family'}</button>
      <button class="fw-later" data-fw="later">Not now</button>`, b => {
      b.querySelector('[data-fw="join"]').onclick = async e => { const bt = e.currentTarget; bt.disabled = true; await cloudReady; bt.disabled = false; if (!Cloud.on) return showToast('Could not reach Smokies Live. Check your internet and try again.'); signedIn() ? famJoin() : famEmail(); };
      b.querySelector('[data-fw="later"]').onclick = () => { Store.set('joinCode', ''); famClose(); showToast('No problem. Tap the invite link again any time.'); };
    });
  }
  function famEmail() {
    famSwap(`${famBadge()}<div class="fw-step">Step 1 of 2</div><h2>Type your email</h2><p class="fw-sub">We'll email you a button to sign in. No password needed.</p><div class="es"></div><button class="fw-later" data-fw="back">Back</button>`, b => {
      emailSteps(b.querySelector('.es'), { terms: false, onDone: famJoin, onCode: () => { b.querySelector('.fw-step').textContent = 'Step 2 of 2'; b.querySelectorAll('h2,.fw-sub').forEach(x => x.remove()); b.querySelector('[data-fw="back"]').hidden = true; } });
      b.querySelector('[data-fw="back"]').onclick = famInvite;
    });
  }
  async function famJoin() {
    famSwap(`${famBadge()}<div class="fw-spin" aria-hidden="true"></div><h2>Joining…</h2>`);
    await cloudReady;
    let g = S.groups.find(x => x.invite_code && x.invite_code.toUpperCase() === Fam.code);
    if (!g) {
      const { data, error } = await Cloud.sb.rpc('join_group', { code: Fam.code });
      if (error || !data || !data.id) {
        return famSwap(`${famBadge()}<h2>That invite didn't work</h2><p class="fw-sub">${!error || /code/i.test(error.message) ? `The link may be old. Ask ${famWho()} to send you a new one.` : 'Something went wrong. Check your internet and try again.'}</p><button class="btn primary xl" data-fw="retry">Try again</button><button class="fw-later" data-fw="later">Close</button>`,
          b => { b.querySelector('[data-fw="retry"]').onclick = famJoin; b.querySelector('[data-fw="later"]').onclick = famClose; });
      }
      g = data;
    }
    Store.set('joinCode', ''); try { localStorage.removeItem('sl-joinInfo'); } catch (e) { }
    await Cloud.loadMe(); await Cloud.loadGroups(); await Cloud.loadFeed();
    Fam.g = S.groups.find(x => x.id === g.id) || g;
    Fam.info = { ...Fam.info, g: Fam.g.name, e: Fam.g.emoji || Fam.info.e, c: Fam.g.color || Fam.info.c };
    S.scope = Fam.g.id; Store.set('scope', Fam.g.id); setView('feed');
    const me = S.me || {}; if (!me.name || (me.placeholder && me.name === me.handle)) famName(); else famEasy();
  }
  function famName() {
    famSwap(`${famBadge()}<h2>What should the family call you?</h2><p class="fw-sub">Family will see this name on your photos and notes.</p>
      <form class="pform"><input name="name" maxlength="40" placeholder="Grandma Betty" autocomplete="name" autocapitalize="words" aria-label="Your name" required><button class="btn primary xl">Save my name</button></form><button class="fw-later" data-fw="skip">Skip for now</button>`, b => {
      const f = b.querySelector('form'); setTimeout(() => f.name.focus(), 350);
      f.onsubmit = async e => {
        e.preventDefault(); const n = f.name.value.trim(); if (!n) return; const bt = f.querySelector('button'); bt.disabled = true; bt.textContent = 'Saving…';
        const { error } = await Cloud.sb.from('profiles').update({ name: n }).eq('id', Cloud.user.id);
        if (error) { bt.disabled = false; bt.textContent = 'Save my name'; return showToast('Could not save. Try again.'); }
        await Cloud.loadMe(); await Cloud.loadMembers(); await Cloud.loadFeed(); famEasy();
      };
      b.querySelector('[data-fw="skip"]').onclick = famEasy;
    });
  }
  function famEasy() {
    famSwap(`<h2>Bigger words and buttons?</h2><p class="fw-sub">Pick the size that's easiest to read. You can change it any time under More.</p>
      <div class="fw-easy"><button data-easy="0" aria-pressed="${!Easy.on}"><span class="aa">Aa</span><b>Regular</b></button><button data-easy="1" aria-pressed="${Easy.on}"><span class="aa lg">Aa</span><b>Bigger</b></button></div>
      <button class="btn primary xl" data-fw="next">Continue</button>`, b => {
      b.querySelectorAll('[data-easy]').forEach(x => x.onclick = () => { Easy.set(x.dataset.easy === '1'); b.querySelectorAll('[data-easy]').forEach(y => y.setAttribute('aria-pressed', y === x)); bump(x); });
      b.querySelector('[data-fw="next"]').onclick = famDone;
    });
  }
  function famDone() {
    const g = Fam.g || {};
    famSwap(`<div class="fw-confetti" aria-hidden="true">${Array.from({ length: 16 }, (_, k) => `<i style="--k:${k}"></i>`).join('')}</div>${famBadge()}<h2>Welcome to the family!</h2>
      <ul class="fw-tips"><li><span class="fi">${svg('grid', 'sm')}</span><span><b>Tap any photo</b> to see it bigger, like it, or write a note.</span></li><li><span class="fi">${svg('camera', 'sm')}</span><span><b>Add a photo</b> to share one with ${esc(g.name || 'the family')}.</span></li><li><span class="fi">${svg('pen', 'sm')}</span><span><b>Write something</b> to share a quick note. No photo needed.</span></li></ul>
      <button class="btn primary xl" data-fw="go">See the family photos</button>`, b => { b.querySelector('[data-fw="go"]').onclick = famClose; });
  }
  function famClose() {
    const v = $('#famView'); if (!v || v.hidden) return; v.classList.add('out');
    setTimeout(() => { v.hidden = true; v.innerHTML = ''; v.classList.remove('out'); }, 320);
    if (S.view === 'feed') renderFeed();
  }

  /* ---------- install as an app (home screen, full screen, works offline for the shell) ---------- */
  let installEvt = null;
  const inApp = () => /SmokiesLiveApp/.test(navigator.userAgent) || !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); // the Android/iPhone app
  const standalone = () => inApp() || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function installRow() { return standalone() ? '' : `<button class="install" data-install>${svg('phone')}<div><b>Get the app</b><span>Add Smokies Live to your home screen. It opens full screen like any app.</span></div></button>`; }
  async function install() {
    if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; if (r.outcome === 'accepted') showToast('Installing Smokies Live'); return; }
    sheet(`<h4>Add to your home screen</h4><ol class="steps">${isIOS() ? `<li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (the square with an arrow).</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>` : `<li>Open the browser menu (<b>⋮</b>).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Confirm, then open Smokies Live from your home screen.</li>`}</ol><button class="btn primary" data-x>Got it</button>`);
  }
  function registerSW() {
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
    if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude|anthropic|usercontent/.test(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.smokiesUpdate) updateNote(); });
  }

  function updateNote() { // a newer Smokies Live was just saved on this phone: one tap opens it
    if ($('#updNote')) return;
    const b = document.createElement('button'); b.id = 'updNote'; b.type = 'button';
    b.innerHTML = `<span class="ic">✨</span><span><b>Update ready</b><small>Tap to refresh</small></span>`;
    b.onclick = () => { b.classList.add('go'); setTimeout(() => location.reload(), 180); };
    document.body.appendChild(b);
  }
  /* ---------- start ---------- */
  async function init() {
    Easy.load();
    await loadLocal(); S.scope = await Store.get('scope', 'public'); S.wall = await Store.get('wall', true);
    shell(); registerSW(); Vid.init();
    // the app opens on the feed; the map is one tap away (and finishes loading behind it)
    setView('feed');
    if (standalone()) document.body.classList.add('app');
    drawUserPins();
    cloudReady = Cloud.init().then(() => { if (Cloud.on) { refresh(); pendingJoin(); Inbox.load().then(() => Inbox.listen()); } });
    document.addEventListener('click', e => { const b = e.target.closest('[data-dm]'); if (b) { e.preventDefault(); openMessages(); } const f = e.target.closest('[data-friends]'); if (f) { e.preventDefault(); openPeople(); } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && signedIn()) Inbox.load(); });
    window.addEventListener('hashchange', () => { // a tapped phone notification lands here while the app is open
      const x = decodeURIComponent(location.hash || '');
      if (x.startsWith('#dm=')) openMessages(x.slice(4));
      else if (x.startsWith('#post=')) openPost(x.slice(6));
      else if (x === '#friends') openPeople();
      else if (x.startsWith('#u=')) openUser(x.slice(3));
      else if (x === '#activity') setView('activity');
      else if (x === '#today' || x === '#feed') setView(x.slice(1));
      else return;
      history.replaceState(null, '', location.pathname + location.search);
    });
    // the place index is big; fetch it once, after the map has settled
    setTimeout(() => placesReady().then(j => { window.__placeIndex = j.filter(p => p[4] === 1 || p[4] === 0 || /park|trail|waterfall|historic|campground|attraction|amusement/.test(p[3])); }), 8000);
    // new activity dot once feeds arrive
    setInterval(() => { const L = Live.st; const latest = Math.max(0, ...L.news.map(n => +new Date(n.published || 0)), ...L.alerts.filter(alertHere).map(a => +new Date(a.sent || 0))); $('#tabbar .dot').hidden = !(latest > (S.seen || 0) || Inbox.unread()) || S.view === 'feed'; if (S.view === 'feed' && document.querySelector('#feed [data-wait]')) renderFeed(); }, 5000); // only while the feed still says Loading; never redraw a wall or a filter that is simply short
    const h = decodeURIComponent(location.hash || '');
    if (h.startsWith('#post=')) setTimeout(() => openPost(decodeURIComponent(h.slice(6))), 4000);
    if (h === '#feed') setView('feed');
    if (h === '#today') setTimeout(() => setView('today'), 1200);
    if (h === '#activity') setTimeout(() => setView('activity'), 1500);
    if (h.startsWith('#dm=')) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => openMessages(h.slice(4)), 3500); }
    if (h === '#report') setTimeout(() => openCreate('report'), 1500);
    if (h === '#friends' || h.startsWith('#u=')) { history.replaceState(null, '', location.pathname + location.search); cloudReady.then(() => setTimeout(() => h === '#friends' ? openPeople() : openUser(h.slice(3)), 600)); }
    document.addEventListener('visibilitychange', async () => { // phones pause the live connection in the background; catch up on return
      if (document.hidden || !Cloud.on || Cloud.newsOff) return;
      const before = new Set(S.news.map(n => n.id)); await Cloud.loadNews();
      S.news.filter(n => !before.has(n.id)).forEach(n => S.freshNews.add(n.id));
      if (S.view === 'feed' && $('#socialView').scrollTop < 120) renderFeed();
    });
    if (h.startsWith('#join=')) { // an invite link: a big, plain welcome instead of the usual first-time questions
      const code = h.slice(6).replace(/[^A-Za-z0-9]/g, '').toUpperCase(), info = Fam.parse() || {};
      Store.set('joinCode', code); try { localStorage.setItem('sl-joinInfo', JSON.stringify(info)); localStorage.setItem('sl-whoSkip', '1'); } catch (e) { }
      history.replaceState(null, '', location.pathname + (info.g ? '' : location.search));
      setTimeout(() => famOpen(code, info, false), 400);
    }
    setInterval(() => { if (S.view !== 'map' || !document.hidden) drawUserPins(); }, 5 * 60e3); // reports expire on their own
  }
  return { sheet, closeSheet, openSignIn: needSignIn, init, S, setScope, openGroups, Easy, Friends, openPeople, openUser, famOpen, setView, openCreate, openStoryMaker, Store, Cloud, pickPlace, searchPlaces, placesReady, refresh, newStory, openMessages, messageUser, Inbox, Vid, drawUserPins, install, standalone, inApp,
    kit: { feedItems: () => feedCache, S, privGroups, Cloud, remoteItem, expandItem, avatar, ago, signedIn, needSignIn, openComments, showOnMap, openCreate, ready: () => cloudReady, card, onFeedClick, rich, esc, svg, quoteBox, findPeople, Friends, bump, closeSheet, sheet, openUser, authorOf, newsItems, openArticle } };
})();
