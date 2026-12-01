// Smokies Live send-push, file 5 of 6: lines.ts
// Who gets what: the words for each kind of notification, the 8 AM roundup, and the distance helper.
// In Supabase: this must be its own file named exactly lines.ts next to index.ts.
// The last line must say END OF lines.ts. If it doesn't, the paste got cut off: paste it again.
import { db } from './shared.ts';
import { deliver } from './delivery.ts';

/* ---------------- who gets what ---------------- */
export const km = (a: number, b: number, c: number, d: number) => {
  const R = 6371, r = Math.PI / 180, x = (c - a) * r * Math.cos(((b + d) / 2) * r), y = (d - b) * r; return R * Math.hypot(x, y);
};

// A like, comment, message or group post: the database hands us the new notification's id.
// No secret is needed for this: we look the notification up ourselves, send it only to the person
// it is for, and only once (pushed_at), so a stranger calling this can't send anything.
export const LINES: Record<string, (who: string, n: number, t: string) => [string, string]> = {
  like: (w, n) => [n > 1 ? `${w} and ${n - 1} other${n > 2 ? 's' : ''} liked your post` : `${w} liked your post`, ''],
  comment: (w, _n, t) => [`${w} commented`, t],
  dm: (w, _n, t) => [w, t],
  group_post: (w, _n, t) => [`${w} posted in your group`, t],
  group_join: w => [`${w} joined your group`, ''],
  tag: (w, _n, t) => [`${w} tagged you in a group photo`, t],
  group_msg: (w, n, t) => [n > 1 ? `${w} and others in your group chat` : `${w} in your group chat`, t],
  friend_request: w => [`${w} wants to be friends`, 'Tap to say yes'],
  friend_accept: w => [`${w} is now your friend`, 'Tap to see their posts'],
  friend_post: (w, n, t) => [n > 1 ? `${w} and ${n - 1} other friend${n > 2 ? 's' : ''} posted` : `${w} shared a new post`, t],
  event_friends: (w, n, t) => [n > 1 ? `${w} and ${n - 1} other friend${n > 2 ? 's are' : ' are'} going` : `${w} is going`, `${t}. Want to go too?`],
  event_soon: (_w, _n, t) => [`Tomorrow: ${t}`, "You said you're going. Tap for the time and place."],
  repost: (w, n, t) => [n > 1 ? `${w} and ${n - 1} other${n > 2 ? 's' : ''} reposted your post` : `${w} reposted your post`, t],
  mention: (w, _n, t) => [`${w} mentioned you`, t],
  reply: (w, _n, t) => [`${w} replied to your comment`, t],
};
// short versions for the morning roundup
export const SHORT: Record<string, (who: string, n: number, t: string) => string> = {
  like: (w, n) => n > 1 ? `${w} and ${n - 1} more liked your post` : `${w} liked your post`,
  friend_post: (w, n) => n > 1 ? `${w} and ${n - 1} more friends posted` : `${w} posted`,
  event_friends: (w, n, t) => `${n > 1 ? `${n} friends are` : `${w} is`} going to ${t}`,
  group_join: w => `${w} joined your group`,
  repost: w => `${w} reposted your post`,
};
export const QUIET = Object.keys(SHORT);
export const nyHour = () => Number(new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false })) % 24;
export const blocked = async (a: string, b: string) => {
  const { data } = await db.from('blocks').select('blocker').or(`and(blocker.eq.${a},blocked.eq.${b}),and(blocker.eq.${b},blocked.eq.${a})`).limit(1);
  return !!data?.length;
};
export const urlFor = (n: any) => n.kind === 'dm' ? `#dm=${n.thread_id}` : n.kind === 'group_msg' ? `#dm=g:${n.group_id}` : n.kind === 'friend_request' ? '#friends'
  : n.kind === 'friend_accept' ? `#u=${n.actor}` : (n.kind === 'event_friends' || n.kind === 'event_soon') && n.ref ? `#event=${encodeURIComponent(n.ref)}`
  : n.post_id ? `#post=s${n.post_id}` : '#activity';
export async function forNotification(id: number) {
  const { data: n } = await db.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', id).is('pushed_at', null).is('read_at', null).select('id,user_id,actor,kind,n,text,post_id,thread_id,group_id,ref').maybeSingle();
  if (!n) return null;
  if (n.actor && await blocked(n.user_id, n.actor).catch(() => false)) return null; // the database checks too; this is a second lock
  const { data: a } = n.actor ? await db.from('profiles').select('name,handle').eq('id', n.actor).maybeSingle() : { data: null };
  const who = a?.name || a?.handle || 'Someone';
  const [title, body] = (LINES[n.kind] ?? ((w: string, _n: number, t: string) => [`${w} on Smokies Live`, t]))(who, n.n ?? 1, n.text ?? '');
  // one Friends switch covers requests and "said yes"; kinds this file doesn't know yet follow the Comments switch
  const topic = n.kind === 'friend_accept' ? 'friend_request' : n.kind in LINES ? n.kind : 'comment';
  return { title, body, url: urlFor(n), tag: n.kind === 'dm' ? `dm${n.thread_id}` : n.kind === 'group_msg' ? `gm${n.group_id}` : `n${n.id}`, user_ids: [n.user_id], topic };
}

// 8 AM: everything that waited overnight, one note per person ("Amy liked your post · Jo posted · and 3 more").
// Anyone can knock on this, so it only works in the 8 o'clock hour and only sends what hasn't been sent.
export async function morning() {
  const h = nyHour();
  if (h < 8 || h > 10) return { skipped: 'not morning' };
  const { data: rows } = await db.from('notifications').update({ pushed_at: new Date().toISOString() })
    .is('pushed_at', null).is('read_at', null).in('kind', QUIET).gte('created_at', new Date(Date.now() - 14 * 3600e3).toISOString())
    .select('id,user_id,actor,kind,n,text,post_id,ref');
  if (!rows?.length) return { people: 0 };
  const actors = [...new Set(rows.map(r => r.actor).filter(Boolean))];
  const { data: ps } = actors.length ? await db.from('profiles').select('id,name,handle').in('id', actors) : { data: [] };
  const name = new Map((ps ?? []).map(p => [p.id, p.name || p.handle || 'Someone']));
  const byUser = new Map<string, any[]>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);
  const { data: devs } = await db.from('devices').select('token,platform,sub,lng,lat,topics,user_id').in('user_id', [...byUser.keys()]);
  let sent = 0;
  for (const [uid, list] of byUser) {
    for (const d of (devs ?? []).filter(d => d.user_id === uid)) {
      const mine = list.filter(r => !(d.topics ?? []).includes('no:' + r.kind));
      if (!mine.length) continue;
      const lines = mine.slice(0, 3).map(r => SHORT[r.kind](name.get(r.actor) ?? 'Someone', r.n ?? 1, r.text ?? 'an event'));
      const more = mine.length - lines.length;
      const r = await deliver([d], { title: 'Good morning from Smokies Live', body: lines.join(' · ') + (more > 0 ? ` · and ${more} more` : ''),
        url: mine.length === 1 ? urlFor(mine[0]) : '#activity', tag: 'morning' });
      sent += r.sent;
    }
  }
  return { people: byUser.size, sent };
}

export const PART_LINES = 'ok'; // END OF lines.ts
