#!/usr/bin/env python3
"""Smokies Live sky collector: northern lights odds, lightning and park air.

Runs in the same 10-minute GitHub Action as fetch_feeds.py and writes
live/sky.json on the feeds branch. Each part is optional: if a source fails,
that part keeps its last good value so the app never goes blank.

  aurora     NOAA Space Weather Prediction Center: the Kp index now, the
             forecast for tonight, any geomagnetic storm watch, and the aurora
             model (OVATION) along our longitude, turned into plain odds of
             seeing the northern lights from the Smokies.
  lightning  NOAA's GOES-19 Geostationary Lightning Mapper. The satellite sees
             every flash from space and posts a small file every 20 seconds on
             the free NOAA Open Data bucket. We keep the last 45 minutes of
             flashes over East Tennessee and western North Carolina.
  park_air   The park's own air quality station at Look Rock (ozone, fine
             particles, how far you can see), when the Park Service shares it.

Lightning needs h5py and numpy (pip install h5py numpy); without them that part
is skipped and the rest still runs.
"""
import concurrent.futures as cf, io, json, os, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone, timedelta

OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
UA = 'SmokiesLive/1.0 (+https://github.com/Isaacalmighty/smokies-live)'
NOW = datetime.now(timezone.utc)
PATH = os.path.join(OUT, 'sky.json')
LAT, LNG = 35.65, -83.5  # middle of the park
STORM_BOX = (-86.6, 33.9, -80.4, 37.8)  # w, s, e, n: wide, so storms show up before they get here
KEEP_MIN = 45  # minutes of lightning to keep


def get(url, timeout=25):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=timeout) as r: return r.read()


def getj(url, timeout=25): return json.loads(get(url, timeout))


try: prev = json.load(open(PATH))
except Exception: prev = {}
out = {'updated': NOW.isoformat(timespec='seconds')}
log = {}


def part(name, fn):
    t = time.time()
    try:
        out[name] = fn(); log[name] = 'ok %.1fs' % (time.time() - t)
    except Exception as e:
        if name in prev: out[name] = prev[name]
        log[name] = 'ERR ' + str(e)[:200]
    print(name, log[name], flush=True)


