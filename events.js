/* Smokies Live events calendar: what's on around the Smokies, with "I'm going".
   Events come from the town calendars, the park service and neighbors' posts (the same ones as the map pins).
   "I'm going" saves to your account (Supabase table event_going, update 16); everyone sees how many are going,
   and you see the names of your friends and family who are. Before you sign in, or before update 16 is run,
   your picks stay on this phone and move to your account once it can take them.
   Opens from Today, More, a map event card, or a link ending #events or #event=<id>. */
(() => {
  const TZ = 'America/New_York', SITE = 'https://smokieslive.tech/';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sl-ev-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sl-ev-' + k, JSON.stringify(v)); } catch (e) { } },
  };
  const E = { going: store.get('going', {}), info: {}, tab: 'weekend', day: null, open: false, cloudOff: false, src: null, list: [], infoT: 0, synced: null };

  /* ---------- dates (all in Smokies time) ---------- */
  const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const today = () => ymd(new Date());
  const D = s => new Date(s + 'T12:00:00Z'); // a calendar day, safe from time zones
  const add = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = s => D(s).getUTCDay();
  const fmt = (s, o) => D(s).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
  const span = (a, b) => Math.round((D(b) - D(a)) / 864e5);
  function dayLabel(s) { const t = today(); if (s === t) return 'Today'; if (s === add(t, 1)) return 'Tomorrow'; return fmt(s, { weekday: 'long', month: 'short', day: 'numeric' }); }
  function weekend() { // Friday to Sunday: this one if it's here, else the next
    const t = today(), w = dow(t);
    if (w === 0) return [t, t];
    if (w >= 5) return [t, add(t, 7 - w)];
    return [add(t, 5 - w), add(t, 7 - w)];
  }
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function titleDate(title, published) { // "Christmas at the Courthouse is Dec. 3" → 2026-12-03
    const m = String(title).match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s*(20\d\d))?/i); if (!m) return null;
    const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1, base = published ? new Date(published) : new Date();
    const y = m[3] ? +m[3] : base.getFullYear() + (mo < base.getMonth() ? 1 : 0);
    const s = `${y}-${String(mo).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}`; return isNaN(D(s)) ? null : s;
  }
  function timeOf(text) {
    const m = String(text || '').match(/\b(\d{1,2})(?::(\d\d))?\s*(a\.?m\.?|p\.?m\.?)/i); if (!m || +m[1] < 1 || +m[1] > 12) return null;
    return `${+m[1]}:${m[2] || '00'} ${m[3][0].toLowerCase() === 'a' ? 'AM' : 'PM'}`;
  }
  const shortTime = t => t ? t.replace(':00 ', ' ').replace(' AM', ' am').replace(' PM', ' pm') : '';

  /* ---------- what kind of event, for the little picture on each one ---------- */
  const KINDS = [
    ['parade', '🎉', /parade/i], ['xmas', '🎄', /christmas|holiday|santa|winter magic|winterfest|festival of trees|lights|nativity|carol/i],
    ['music', '🎵', /concert|music|band|bluegrass|gospel|singing|symphony|choir/i], ['market', '🛍️', /market|craft|vendor|bazaar|shop with/i],
    ['sports', '🏈', /football|basketball|tournament|game\b|races?\b|5k|run\b|soccer|baseball|softball|wrestling|cheer|bass/i],
    ['church', '⛪', /church|worship|chapel|baptist|methodist|revival|ministr/i], ['park', '🌲', /ranger|hike|park service|farm|homestead|cades cove|oconaluftee|history/i],
    ['food', '🍽️', /dinner|supper|food|cook|cheesecake|pancake|chili|bbq|barbecue|tasting|luncheon|banquet/i], ['meet', '🏢', /conference|convention|attendance|meeting|summit|expo/i],
  ];
  const kindOf = txt => (KINDS.find(k => k[2].test(txt)) || ['fun', '🎪'])[0];
  const icon = k => (KINDS.find(x => x[0] === k) || ['fun', '🎪'])[1];

  /* ---------- one tidy list from the feeds and from neighbors' posts ---------- */
  function build() {
    const L = window.Live && Live.st, feed = (L && L.events) || [];
    let posts = []; try { posts = window.Locals ? Locals.itemsOf('E') : []; } catch (e) { }
    const key = feed.length + ':' + (feed[0] && feed[0].id) + ':' + posts.length + ':' + today();
    if (key === E.src) return E.list; E.src = key;
    const out = [], seen = new Set(), t = today();
    feed.forEach(e => {
      if (!e || !e.title) return;
      let a = e.start ? String(e.start).slice(0, 10) : null, b = e.end ? String(e.end).slice(0, 10) : null;
      const m = (e.summary || '').match(/(\d\d)\/(\d\d)\/(\d{4})\s+to\s+(\d\d)\/(\d\d)\/(\d{4})/);
      if (!a && m) { a = `${m[3]}-${m[1]}-${m[2]}`; b = `${m[6]}-${m[4]}-${m[5]}`; }
      if (!a) { // a news story about an event: only with a date in its headline, and never crime or roundups
        if (!/festival|parade|concert|fair\b|market|craft show|celebration|tournament|fireworks|lighting|christmas at|winterfest|homecoming|\bshow\b|santa/i.test(e.title) || /shoot|dead|killed|crash|arrest|missing|police|sheriff|podcast|guide|where to|award|advisory|closure|closed/i.test(e.title)) return;
        a = titleDate(e.title, e.published);
      }
      if (!a || !/^\d{4}-\d\d-\d\d$/.test(a)) return;
      if (!b || b < a) b = a;
      if (b < t) return;
      const dates = Array.isArray(e.dates) && e.dates.length > 1 ? e.dates.filter(x => x >= t) : null;
      const sum = String(e.summary || '').replace(/^\d\d\/\d\d\/\d{4}\s+to\s+\d\d\/\d\d\/\d{4}\s*-\s*/, '').replace(/\s+/g, ' ').trim();
      const crowd = (sum.match(/Estimated Attendance:\s*([\d,]+)/i) || [])[1];
      const id = String(e.id || e.title.toLowerCase().replace(/\W+/g, '').slice(0, 40)).slice(0, 80);
      if (seen.has(id)) return; seen.add(id);
      out.push({ id, title: e.title, sum: crowd && sum.length < 40 ? '' : sum, a, b, dates, time: e.time || (e.times && e.times[0] && timeOf(e.times[0].timestart)) || timeOf(e.title + ' ' + sum),
        place: e.place || null, src: /^(Gatlinburg|Pigeon Forge|Sevierville)$/.test(e.source || '') ? e.source + ' events calendar' : e.source || '', link: e.link || '', img: e.img || null, crowd: crowd ? +crowd.replace(/,/g, '') : 0, kind: kindOf(e.title + ' ' + sum) });
    });
    posts.forEach(p => {
      if (!p.on) return; const a = ymd(p.on); if (a < t) return;
      const id = ('post-' + p.id).slice(0, 80); if (seen.has(id)) return; seen.add(id);
      const txt = String(p.text || '').trim();
      out.push({ id, title: txt.split(/[.!\n]/)[0].slice(0, 90) || p.def[0], sum: txt, a, b: a, dates: null, time: timeOf(txt), place: p.lng != null ? { name: p.name || '', lng: p.lng, lat: p.lat } : null,
        src: p.who ? 'Posted by ' + p.who : 'Posted by a neighbor', link: '', img: p.img || null, crowd: 0, kind: p.cat === 'church' ? 'church' : p.cat === 'sports' || p.cat === 'score' ? 'sports' : kindOf(txt), neighbor: true });
    });
    out.sort((x, y) => x.a.localeCompare(y.a) || (x.time ? 0 : 1) - (y.time ? 0 : 1));
    E.list = out; return out;
  }
  const byId = id => build().find(e => e.id === id) || (E.going[id] && { id, title: E.going[id].title, a: E.going[id].starts || today(), b: E.going[id].starts || today(), place: E.going[id].place ? { name: E.going[id].place } : null, link: E.going[id].link || '', src: '', sum: '', kind: 'fun', gone: true });
  const ongoing = e => !e.dates && span(e.a, e.b) > 4;
  const on = (e, s) => e.dates ? e.dates.includes(s) : e.a <= s && s <= e.b;
  const nextDay = (e, from) => { if (e.dates) return e.dates.find(x => x >= from) || null; return e.b < from ? null : (e.a > from ? e.a : from); };
  function whenText(e, long) {
    const t = today(), nd = nextDay(e, t) || e.a;
    if (ongoing(e)) return `Through ${fmt(e.b, { month: 'short', day: 'numeric' })}`;
    let s = e.a !== e.b && !e.dates ? `${fmt(e.a, { weekday: 'short' })} to ${fmt(e.b, { weekday: 'short', month: 'short', day: 'numeric' })}` : long ? dayLabel(nd) : '';
    if (e.dates && e.dates.length > 1) s = long ? `${dayLabel(nd)} · ${e.dates.length} dates` : `${e.dates.length} dates`;
    return [s, shortTime(e.time)].filter(Boolean).join(' · ');
  }

  /* ---------- who's going ---------- */
  const isGoing = id => !!E.going[id];
  const cloud = () => { const C = window.Social && Social.Cloud; return C && C.on && C.user && !E.cloudOff ? C : null; };
  const snap = e => ({ title: (e.title || '').slice(0, 200), starts: nextDay(e, today()) || e.a, place: e.place ? String(e.place.name || '').slice(0, 120) : null, link: (e.link || '').slice(0, 500) });
  async function loadInfo(ids, force) {
    const C = window.Social && Social.Cloud; if (!C || !C.on || E.cloudOff || !ids.length) return;
    if (!force && Date.now() - E.infoT < 45e3) return; E.infoT = Date.now();
    const { data, error } = await C.sb.rpc('event_people', { ids: ids.slice(0, 200) });
    if (error) { if (/event_people|function|schema cache/i.test(error.message || '')) E.cloudOff = true; return; }
    const got = {}; (data || []).forEach(r => { got[r.event_id] = { going: r.going, me: r.me, people: (r.people || []).filter(p => !C.user || p.id !== C.user.id) }; });
    ids.forEach(id => { E.info[id] = got[id] || { going: 0, me: false, people: [] }; });
    if (C.user) ids.forEach(id => { const me = E.info[id].me; if (me && !E.going[id]) { const e = byId(id); if (e) E.going[id] = snap(e); } });
    paint();
  }
  async function sync() { // your account's plans and this phone's plans become one list
    const C = cloud(); if (!C || E.synced === C.user.id) return; E.synced = C.user.id;
    const { data, error } = await C.sb.from('event_going').select('event_id,title,starts,place,link').eq('user_id', C.user.id);
    if (error) { if (/event_going|relation|schema cache/i.test(error.message || '')) E.cloudOff = true; return; }
    const server = new Set((data || []).map(r => r.event_id));
    const ups = Object.entries(E.going).filter(([id, v]) => !server.has(id) && v.local).map(([id, v]) => ({ event_id: id, user_id: C.user.id, title: v.title, starts: v.starts, place: v.place, link: v.link }));
    if (ups.length) await C.sb.from('event_going').upsert(ups, { onConflict: 'event_id,user_id', ignoreDuplicates: true });
    const next = {}; (data || []).forEach(r => { next[r.event_id] = { title: r.title, starts: r.starts, place: r.place, link: r.link }; });
    ups.forEach(u => { next[u.event_id] = { title: u.title, starts: u.starts, place: u.place, link: u.link }; });
    Object.entries(E.going).forEach(([id, v]) => { if (!next[id] && !v.local) return; if (!next[id]) next[id] = v; });
    E.going = next; store.set('going', E.going); E.infoT = 0; refreshInfo(); paint();
  }
  async function toggle(id, btn) {
    const e = byId(id); if (!e) return;
    const now = !isGoing(id), C = cloud();
    if (now) E.going[id] = { ...snap(e), local: !C }; else delete E.going[id];
    store.set('going', E.going);
    const inf = E.info[id] || (E.info[id] = { going: 0, me: false, people: [] });
    if (inf.me !== now) { inf.going = Math.max(0, inf.going + (now ? 1 : -1)); inf.me = now; }
    if (btn && now) pop(btn);
    try { navigator.vibrate && navigator.vibrate(now ? [12, 40, 18] : 10); } catch (x) { }
    paint();
    if (!C) {
      if (now && !store.get('toldSignIn', false)) { store.set('toldSignIn', true); say(window.Social && Social.Cloud && Social.Cloud.on && !Social.Cloud.user ? 'Saved on this phone. Sign in on Profile so friends and family can see you\'re going.' : 'Saved. You\'ll find it under My plans.'); }
      else if (now) say('You\'re going! It\'s under My plans.');
      return;
    }
    const r = now ? await C.sb.from('event_going').upsert({ event_id: id, user_id: C.user.id, ...snap(e) }, { onConflict: 'event_id,user_id', ignoreDuplicates: true })
      : await C.sb.from('event_going').delete().eq('event_id', id).eq('user_id', C.user.id);
    if (r.error) { if (/event_going|relation|schema cache/i.test(r.error.message || '')) { E.cloudOff = true; if (now) E.going[id].local = true; store.set('going', E.going); } else say('Couldn\'t save that. Check your connection.'); return; }
    if (now) say(e.neighbor || (E.info[id] && E.info[id].people.length) ? 'You\'re going!' : 'You\'re going! Friends and family will see it.');
  }
  function peopleLine(id, compact, noFaces) {
    const inf = E.info[id], me = isGoing(id); if (!inf && !me) return '';
    const ppl = (inf && inf.people) || [], total = Math.max(inf ? inf.going : 0, me ? 1 : 0), others = total - ppl.length - (me ? 1 : 0);
    if (!total) return '';
    const names = ppl.slice(0, 2).map(p => esc(String(p.name || 'Someone').split(' ')[0]));
    let txt;
    if (ppl.length) txt = `${me ? 'You, ' : ''}${names.join(me || ppl.length > 2 ? ', ' : ' and ')}${ppl.length > 2 ? ` and ${ppl.length - 2} more you know` : ''}${others > 0 ? ` + ${others} other${others > 1 ? 's' : ''}` : ''}`;
    else txt = me ? (others > 0 ? `You and ${others} other${others > 1 ? 's' : ''}` : 'You\'re going') : `${total} going`;
    const faces = noFaces ? '' : ppl.slice(0, 3).map((p, i) => face(p, i)).join('');
    return `<span class="evppl${ppl.length ? ' known' : ''}">${faces}${!faces && compact ? '<i class="evdot"></i>' : ''}<span>${txt}${ppl.length || me ? (total === 1 && me ? '' : ' going') : ''}</span></span>`;
  }
  function face(p, i) {
    const n = String(p.name || '?').trim(), init = esc((n[0] || '?').toUpperCase()), hue = [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
    return p.avatar ? `<img class="evface" src="${esc(p.avatar)}" alt="" style="--i:${i}" loading="lazy">` : `<b class="evface" style="--i:${i};--h:${hue}">${init}</b>`;
  }
  const goBtn = (id, big) => { const g = isGoing(id); return `<button class="evgo${big ? ' big' : ''}" data-evgo="${esc(id)}" aria-pressed="${g}"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="ck" d="M5 12.5l4.2 4.2L19 7"/><path class="pl" d="M12 5v14M5 12h14"/></svg><span>${g ? 'Going' : 'I\'m going'}</span></button>`; };

  /* ---------- the calendar page ---------- */
  function shell() {
    let v = $('#evView'); if (v) return v;
    v = document.createElement('div'); v.id = 'evView'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', 'Events'); v.hidden = true;
    v.innerHTML = `<header class="evtop"><button class="evback" data-evclose aria-label="Back">‹</button><div class="evtt"><b>Events</b><small>What's on around the Smokies</small></div><button class="evadd" data-evadd>＋ Add one</button></header>
      <div class="evtabs" role="tablist"></div><div class="evdays"></div><div class="evlist"></div><div class="evtoast" hidden></div>`;
    document.body.appendChild(v);
    v.addEventListener('click', onClick);
    return v;
  }
  const TABS = [['weekend', 'This weekend'], ['week', 'This week'], ['all', 'All'], ['mine', 'My plans']];
  function range() {
    const t = today();
    if (E.day) return [E.day, E.day];
    if (E.tab === 'weekend') return weekend();
    if (E.tab === 'week') return [t, add(t, 6)];
    return [t, add(t, 90)];
  }
  function visible() {
    const all = build(), [a, b] = range();
    if (E.tab === 'mine' && !E.day) {
      const ids = Object.keys(E.going), t = today();
      return ids.map(byId).filter(e => e && (nextDay(e, t) || (e.gone && e.a >= t))).sort((x, y) => (nextDay(x, t) || x.a).localeCompare(nextDay(y, t) || y.a));
    }
    return all.filter(e => { if (e.dates) return e.dates.some(d => d >= a && d <= b); return e.a <= b && e.b >= a; });
  }
  function render() {
    const v = shell(), t = today(), mine = Object.keys(E.going).filter(id => { const e = byId(id); return e && (nextDay(e, t) || e.gone); }).length;
    v.querySelector('.evtabs').innerHTML = TABS.map(([k, l]) => `<button role="tab" data-evtab="${k}" aria-selected="${!E.day && E.tab === k}">${l}${k === 'mine' && mine ? ` <i>${mine}</i>` : ''}</button>`).join('');
    const all = build();
    v.querySelector('.evdays').innerHTML = Array.from({ length: 14 }, (_, i) => {
      const s = add(t, i), n = all.filter(e => !ongoing(e) && on(e, s)).length, g = Object.keys(E.going).some(id => { const e = byId(id); return e && !ongoing(e) && on(e, s); });
      return `<button data-evday="${s}" aria-pressed="${E.day === s}" class="${dow(s) === 0 || dow(s) === 6 ? 'we' : ''}" style="--i:${i}"><small>${i === 0 ? 'Today' : fmt(s, { weekday: 'short' })}</small><b>${fmt(s, { day: 'numeric' })}</b><span class="dots">${n ? '<i></i>'.repeat(Math.min(n, 3)) : ''}${g ? '<i class="me"></i>' : ''}</span></button>`;
    }).join('');
    const list = visible(), [a, b] = range();
    let h = '';
    if (E.tab === 'mine' && !E.day) {
      h = list.length ? groupByDay(list, t, '9999') : `<div class="evempty"><span>🎟️</span><b>No plans yet</b><small>Tap “I'm going” on anything that looks fun. It shows up here, and your friends and family see you're going.</small><button class="evpill" data-evtab="weekend">See this weekend</button></div>`;
    } else {
      const single = list.filter(e => !ongoing(e)), long = list.filter(ongoing);
      h = single.length ? groupByDay(single, a, b) : `<div class="evempty"><span>🗓️</span><b>${E.day ? 'Nothing listed for ' + dayLabel(E.day) : 'Nothing listed yet'}</b><small>The town calendars fill in as the date gets closer. Know of something? Add it for your neighbors.</small><button class="evpill" data-evadd>＋ Add an event</button></div>`;
      if (long.length) h += `<div class="evsub">Going on all season</div><div class="evlong">${long.map((e, i) => `<button class="evl" data-evopen="${esc(e.id)}" style="--i:${i}"><span class="ic">${icon(e.kind)}</span><b>${esc(e.title)}</b><small>${esc(whenText(e))}${e.place ? ' · ' + esc(e.place.name) : ''}</small>${isGoing(e.id) ? '<i class="g">✓ Going</i>' : ''}</button>`).join('')}</div>`;
    }
    h += `<p class="evfine">From the Gatlinburg, Pigeon Forge and Sevierville calendars, the National Park Service, local news and your neighbors. Times can change, so check the event's page before you go.</p>`;
    v.querySelector('.evlist').innerHTML = h;
    refreshInfo();
  }
  function groupByDay(list, a, b) {
    const t = today(), groups = new Map();
    list.forEach(e => { const d = E.tab === 'mine' && !E.day ? (nextDay(e, t) || e.a) : (e.dates ? e.dates.find(x => x >= a && x <= b) : (e.a > a ? e.a : a)); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(e); });
    let i = 0;
    return [...groups.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([d, es]) => `<div class="evsub">${esc(dayLabel(d))}${d !== t && d !== add(t, 1) ? '' : `<span>${esc(fmt(d, { weekday: 'long', month: 'short', day: 'numeric' }))}</span>`}</div>${es.map(e => card(e, d, i++)).join('')}`).join('');
  }
  function card(e, d, i) {
    const w = whenText(e), where = e.place && e.place.name;
    return `<article class="evc k-${e.kind}${isGoing(e.id) ? ' going' : ''}" data-evopen="${esc(e.id)}" style="--i:${Math.min(i, 14)}">
      <div class="evd"><small>${esc(fmt(d, { weekday: 'short' }))}</small><b>${esc(fmt(d, { day: 'numeric' }))}</b><small>${esc(fmt(d, { month: 'short' }))}</small><span class="ic">${icon(e.kind)}</span></div>
      <div class="evt"><b>${esc(e.title)}</b><small>${[w, where].filter(Boolean).map(esc).join(' · ')}</small>${e.crowd ? `<small class="crowd">About ${e.crowd.toLocaleString()} people expected: plan for traffic</small>` : ''}
        <div class="evrow">${peopleLine(e.id, true) || `<span class="evsrc">${esc(e.src)}</span>`}${goBtn(e.id)}</div></div></article>`;
  }

  /* ---------- one event, up close ---------- */
  function detail(id) {
    const e = byId(id); if (!e) { say('That event has finished or moved.'); return; }
    E.sel = id; let s = $('#evSheet');
    if (!s) { s = document.createElement('div'); s.id = 'evSheet'; document.body.appendChild(s); s.addEventListener('click', onClick); }
    const ll = e.place && e.place.lng != null ? `${e.place.lat},${e.place.lng}` : null, nd = nextDay(e, today()) || e.a;
    const inf = E.info[id], ppl = (inf && inf.people) || [];
    s.innerHTML = `<div class="evscrim" data-evx></div><div class="evcard k-${e.kind}" role="dialog" aria-label="${esc(e.title)}"><div class="grab"></div>
      <button class="evx" data-evx aria-label="Close">✕</button>
      ${e.img ? `<div class="evimg"><img src="${esc(e.img)}" alt="" onerror="this.parentNode.remove()"></div>` : `<div class="evhero"><span>${icon(e.kind)}</span></div>`}
      <div class="evbody"><div class="evwhen">${esc(ongoing(e) ? `${fmt(e.a, { month: 'short', day: 'numeric' })} to ${fmt(e.b, { month: 'short', day: 'numeric' })}` : dayLabel(nd) + (nd !== today() && nd !== add(today(), 1) ? '' : ', ' + fmt(nd, { month: 'short', day: 'numeric' })))}${e.time ? ' · ' + esc(shortTime(e.time)) : ''}</div>
        <h3>${esc(e.title)}</h3>
        ${e.place && e.place.name ? `<div class="evwhere">📍 ${esc(e.place.name)}</div>` : ''}
        ${e.dates && e.dates.length > 1 ? `<div class="evdates">${e.dates.slice(0, 8).map(x => `<span>${esc(fmt(x, { weekday: 'short', month: 'short', day: 'numeric' }))}</span>`).join('')}${e.dates.length > 8 ? `<span>+${e.dates.length - 8} more</span>` : ''}</div>` : ''}
        ${e.crowd ? `<div class="evcrowd">🚗 About ${e.crowd.toLocaleString()} people expected. Leave early or take the back roads.</div>` : ''}
        ${goBtn(id, true)}
        <div class="evwho">${ppl.length ? `<div class="evfaces">${ppl.slice(0, 6).map((p, i) => face(p, i)).join('')}</div>` : ''}<span>${peopleLine(id, false, true) || (cloud() || (window.Social && Social.Cloud && Social.Cloud.user) ? 'Be the first of your friends and family to go.' : 'Sign in to see which friends and family are going.')}</span></div>
        ${e.sum ? `<p class="evsum">${esc(e.sum.slice(0, 700))}${e.sum.length > 700 ? '…' : ''}</p>` : ''}
        <div class="evacts">
          <button data-evcal="${esc(id)}"><span>🗓️</span>Add to my calendar</button>
          ${ll ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${ll}" target="_blank" rel="noopener"><span>🚗</span>Directions</a><button data-evmap="${esc(id)}"><span>🗺️</span>See on the map</button>` : ''}
          <button data-evshare="${esc(id)}"><span>📤</span>Send to someone</button>
          ${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener"><span>🔗</span>Event page</a>` : ''}
        </div>
        <p class="evfine">${esc(e.src || '')}${e.place && e.place.kind !== 'nps' && !e.neighbor ? ' · Location matched from the place names, so it can be approximate.' : ''}</p></div></div>`;
    s.hidden = false; s.classList.remove('out'); document.body.classList.add('ev-sheet');
    if (location.hash !== '#event=' + id) history.pushState({ ev: 2 }, '', '#event=' + encodeURIComponent(id));
    loadInfo([id], true);
  }
  function closeDetail(fromPop) {
    const s = $('#evSheet'); if (!s || s.hidden) return; E.sel = null;
    s.classList.add('out'); document.body.classList.remove('ev-sheet'); setTimeout(() => { if (s.classList.contains('out')) s.hidden = true; }, 260);
    if (!fromPop && history.state && history.state.ev === 2) history.back();
  }
  function open(tab) {
    const v = shell(); if (tab) { E.tab = tab; E.day = null; }
    if (!E.open) { E.open = true; v.hidden = false; v.classList.remove('out'); document.body.classList.add('ev-open'); if (!history.state || !history.state.ev) history.pushState({ ev: 1 }, '', '#events'); }
    render(); v.querySelector('.evlist').scrollTop = 0; sync();
  }
  function close(fromPop) {
    closeDetail(true); const v = $('#evView'); if (!v || !E.open) return; E.open = false;
    v.classList.add('out'); document.body.classList.remove('ev-open'); setTimeout(() => { if (!E.open) v.hidden = true; }, 300);
    if (!fromPop && history.state && history.state.ev) history.go(history.state.ev === 2 ? -2 : -1);
    if (!fromPop && location.hash.startsWith('#event')) history.replaceState(null, '', location.pathname + location.search);
    if (document.body.dataset.view === 'today' && window.UX) UX.render('today', $('#sv-today'));
  }
  window.addEventListener('popstate', () => {
    const h = location.hash;
    if ($('#evSheet') && !$('#evSheet').hidden && !h.startsWith('#event=')) closeDetail(true);
    if (E.open && !h.startsWith('#event')) close(true);
  });

  /* ---------- buttons ---------- */
  function onClick(ev) {
    const t = ev.target.closest('[data-evgo],[data-evopen],[data-evtab],[data-evday],[data-evclose],[data-evadd],[data-evx],[data-evcal],[data-evmap],[data-evshare],[data-evall]'); if (!t) return;
    const d = t.dataset;
    if (d.evgo != null) { ev.stopPropagation(); ev.preventDefault(); toggle(d.evgo, t); return; }
    if (d.evx != null) { closeDetail(); return; }
    if (d.evclose != null) { close(); return; }
    if (d.evtab) { E.tab = d.evtab; E.day = null; render(); shell().querySelector('.evlist').scrollTop = 0; return; }
    if (d.evday) { E.day = E.day === d.evday ? null : d.evday; render(); return; }
    if (d.evall != null) { open(d.evall || 'weekend'); return; }
    if (d.evadd != null) { addOne(); return; }
    if (d.evcal) { calendar(byId(d.evcal)); return; }
    if (d.evshare) { share(byId(d.evshare)); return; }
    if (d.evmap) { const e = byId(d.evmap); close(); setTimeout(() => showOnMap(e), 320); return; }
    if (d.evopen) { detail(d.evopen); return; }
  }
  document.addEventListener('click', ev => { // the bits shown on Today and on the map's event card
    if (ev.target.closest('#evView, #evSheet')) return;
    const t = ev.target.closest('[data-evgo],[data-evopen],[data-evall]'); if (!t) return;
    ev.stopPropagation(); ev.preventDefault();
    if (t.dataset.evgo != null) return toggle(t.dataset.evgo, t);
    if (t.dataset.evall != null) return open(t.dataset.evall || 'weekend');
    open(); setTimeout(() => detail(t.dataset.evopen), 80);
  }, true);
  function addOne() {
    if (!window.Locals || !Locals.compose) return say('Adding events needs the full site.');
    close(); if (window.Social && document.body.dataset.view !== 'map') Social.setView('map');
    setTimeout(() => Locals.compose('E'), 320);
  }
  function showOnMap(e) {
    if (!e || !e.place) return; if (window.Social) Social.setView('map');
    const m = window.__smokies && window.__smokies.map; if (!m) return;
    setTimeout(() => m.flyTo({ center: [e.place.lng, e.place.lat], zoom: 15, pitch: 60, duration: 2400, essential: true }), 250);
    if (window.Live && Live.st && !Live.st.on.news && Live.setOn) try { Live.setOn('news', true); } catch (x) { }
  }
  function calendar(e) {
    if (!e) return; const nd = nextDay(e, today()) || e.a, d8 = s => s.replace(/-/g, '');
    let start, end, allDay = !e.time || ongoing(e);
    if (!allDay) { const [hm, ap] = e.time.split(' '), [h, mi] = hm.split(':').map(Number), H = (h % 12) + (ap === 'PM' ? 12 : 0); start = `${d8(nd)}T${String(H).padStart(2, '0')}${String(mi).padStart(2, '0')}00`; end = `${d8(nd)}T${String(Math.min(H + 2, 23)).padStart(2, '0')}${String(mi).padStart(2, '0')}00`; }
    else { start = d8(ongoing(e) ? e.a : nd); end = d8(add(ongoing(e) ? e.b : (e.dates ? nd : e.b), 1)); }
    const where = e.place ? e.place.name : '', note = [e.sum.slice(0, 400), e.link, 'From Smokies Live: ' + SITE + '#event=' + encodeURIComponent(e.id)].filter(Boolean).join('\n\n');
    const android = /android/i.test(navigator.userAgent) || (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
    if (android) { // opens the phone's Google Calendar with everything filled in
      const u = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${start}/${end}${allDay ? '' : '&ctz=' + encodeURIComponent(TZ)}&details=${encodeURIComponent(note)}&location=${encodeURIComponent(where)}`;
      window.open(u, '_blank', 'noopener'); return;
    }
    const icsTxt = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, m => '\\' + m);
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Smokies Live//Events//EN', 'BEGIN:VEVENT', `UID:${e.id}@smokieslive.tech`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      allDay ? `DTSTART;VALUE=DATE:${start}` : `DTSTART;TZID=${TZ}:${start}`, allDay ? `DTEND;VALUE=DATE:${end}` : `DTEND;TZID=${TZ}:${end}`,
      `SUMMARY:${icsTxt(e.title)}`, where ? `LOCATION:${icsTxt(where)}` : '', `DESCRIPTION:${icsTxt(note)}`, 'BEGIN:VALARM', 'TRIGGER:-PT3H', 'ACTION:DISPLAY', `DESCRIPTION:${icsTxt(e.title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = e.title.replace(/[^\w ]+/g, '').slice(0, 40).trim() + '.ics';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  async function share(e) {
    if (!e) return; const url = SITE + '#event=' + encodeURIComponent(e.id), text = `${e.title}, ${whenText(e, true)}${e.place ? ' in ' + e.place.name : ''}. Want to go?`;
    try { if (navigator.share) { await navigator.share({ title: e.title, text, url }); return; } } catch (x) { if (x && x.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text + ' ' + url); say('Link copied. Paste it in a text or message.'); } catch (x) { say(url); }
  }
  function pop(btn) { // a little burst of confetti from the button
    btn.classList.remove('popd'); void btn.offsetWidth; btn.classList.add('popd');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = btn.getBoundingClientRect(), box = document.createElement('div'); box.className = 'evburst'; box.style.left = r.left + r.width / 2 + 'px'; box.style.top = r.top + r.height / 2 + 'px';
    box.innerHTML = Array.from({ length: 12 }, (_, i) => `<i style="--a:${i * 30 + (i % 2) * 12}deg;--d:${34 + (i % 3) * 12}px;--c:${['#f0a35e', '#93b06c', '#f4eedf', '#a9c1d1'][i % 4]}"></i>`).join('');
    document.body.appendChild(box); setTimeout(() => box.remove(), 900);
  }
  function say(msg) {
    const host = E.open ? shell() : null, el = host ? host.querySelector('.evtoast') : null;
    if (!el) { if (window.__smokies && __smokies.showToast) __smokies.showToast(msg); return; }
    el.textContent = msg; el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => el.hidden = true, 3200);
  }

  /* ---------- keeping counts fresh ---------- */
  function shownIds() {
    const ids = new Set(Object.keys(E.going));
    if (E.open) visible().forEach(e => ids.add(e.id));
    document.querySelectorAll('[data-evgo]').forEach(b => ids.add(b.dataset.evgo));
    return [...ids].slice(0, 200);
  }
  function refreshInfo(force) { loadInfo(shownIds(), force); }
  function paint() { // update buttons and "who's going" lines in place, without redrawing (so nothing jumps)
    document.querySelectorAll('[data-evgo]').forEach(b => {
      const g = isGoing(b.dataset.evgo); if (b.getAttribute('aria-pressed') !== String(g)) { b.setAttribute('aria-pressed', g); b.querySelector('span').textContent = g ? 'Going' : 'I\'m going'; }
      const c = b.closest('.evc'); if (c) { c.classList.toggle('going', g); const row = c.querySelector('.evrow'), line = peopleLine(b.dataset.evgo, true); const cur = row.querySelector('.evppl,.evsrc'); const html = line || `<span class="evsrc">${esc((byId(b.dataset.evgo) || {}).src || '')}</span>`; if (cur && cur.outerHTML !== html) cur.outerHTML = html; }
      const t = b.closest('.evtoday-i'); if (t) { const p = t.querySelector('.evtline'); if (p) p.innerHTML = peopleLine(b.dataset.evgo, true) || ''; }
    });
    const s = $('#evSheet'); if (s && !s.hidden && E.sel) { const w = s.querySelector('.evwho > span'); const l = peopleLine(E.sel, false, true); if (w && l) w.innerHTML = l; const inf = E.info[E.sel]; const f = s.querySelector('.evfaces'); if (inf && inf.people.length && !f) { const d = document.createElement('div'); d.className = 'evfaces'; d.innerHTML = inf.people.slice(0, 6).map((p, i) => face(p, i)).join(''); s.querySelector('.evwho').prepend(d); } }
    if (E.open) { const n = Object.keys(E.going).length, tab = document.querySelector('[data-evtab="mine"]'); if (tab) tab.innerHTML = `My plans${n ? ` <i>${n}</i>` : ''}`; }
  }

  /* ---------- the short version for Today, and the button on the map's event card ---------- */
  function todayHTML() {
    const t = today(), all = build(); if (!all.length) return '';
    const mineSoon = Object.keys(E.going).map(byId).filter(e => e && !e.gone && (nextDay(e, t) || '9999') <= add(t, 7)).sort((x, y) => nextDay(x, t).localeCompare(nextDay(y, t))).slice(0, 2);
    const [a, b] = weekend(), dayNow = dow(t);
    const pick = all.filter(e => !ongoing(e) && !mineSoon.includes(e) && (dayNow >= 1 && dayNow <= 4 ? (on(e, t) || (e.dates ? e.dates.some(d => d >= a && d <= b) : e.a <= b && e.b >= a)) : e.dates ? e.dates.some(d => d >= t && d <= b) : e.a <= b && e.b >= t));
    const score = e => (E.info[e.id] ? E.info[e.id].people.length * 10 + Math.min(E.info[e.id].going, 9) : 0) + (on(e, t) ? 3 : 0) + (e.kind === 'meet' ? -8 : 0) + (e.time ? 1 : 0);
    const top = pick.sort((x, y) => score(y) - score(x) || x.a.localeCompare(y.a)).slice(0, 3);
    if (!top.length && !mineSoon.length) return '';
    const row = (e, mine) => { const nd = nextDay(e, t) || e.a; return `<div class="evtoday-i${mine ? ' mine' : ''}" data-evopen="${esc(e.id)}"><div class="evd sm"><small>${esc(nd === t ? 'Today' : fmt(nd, { weekday: 'short' }))}</small><b>${esc(fmt(nd, { day: 'numeric' }))}</b></div><div class="evt"><b>${esc(e.title)}</b><small>${[shortTime(e.time), e.place && e.place.name].filter(Boolean).map(esc).join(' · ') || esc(e.src)}</small><span class="evtline">${peopleLine(e.id, true)}</span></div>${goBtn(e.id)}</div>`; };
    setTimeout(() => refreshInfo(), 0);
    return `<div class="evtoday">${mineSoon.length ? `<div class="evtoday-h">Your plans</div>${mineSoon.map(e => row(e, true)).join('')}` : ''}${top.length ? `${mineSoon.length ? `<div class="evtoday-h">${dayNow >= 1 && dayNow <= 4 ? 'Also coming up' : 'Also this weekend'}</div>` : ''}${top.map(e => row(e)).join('')}` : ''}<button class="evtoday-all" data-evall="weekend">See the whole calendar ›</button></div>`;
  }
  function cardBits(o) { // extra row on the map's event card
    const id = o && (o.id || ''); if (!id || !build().some(e => e.id === id)) return o && o.title ? '<button class="btn evmapall" data-evall="">🗓️ All events</button>' : '';
    setTimeout(() => loadInfo([id], true), 0);
    return `<div class="evmaprow">${goBtn(id)}<span class="evtline">${peopleLine(id, true)}</span><button class="lnk" data-evopen="${esc(id)}">Details</button></div>`;
  }

  /* ---------- start ---------- */
  function boot() {
    const h = decodeURIComponent(location.hash || '');
    if (h === '#events') { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => open(), 900); }
    else if (h.startsWith('#event=')) { const id = h.slice(7); history.replaceState(null, '', location.pathname + location.search); const go = (n) => { if (byId(id) || n > 20) { open(); setTimeout(() => detail(id), 120); } else setTimeout(() => go(n + 1), 500); }; setTimeout(() => go(0), 900); }
    let was = null; // follow sign-in and sign-out
    setInterval(() => { const C = window.Social && Social.Cloud, u = C && C.on && C.user ? C.user.id : ''; if (u !== was) { was = u; E.synced = null; E.infoT = 0; if (u) sync(); else refreshInfo(true); } }, 2500);
    setInterval(() => { if (!document.hidden && (E.open || document.body.dataset.view === 'today')) refreshInfo(); }, 60e3);
    window.addEventListener('hashchange', () => { const x = decodeURIComponent(location.hash || ''); if (x === '#events' && !E.open) open(); else if (x.startsWith('#event=') && E.sel !== x.slice(7)) { open(); setTimeout(() => detail(x.slice(7)), 120); } });
  }
  window.Events = { open, close, detail, todayHTML, cardBits, build, toggle, E, refresh: () => { E.src = null; if (E.open) render(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
