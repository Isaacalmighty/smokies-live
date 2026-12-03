// What is switched on in Supabase? Probes the public API with the publishable key (no secrets).
// Writes a plain report to <outdir>/report.txt. Run by .github/workflows/supa-check.yml.
import fs from 'node:fs';
const URL_ = 'https://uamuqhkpbszogmdusfqr.supabase.co', KEY = 'sb_publishable_Y0fiNms2M0TI1Ph_ITWk0Q_hk2TS848';
const out = process.argv[2] || 'supa'; fs.mkdirSync(out, { recursive: true });
const lines = []; const log = s => { lines.push(s); console.log(s); };
const H = { apikey: KEY, 'content-type': 'application/json' };
async function get(path) { const r = await fetch(`${URL_}/rest/v1/${path}`, { headers: H }); let b = ''; try { b = await r.text(); } catch { } return { s: r.status, b: b.slice(0, 300) }; }
async function rpc(fn, body = {}) { const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); return { s: r.status, b: (await r.text()).slice(0, 300) }; }
const exists = r => r.s === 200 || r.s === 206 || /42501|permission denied/.test(r.b) || r.s === 401 && !/PGRST20[25]/.test(r.b);
const say = (name, r) => log(`${exists(r) ? 'ON ' : 'OFF'}  ${name}   [${r.s} ${r.b.replace(/\s+/g, ' ').slice(0, 140)}]`);
log('Supabase check ' + new Date().toISOString());
say('posts table', await get('posts?select=id&limit=1'));
say('report votes (02)', await get('report_votes?select=post_id&limit=1'));
say('groups (03)', await get('groups?select=id&limit=1'));
say('group posts column (03)', await get('posts?select=group_id&limit=1'));
say('push devices (03_push)', await rpc('register_device', { p_token: 'x', p_platform: 'ios' }).then(r => ({ ...r, s: /bad token/.test(r.b) ? 200 : r.s })));
const n = await get('news_items?select=id,source,published,seen_at&order=seen_at.desc&limit=200');
say('news table (04)', n);
if (n.s === 200) { const rows = JSON.parse((await (await fetch(`${URL_}/rest/v1/news_items?select=source,seen_at,published&order=seen_at.desc&limit=500`, { headers: H })).text()) || '[]');
  const last = rows[0] && rows[0].seen_at; log(`     news rows: ${rows.length}, last collected: ${last || 'never'} (${last ? Math.round((Date.now() - new Date(last)) / 60000) + ' min ago' : ''})`);
  const per = {}; rows.forEach(r => per[r.source] = (per[r.source] || 0) + 1); log('     per outlet: ' + JSON.stringify(per)); }
say('video columns (05)', await get('posts?select=video_url,video_meta&limit=1'));
say('messages (05)', await get('dm_messages?select=id&limit=1'));
say('conversations (05)', await get('dm_threads?select=id&limit=1'));
say('notifications (05)', await get('notifications?select=id&limit=1'));
say('start_dm function (05)', await rpc('start_dm', { other: '00000000-0000-0000-0000-000000000000' }));
say('tags column (06)', await get('posts?select=tagged&limit=1'));
say('family locations (07)', await get('member_locations?select=*&limit=1'));
say('For You feed (32)', await rpc('for_you', { lim: 1 }));
say('sponsored posts (34)', await rpc('serve_ads', { lim: 1 }));
say('ad view counting (34 part 2)', await rpc('ad_seen', { ids: [], what: 'view', device: 'check-0000' }).then(r => ({ ...r, s: r.s === 204 ? 200 : r.s })));
say('one search for everything (44)', await rpc('search_everything', { q: 'smokies' }));
say('invite links + badges (45 part 1)', await rpc('invite_lookup', { c: 'ZZZZZZ' }));
say('QR scan counts + founding numbers (45 part 2)', await rpc('member_number', { who: '00000000-0000-0000-0000-000000000000' }));
say('events going (16)', await rpc('event_people', { ids: ['check'] }));
say('website notifications (08)', await rpc('register_web_push', { p_sub: {} }).then(r => ({ ...r, s: /bad subscription/.test(r.b) ? 200 : r.s })));
{ const r = await fetch(`${URL_}/functions/v1/send-push?vapid`).catch(e => ({ status: 0, text: async () => String(e) })); const b = (await r.text()).slice(0, 200);
  log(`${r.status === 200 && /"key"/.test(b) ? 'ON ' : 'OFF'}  send-push function has website notifications (redeployed after 08)   [${r.status} ${b.replace(/"key":"[^"]{12}[^"]*"/, '"key":"…"')}]`); }