# ---------------------------------------------------------------- aurora
def aurora():
    a = {}
    # Kp right now (NOAA's 1-minute estimate)
    k1 = getj('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json')
    recent = [x for x in k1[-30:] if x.get('estimated_kp') is not None]
    a['kp_now'] = round(max((x['estimated_kp'] for x in recent[-10:]), default=0), 2)
    a['kp_now_at'] = (recent[-1]['time_tag'] + 'Z') if recent else None
    # 3-hour forecast: the highest Kp expected tonight (Eastern evening to dawn) and over the next 3 days
    fc = getj('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json')
    rows = []
    for r in fc:
        if isinstance(r, dict): t, kp, kind = r.get('time_tag'), r.get('kp'), r.get('observed')
        else: t, kp, kind = r[0], r[1], r[2] if len(r) > 2 else ''  # older list format
        if t in (None, 'time_tag'): continue
        try: rows.append((datetime.fromisoformat(str(t).replace(' ', 'T')).replace(tzinfo=timezone.utc), float(kp), str(kind)))
        except Exception: pass
    et = timezone(timedelta(hours=-5))
    loc = NOW.astimezone(et)
    night0 = loc.replace(hour=18, minute=0, second=0, microsecond=0)
    if loc.hour < 7: night0 -= timedelta(days=1)
    night1 = night0 + timedelta(hours=13)  # 6 PM to 7 AM Eastern
    tonight = [k for t, k, _ in rows if night0 <= t.astimezone(et) + timedelta(hours=3) and t.astimezone(et) <= night1]
    a['kp_tonight'] = round(max(tonight, default=0), 2)
    a['kp_3day'] = [[t.isoformat().replace('+00:00', 'Z'), k] for t, k, kind in rows if t >= NOW - timedelta(hours=3)][:24]
    # the newest geomagnetic watch, warning or alert, in one line
    try:
        msgs = getj('https://services.swpc.noaa.gov/products/alerts.json')
        for m in msgs:
            txt = m.get('message', '')
            head = re.search(r'^(WATCH|WARNING|ALERT|EXTENDED WARNING): (Geomagnetic[^\r\n]*)', txt, re.M)
            if not head: continue
            issued = datetime.strptime(m['issue_datetime'][:19], '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc)
            if NOW - issued > timedelta(hours=36): continue
            g = re.findall(r'\bG([1-5])\b', txt)
            a['notice'] = {'kind': head.group(1).title(), 'text': head.group(2).strip()[:140], 'g': max(map(int, g)) if g else None, 'issued': issued.isoformat().replace('+00:00', 'Z')}
            break
    except Exception as e: print('alerts', e)
    # OVATION: aurora probability along our longitude. From the Smokies the lights sit low on the northern
    # horizon, so what matters is how far south the glow reaches (we can see the sky about 8 to 10 degrees north).
    try:
        ov = getj('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', 40)
        lon = round((LNG + 360) % 360)
        col = {c[1]: c[2] for c in ov['coordinates'] if abs(c[0] - lon) <= 1 and 36 <= c[1] <= 60}
        a['oval'] = [col.get(l, 0) for l in range(36, 61)]  # % chance overhead, 36N..60N
        a['view'] = max(col.get(l, 0) for l in range(43, 47))  # visible low in the north from here
        a['ov_time'] = ov.get('Forecast Time')
    except Exception as e: print('ovation', e)
    # plain odds for people
    kp = max(a['kp_now'], a['kp_tonight'])
    v = a.get('view', 0)
    lvl = 3 if kp >= 7.67 or v >= 30 else 2 if kp >= 6.67 or v >= 12 else 1 if kp >= 5.67 or v >= 4 else 0
    a['level'] = lvl
    return a


# ---------------------------------------------------------------- lightning
def lightning():
    import h5py, numpy as np  # noqa
    old = (prev.get('lightning') or {})
    cut = NOW - timedelta(minutes=KEEP_MIN)
    keep = [s for s in old.get('strikes', []) if s[2] >= cut.timestamp()]
    done_to = old.get('upto')  # start time of the newest file we already read
    keys = []
    for h in sorted({(NOW - timedelta(minutes=m)).strftime('%Y/%j/%H') for m in (0, KEEP_MIN)}):
        token = ''
        for _ in range(4):
            url = f'https://noaa-goes19.s3.amazonaws.com/?list-type=2&prefix=GLM-L2-LCFA/{h}/' + (f'&continuation-token={urllib.parse.quote(token)}' if token else '')
            x = get(url).decode()
            keys += re.findall(r'<Key>([^<]+\.nc)</Key>', x)
            m = re.search(r'<NextContinuationToken>([^<]+)</NextContinuationToken>', x)
            if not m: break
            token = m.group(1)

    def start(k):
        m = re.search(r'_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)', k)
        y, j, H, M, S, ds = map(int, m.groups())
        return datetime(y, 1, 1, H, M, S, tzinfo=timezone.utc) + timedelta(days=j - 1, milliseconds=ds * 100)

    todo = [k for k in keys if start(k) >= cut and (not done_to or start(k).isoformat() > done_to)]
    todo.sort(key=start)
    todo = todo[-150:]  # never more than ~50 minutes in one run

    w, s, e, n = STORM_BOX

    def read(k):
        f = h5py.File(io.BytesIO(get('https://noaa-goes19.s3.amazonaws.com/' + k, 30)), 'r')
        lat, lon = f['flash_lat'][:], f['flash_lon'][:]
        ok = (lon >= w) & (lon <= e) & (lat >= s) & (lat <= n)
        if not ok.any(): return []
        d = f['flash_time_offset_of_first_event']
        raw = d[:].astype(np.int64)
        if str(d.attrs.get('_Unsigned', b'')).find('true') >= 0: raw = raw % 65536
        sec = raw * float(np.ravel(d.attrs.get('scale_factor', [1]))[0]) + float(np.ravel(d.attrs.get('add_offset', [0]))[0])
        base = start(k).timestamp()
        en = f['flash_energy'][:].astype(np.int64) % 65536
        q = f['flash_quality_flag'][:] if 'flash_quality_flag' in f else np.zeros(len(lat))
        res = []
        for i in np.nonzero(ok & (q == 0))[0]:
            t = base + min(20.0, max(0.0, float(sec[i]) if abs(float(sec[i])) < 30 else 0.0))
            res.append([round(float(lon[i]), 3), round(float(lat[i]), 3), round(t), int(min(9, max(1, en[i] // 20 + 1)))])
        return res

    new = []
    with cf.ThreadPoolExecutor(12) as ex:
        for r in ex.map(read, todo): new += r
    strikes = sorted(keep + new, key=lambda x: x[2])[-4000:]
    return {'strikes': strikes, 'upto': start(todo[-1]).isoformat() if todo else done_to, 'files': len(todo), 'from': 'NOAA GOES-19 Geostationary Lightning Mapper'}


# ---------------------------------------------------------------- park air (Look Rock station)
def park_air():
    txt = get('https://www.nps.gov/featurecontent/ard/webcams/json/grsmjson.txt').decode('utf-8', 'replace')
    try: j = json.loads(txt)
    except Exception: j = json.loads(re.sub(r',\s*([}\]])', r'\1', txt))  # the file sometimes has trailing commas
    clean = lambda v: re.sub(r'<[^>]+>|&[a-z]+;', lambda m: {'&micro;': 'µ'}.get(m.group(0), ''), str(v)).strip()[:60]
    sites = []
    for k, site in j.items():
        if not (k.startswith('SITE') and isinstance(site, dict)): continue
        got = {'name': clean(site.get('name', '')).replace('at ', '', 1)}
        for m, d in site.items():
            if not isinstance(d, dict) or d.get('display') != 'true': continue
            if d.get('AQItext') in (None, 'Not Available') and not d.get('hourly'): continue
            if str(d.get('average', '')) == '-99' and str(d.get('hourly', '')) in ('0', '-99'): continue
            got[m] = {x: clean(d[x]) for x in ('hourly', 'average', 'NOWCAST', 'AQItext', 'AQIcolor', 'units', 'datadate') if x in d}
        if len(got) > 1: sites.append(got)
    cams = {}
    for key, name, f in (('lookrock', 'Look Rock, looking east', 'grsmlarge.jpg'), ('purchase', 'Purchase Knob', 'grpklarge.jpg'), ('kuwohi', 'Kuwohi (Clingmans Dome)', 'grcdlarge.jpg')):
        u = 'https://www.nps.gov/featurecontent/ard/webcams/images/' + f
        try:
            req = urllib.request.Request(u, method='HEAD', headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=15) as r:
                if r.status == 200 and 'image' in r.headers.get('Content-Type', ''): cams[key] = {'name': name, 'url': u}
        except Exception: pass
    return {'sites': sites, 'cams': cams, 'updated': clean(j.get('imagedate', '')).replace('Updated ', '')}


part('aurora', aurora)
part('lightning', lightning)
part('park_air', park_air)
out['log'] = log
with open(PATH, 'w') as f: json.dump(out, f, separators=(',', ':'))
print('wrote', PATH, os.path.getsize(PATH), 'bytes')
