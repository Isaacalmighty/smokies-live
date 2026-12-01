/* =====================================================================
   FOR YOU: the Feed picks people's posts for each person.
   - The picking happens on the server (supabase/32_for_you_2.sql), as you,
     through the same privacy rules as everything else, so a family group or
     friends-only post can never reach someone who couldn't already see it.
   - It looks at: new posts, your friends, people you often like, hashtags you
     like / comment on / repost / watch / use, what you picked under "What are
     you into?", near your home town, and what lots of different people like.
   - Weather warnings and "happening now" reports are never ranked: the feed
     keeps them at the very top.
   - Phone stays cool: one small request every few minutes, no loops, and the
     last answer is kept so the feed opens instantly in the right order.
   - The feed never reshuffles under your thumb: a new order only shows when
     you're at the top.
   Reaches the app through window.Social.kit.
   ===================================================================== */
const ForYou = (() => {
  'use strict';
  const K = () => window.Social && Social.kit;
  const sb = () => K() && K().Cloud.sb;
  const me = () => K() && K().Cloud.user;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = (k, c) => K().svg(k, c);
  const toast = m => (window.showToast ? showToast(m) : console.info(m));
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem('sl-fy-' + k)); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem('sl-fy-' + k, JSON.stringify(v)); } catch (e) { } };
  const EVERY = 3 * 60 * 1000, OPENED = Date.now();

  // things people can say they're into (each is a hashtag the server matches)
  const PICKS = [['wildlife', '🦌', 'Wildlife'], ['bears', '🐻', 'Bears'], ['waterfalls', '💦', 'Waterfalls'], ['hiking', '🥾', 'Hiking'], ['trail', '🌲', 'Trails'],
    ['view', '🏔️', 'Views'], ['sunrise', '🌅', 'Sunrise'], ['fallcolor', '🍁', 'Fall color'], ['food', '🍽️', 'Food'], ['event', '🎉', 'Events'], ['music', '🎶', 'Music'],
    ['fishing', '🎣', 'Fishing'], ['camping', '🏕️', 'Camping'], ['pets', '🐕', 'Pets'], ['weather', '⛅', 'Weather'], ['traffic', '🚗', 'Traffic'], ['photography', '📷', 'Photos']];

  const F = {
    rank: new Map(get('rank', [])), // post id -> [score, why]; kept from last time so the feed opens in order
    at: 0, busy: null, off: false, extra: [],
    picks: get('picks', []), less: new Set(get('less', [])),
    seen: get('seen', {}), // post id -> when it was on your screen (previous visits sink a little)
  };

  /* ---------- asking the server ---------- */
  async function load(force) {
    const k = K(); if (!k || !k.Cloud.on || !sb() || F.off) return;
    if (F.busy) return F.busy;
    if (!force && Date.now() - F.at < EVERY) return;
    F.at = Date.now();
    F.busy = (async () => {
      const h = (window.Live && Live.home && Live.home()) || null;
      const round = x => x == null ? null : Math.round(x * 100) / 100; // about 1 km: the server doesn't need your exact spot
      const { data, error } = await sb().rpc('for_you', { near_lng: h ? round(h.lng) : null, near_lat: h ? round(h.lat) : null, lim: 80, picks: F.picks });
      if (error) { if (/for_you|function|schema|does not exist/i.test(error.message || '')) F.off = true; return; } // not set up yet: newest first, like before
      const before = [...F.rank.keys()].slice(0, 8).join();
      F.rank = new Map((data || []).map(r => ['s' + r.id, [r.score, r.why]]));
      put('rank', [...F.rank].slice(0, 100));
      // picked posts older than the 150 newest the app already has: read them through the normal privacy rules
      const have = new Set([...(k.S.remote || []).map(r => r.id), ...F.extra.map(r => r.id)]);
      const need = (data || []).map(r => r.id).filter(id => !have.has(id)).slice(0, 40);
      if (need.length) {
        const { data: rows } = await sb().from('post_feed').select('*').in('id', need);
        F.extra = [...F.extra, ...(rows || [])].slice(-80);
        if (rows && rows.length && k.Cloud.signPhotos) await k.Cloud.signPhotos(rows).catch(() => {});
      }
      if ([...F.rank.keys()].slice(0, 8).join() !== before || need.length) redraw();
    })().finally(() => { F.busy = null; });
    return F.busy;
  }
  function redraw() { // only when you're at the top of the For You feed, so nothing jumps while you read
    const k = K(), v = $('#socialView');
    if (!k || k.S.view !== 'feed' || k.S.filter !== 'all' || k.S.scope !== 'public' || (v && v.scrollTop > 160)) { F.dirty = true; return; }
    F.dirty = false; window.Social && Social.refresh && Social.refresh();
  }

  /* ---------- putting people's posts in order ---------- */
  function order(list) {
    const out = list.filter(p => !F.less.has(p.id));
    if (!F.rank.size) return out;
    const old = id => F.seen[id] && F.seen[id] < OPENED - 30 * 60 * 1000; // seen on an earlier visit
    const val = p => { const r = F.rank.get(p.id); return r ? r[0] - (old(p.id) ? 2 : 0) : null; };
    const ranked = out.filter(p => val(p) != null).sort((a, b) => val(b) - val(a));
    const rest = out.filter(p => val(p) == null); // your own posts on this phone, reposts, very new posts: newest first, after
    // a post written in the last few minutes that the server hasn't seen yet goes first
    const fresh = rest.filter(p => Date.now() - new Date(p.t || 0) < 10 * 60 * 1000);
    return [...fresh, ...ranked, ...rest.filter(p => !fresh.includes(p))];
  }
  const rows = () => F.extra;

  /* ---------- "why am I seeing this?" ---------- */
  function reason(p) {
    const r = F.rank.get(p.id); if (!r) return null; const w = r[1] || '';
    if (w.startsWith('tag:')) return { k: 'tag', t: w.slice(4), text: `Because you like #${w.slice(4)}` };
    if (w === 'friend_rp') return { k: 'friend_rp', text: 'A friend reposted this' };
    if (w === 'pal') return { k: 'pal', text: `You often like @${p.a.h}'s posts` };
    if (w === 'near') { const h = window.Live && Live.home && Live.home(); return { k: 'near', text: `Near ${h && h.n ? h.n : 'you'}` }; }
    if (w === 'popular') return { k: 'popular', text: 'Popular in the Smokies' };
    if (w === 'friend') return { k: 'friend', text: 'From your friend', quiet: true };
    if (w === 'mine') return { k: 'mine', text: 'Your post', quiet: true };
    return { k: 'new', text: 'New in the Smokies', quiet: true };
  }
  function line(p) { // the little line above a post in For You
    const k = K(); if (!k || k.S.filter !== 'all' || k.S.scope !== 'public' || p.via) return '';
    const r = reason(p); if (!r || r.quiet) return '';
    return `<button class="fy-why" data-fy="why">${svg('spark', 'xs')}<span>${esc(r.text)}</span></button>`;
  }
  function explain(p) {
    const k = K(), r = reason(p) || { text: 'New in the Smokies' }, canLess = !p.mine;
    k.sheet(`<div class="fy-sheet"><span class="fy-orb">${svg('spark')}</span><h4>Why you're seeing this</h4><p class="fy-big">${esc(r.text)}</p>
      <p class="fy-how">For You puts posts in order for you: new posts, your friends, people you often like, hashtags you like or pick, near ${esc(((window.Live && Live.home && Live.home()) || {}).n || 'your town')}, and what lots of different people like. Weather warnings always stay on top. Nobody can pay or spam their way in, and private posts only ever reach the people they were shared with.</p>
      ${canLess ? `<button class="fy-act" data-s="less">${svg('eyeoff')}<span><b>Show me less like this</b><small>Hides this post and moves similar ones down</small></span></button>` : ''}
      <button class="fy-act" data-s="picks">${svg('spark')}<span><b>Change what I'm into</b><small>${F.picks.length ? F.picks.map(t => '#' + esc(t)).slice(0, 5).join(' ') : 'Pick a few things you like'}</small></span></button>
      <button class="tr-cancel" data-x>Close</button></div>`, sh => {
      sh.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { k.closeSheet(); if (b.dataset.s === 'less') setTimeout(() => less(p), 260); else setTimeout(openPicks, 260); });
    });
  }

  /* ---------- "show me less like this" ---------- */
  async function less(p, undo) {
    const el = document.querySelector(`#feed .post[data-id="${CSS.escape(p.id)}"]`);
    if (undo) {
      F.less.delete(p.id); put('less', [...F.less].slice(-300));
      if (me() && p.ref && p.ref.sid) sb().from('feed_signals').delete().eq('user_id', me().id).eq('post_id', p.ref.sid).eq('kind', 'less').then(() => {});
      return;
    }
    F.less.add(p.id); put('less', [...F.less].slice(-300));
    if (me() && p.ref && p.ref.sid) sb().from('feed_signals').insert({ post_id: p.ref.sid, kind: 'less' }).then(() => { F.at = 0; });
    if (!el) return toast("Got it. You'll see fewer posts like this.");
    const html = el.outerHTML, h = el.offsetHeight;
    const bar = document.createElement('div'); bar.className = 'fy-gone'; bar.innerHTML = `${svg('check', 'sm')}<span>Got it. Fewer posts like this.</span><button>Undo</button>`;
    const swap = () => { el.replaceWith(bar); if (!calm() && bar.animate) bar.animate([{ height: h + 'px', opacity: 0 }, { height: bar.offsetHeight + 'px', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
    // anticipation (a small dip), then the card folds away
    if (!calm() && el.animate) el.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.015)', opacity: 1, offset: .18 }, { transform: 'scale(.94) translateY(6px)', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.4,0,.6,1)' }).onfinish = swap;
    else swap();
    bar.querySelector('button').onclick = () => { less(p, true); const t = document.createElement('div'); t.innerHTML = html; const back = t.firstElementChild; back.style.animationDelay = '0ms'; bar.replaceWith(back); };
  }

  /* ---------- "What are you into?" ---------- */
  const pickChips = (sel, few) => {
    const extra = ((window.Buzz && Buzz.tags && Buzz.tags()) || []).map(t => t.tag || t).filter(t => t && !PICKS.some(p => p[0] === t)).slice(0, 4).map(t => [t, '#', '#' + t]);
    const all = [...PICKS, ...extra];
    return all.map(([t, e, l], i) => `<button class="fy-chip${few && i >= few ? ' later' : ''}" data-pick="${esc(t)}" aria-pressed="${sel.includes(t)}"><span>${esc(e)}</span>${esc(l)}</button>`).join('')
      + (few && all.length > few ? `<button class="fy-chip fy-more" data-fymore>More ${svg('more', 'xs')}</button>` : '');
  };
  function card() { // a one-time card near the top of For You
    const k = K(); if (!k || get('done', false) || k.S.filter !== 'all' || k.S.scope !== 'public') return '';
    return `<section class="fy-card" id="fyCard"><div class="fy-ch"><span class="fy-orb">${svg('spark')}</span><div><b>What are you into?</b><small>Tap a few. Your feed starts picking posts for you right away.</small></div></div>
      <div class="fy-chips">${pickChips(F.picks, 8)}</div><div class="fy-cf"><button class="fy-skip" data-fyc="skip">Not now</button><button class="fy-go" data-fyc="go" disabled>Show me</button></div></section>`;
  }
  function wireCard(root) {
    const c = root.querySelector('#fyCard'); if (!c || c.dataset.w) return; c.dataset.w = 1;
    const sel = new Set(F.picks), go = c.querySelector('[data-fyc="go"]'); go.disabled = !sel.size;
    c.addEventListener('click', e => {
      if (e.target.closest('[data-fymore]')) { c.classList.add('open'); e.target.closest('[data-fymore]').remove(); return; }
      const b = e.target.closest('[data-pick]');
      if (b) { const t = b.dataset.pick, on = !sel.has(t); on ? sel.add(t) : sel.delete(t); b.setAttribute('aria-pressed', on); pop(b); go.disabled = !sel.size; return; }
      const a = e.target.closest('[data-fyc]'); if (!a) return;
      put('done', true);
      if (a.dataset.fyc === 'go') { F.picks = [...sel].slice(0, 12); put('picks', F.picks); toast('Your feed is picking posts for you'); load(true); }
      fold(c);
    });
  }
  function openPicks() {
    const k = K(), sel = new Set(F.picks);
    k.sheet(`<div class="fy-sheet"><h4>What are you into?</h4><p class="fy-how">Your feed shows more of these. It also learns from what you like, comment on, repost and watch.</p><div class="fy-chips">${pickChips(F.picks)}</div><button class="fy-go wide" data-s="save">Save</button><button class="tr-cancel" data-x>Cancel</button></div>`, sh => {
      sh.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { const t = b.dataset.pick, on = !sel.has(t); on ? sel.add(t) : sel.delete(t); b.setAttribute('aria-pressed', on); pop(b); });
      sh.querySelector('[data-s="save"]').onclick = () => { F.picks = [...sel].slice(0, 12); put('picks', F.picks); put('done', true); k.closeSheet(); toast('Saved. Your feed is updating.'); F.dirty = true; load(true); };
    });
  }
  const pop = b => { if (calm() || !b.animate) return; b.animate([{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: .3 }, { transform: 'scale(1.08)', offset: .7 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' }); };
  const fold = c => { if (calm() || !c.animate) return c.remove(); const h = c.offsetHeight; c.animate([{ height: h + 'px', opacity: 1, transform: 'none' }, { height: h + 'px', opacity: 0, transform: 'translateY(-8px) scale(.98)', offset: .45 }, { height: '0px', opacity: 0, marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 420, easing: 'cubic-bezier(.4,0,.2,1)' }).onfinish = () => c.remove(); };

  /* ---------- quiet signals: what you've scrolled past, what you watched ---------- */
  let seenIO = null, seenT = 0;
  function watch(root) {
    if (!root || !('IntersectionObserver' in window)) return;
    if (!seenIO) seenIO = new IntersectionObserver(es => es.forEach(e => {
      const id = e.target.dataset.id; if (!id || F.seen[id]) return;
      if (e.isIntersecting) e.target._fyT = setTimeout(() => { F.seen[id] = Date.now(); clearTimeout(seenT); seenT = setTimeout(saveSeen, 4000); }, 1200);
      else clearTimeout(e.target._fyT);
    }), { threshold: 0.6 });
    root.querySelectorAll('.post[data-id^="s"]:not([data-fyw])').forEach(el => { el.dataset.fyw = 1; seenIO.observe(el); });
    wireCard(root);
  }
  function saveSeen() { const e = Object.entries(F.seen).sort((a, b) => b[1] - a[1]).slice(0, 400); F.seen = Object.fromEntries(e); put('seen', F.seen); }
  const watched = new Set(get('watched', []));
  document.addEventListener('playing', e => { // a video you kept watching for 6 seconds is a hint you like that kind of thing
    const v = e.target; if (!(v instanceof HTMLVideoElement) || v._fyT) return;
    v._fyT = setTimeout(() => {
      v._fyT = 0; if (v.paused || !me()) return;
      const post = v.closest('.post[data-id^="s"]'), reel = v.closest('[data-sid]');
      const sid = reel ? reel.dataset.sid : post ? post.dataset.id.slice(1) : null;
      if (!sid || !/^[0-9a-f-]{36}$/.test(sid) || watched.has(sid)) return;
      watched.add(sid); put('watched', [...watched].slice(-300));
      sb().from('feed_signals').insert({ post_id: sid, kind: 'watched' }).then(() => {});
    }, 6000);
  }, true);
  document.addEventListener('pause', e => { const v = e.target; if (v instanceof HTMLVideoElement && v._fyT) { clearTimeout(v._fyT); v._fyT = 0; } }, true);

  // clicks on the little "why" line
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-fy="why"]'); if (!b) return;
    const el = b.closest('.post'), k = K(); if (!el || !k) return;
    const p = (k.feedItems ? k.feedItems() : []).find(x => x.id === el.dataset.id); if (p) explain(p);
  });
  // back at the top of the feed: show the newer order if one came in while you were reading
  let scrollT = 0;
  document.addEventListener('scroll', e => { if (!F.dirty || e.target.id !== 'socialView') return; clearTimeout(scrollT); scrollT = setTimeout(() => { if (e.target.scrollTop < 40) redraw(); }, 500); }, { capture: true, passive: true });

  return { load, order, rows, line, explain, less, card, watch, openPicks, reason, off: () => F.off };
})();
window.ForYou = ForYou;