say('safety locks (30 part 2)', await rpc('new_invite_code', { gid: '00000000-0000-0000-0000-000000000000' }));
say('hashtags (22 part 1)', await rpc('find_hashtags', { body: '#smokies', cat: '' }));
say('notification safety gate + folding (21 part 2)', await rpc('notify_fold', { who: null, act: null, k: 'like', pid: null, words: null, eid: null }));
say('event reminders + sign-out forget (21 part 3)', await rpc('forget_device', { p_token: 'x' }));
{ const r = await fetch(`${URL_}/functions/v1/send-push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"morning":true}' }).catch(e => ({ status: 0, text: async () => String(e) })); const b = (await r.text()).slice(0, 200);
  log(`${r.status === 200 ? 'ON ' : 'OFF'}  send-push has the come-back notifications (redeployed after 21)   [${r.status} ${b}]`); }
say('post_feed view has videos', await get('post_feed?select=video_url&limit=1'));
// edge functions
for (const [fn, body] of [['send-push', { notification_id: 0 }]]) {
  const r = await fetch(`${URL_}/functions/v1/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const t = (await r.text()).slice(0, 200); log(`${r.ok ? 'ON ' : 'OFF'}  function ${fn}   [${r.status} ${t}]`);
}
if (process.env.RUN_NEWS) { const nf = await fetch(`${URL_}/functions/v1/news`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); log(`function news run   [${nf.status}] ` + (await nf.text()).slice(0, 4000)); }

// ---- security probes: what can a stranger (not signed in) read or do? Read-only, no secrets. ----
log('');
log('SECURITY (signed out, publishable key only). "OPEN" lines are things a stranger can reach.');
const rows = r => r.b.startsWith('[{') ? 1 : 0;
const shut = (name, r, okIfRows = false) => log(`${rows(r) > 0 && !okIfRows ? 'OPEN' : 'shut'}  ${name}   [${r.s} ${r.b.replace(/\s+/g, ' ').slice(0, 120)}]`);
shut('friends-only posts', await get('posts?select=id&friends_only=eq.true&limit=3'));
shut('hidden (taken down) posts', await get('posts?select=id&hidden=eq.true&limit=3'));
shut('family group posts', await get('posts?select=id&group_id=not.is.null&limit=3'));
for (const t of ['devices', 'push_config', 'pushed_alerts', 'moderators', 'bans', 'reports', 'friendships', 'event_going', 'checkins', 'blocks', 'group_members', 'group_messages', 'business_follows', 'ads', 'ad_marks'])
  shut('table ' + t, await get(`${t}?select=*&limit=3`));
shut('businesses not yet approved', await get('businesses?select=id&status=neq.live&limit=3'));
for (const [fn, body] of [['tidy_alerts', {}], ['tidy_stories', {}], ['mod_reports', {}], ['mod_act', { p_kind: 'post', p_id: 'x', p_action: 'dismiss' }], ['knows_person', { x: '00000000-0000-0000-0000-000000000000', y: '00000000-0000-0000-0000-000000000001' }], ['join_group', { code: 'ZZZZZZZZ' }], ['review_ad', { aid: '00000000-0000-0000-0000-000000000000', decision: 'live' }], ['ad_results', { aid: '00000000-0000-0000-0000-000000000000' }]]) {
  const r = await rpc(fn, body); log(`${r.s === 200 || r.s === 204 ? 'OPEN' : 'shut'}  function ${fn}   [${r.s} ${r.b.replace(/\s+/g, ' ').slice(0, 100)}]`);
}
for (const b of ['photos', 'group-photos', 'chat-media', 'checkin-photos']) {
  const r = await fetch(`${URL_}/storage/v1/object/list/${b}`, { method: 'POST', headers: { ...H, authorization: 'Bearer ' + KEY }, body: JSON.stringify({ prefix: '', limit: 5 }) }).catch(e => ({ status: 0, text: async () => String(e) }));
  const t = (await r.text()).slice(0, 200); const n = t.startsWith('[{') ? 1 : 0;
  log(`${n > 0 ? 'OPEN' : 'shut'}  list files in bucket ${b}   [${r.status} ${n > 0 ? 'has files' : t.replace(/\s+/g, ' ').slice(0, 100)}]`);
}
say('marketplace listings (46)', await get('listings?select=post_id,kind,status&limit=1'));
say('seller info (46)', await rpc('seller_info', { who: '00000000-0000-0000-0000-000000000000' }));
{ const r = await rpc('public_groups'); say('public groups (47)', r); if (r.s === 200) { try { const g = JSON.parse((await (await fetch(`${URL_}/rest/v1/rpc/public_groups`, { method: 'POST', headers: H, body: '{}' })).text()) || '[]'); log(`info  public groups listed: ${g.length} (${g.map(x => x.name + ' ' + x.status + ' ' + x.members).join('; ').slice(0, 600)})`); for (const x of g) { const pr = await (await fetch(`${URL_}/rest/v1/post_feed?select=id,user_id,created_at&group_id=eq.${x.id}`, { headers: H })).text(); log(`info  posts in ${x.name}: ${pr.slice(0, 300)}`); } } catch (e) { log('info  public groups parse failed'); } } }
say('group visibility column (47)', await get('groups?select=visibility,status&limit=1'));
{ const r = await fetch(`${URL_}/storage/v1/bucket`, { headers: { ...H, authorization: 'Bearer ' + KEY } }).catch(() => null); log(`info  bucket list   [${r ? r.status + ' ' + (await r.text()).slice(0, 300) : 'failed'}]`); }
{ const r = await fetch(`${URL_}/functions/v1/news`, { method: 'OPTIONS' }).catch(() => null); log(`info  news function reachable by anyone: ${r ? r.status : 'failed'} (a POST would make it fetch every outlet)`); }
// update 60: a phone token with spaces plus a wrong platform. Before 60 this says "bad platform"; after 60, "bad token". Nothing is saved either way.
{ const r = await rpc('register_device', { p_token: 'probe token with spaces 0000', p_platform: 'web' }); log(`${/bad token/.test(r.b) ? 'ON ' : /bad platform/.test(r.b) ? 'OFF' : '?? '}  notification sign-up limits (60)   [${r.s} ${r.b.replace(/\s+/g, ' ').slice(0, 100)}]`); }
const st = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY } }); log('auth settings: ' + (await st.text()).slice(0, 1500));
fs.writeFileSync(out + '/report.txt', lines.join('\n') + '\n');
