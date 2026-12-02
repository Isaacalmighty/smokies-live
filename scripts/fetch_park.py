#!/usr/bin/env python3
"""Park conditions for Smokies Live: road and trail closures, bear warnings and snow on the peaks.

Runs in the same 10-minute GitHub Action as fetch_feeds.py and writes one small
file, park.json, next to the other feeds. Standard library only.

  roads   every main park road with open / closed / caution, from the Park
          Service's own alerts (developer.nps.gov), plus the winter schedule
          for Kuwohi Road and the car-free Wednesdays on the Cades Cove loop.
  trails  trail closures from the same alerts, pinned at the trailhead.
  bears   bear warnings and bear closures from the alerts and the park's news
          releases (last 45 days).
  snow    snow depth and the next 36 hours of snowfall on the high peaks from
          NOAA's weather models (GFS/HRRR, through Open-Meteo), and tonight's
          forecast wording from the National Weather Service, so the app can
          say "snow likely tonight on Le Conte".

Like the other feeds, every part is optional: if one source fails the last good
part is kept, so the app never goes blank because one site hiccuped.
"""
import hashlib, json, os, re, sys, time, traceback
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_feeds as F  # get, clean, when, geotag, parse_feed: the same helpers the other feeds use

OUT = F.OUT
NOW = datetime.now(timezone.utc)
KEY = os.environ.get('NPS_API_KEY') or 'DEMO_KEY'
src = {}


def note(name, ok, n=0, err=None):
    src[name] = {'ok': ok, 'count': n, **({'error': str(err)[:200]} if err else {})}
    print(('OK  ' if ok else 'ERR ') + 'park:' + name, n, err or '', flush=True)


# ---------------------------------------------------------------- the park's roads
# key, name, words the Park Service uses for it, where its label goes (lng, lat)
ROADS = [
    ('newfound', 'Newfound Gap Road', r'newfound gap road|newfound gap rd|\bUS[- ]?441\b|\b441\b', (-83.4255, 35.6111)),
    ('cadescove', 'Cades Cove Loop', r'cades cove loop|cades cove road|loop road in cades cove|cades cove\b(?! campground| picnic| stables| visitor)', (-83.8150, 35.5975)),
    ('littleriver', 'Little River Road', r'little river road|little river gorge', (-83.6400, 35.6620)),
    ('fightingcreek', 'Fighting Creek Gap Road', r'fighting creek gap', (-83.5700, 35.6800)),
    ('laurel', 'Laurel Creek Road', r'laurel creek road', (-83.7330, 35.6208)),
    ('kuwohi', 'Kuwohi Road', r'kuwohi road|clingmans dome road|road to kuwohi|road to clingmans', (-83.4600, 35.5780)),
    ('roaringfork', 'Roaring Fork Motor Nature Trail', r'roaring fork', (-83.4580, 35.6905)),
    ('cherokeeorchard', 'Cherokee Orchard Road', r'cherokee orchard', (-83.4980, 35.6850)),
    ('foothills', 'Foothills Parkway', r'foothills parkway', (-83.8800, 35.6700)),
    ('bypass', 'Gatlinburg Bypass', r'gatlinburg bypass', (-83.5290, 35.7090)),
    ('hq', 'Park Headquarters Road', r'park headquarters road|headquarters road', (-83.5369, 35.6872)),
    ('littlegreenbrier', 'Little Greenbrier Road', r'little greenbrier', (-83.6250, 35.6990)),
    ('richmountain', 'Rich Mountain Road', r'rich mountain road', (-83.8100, 35.6250)),
    ('parsonbranch', 'Parson Branch Road', r'parson branch', (-83.8600, 35.5500)),
    ('heintooga', 'Heintooga Ridge Road', r'heintooga ridge', (-83.1800, 35.5640)),
    ('balsam', 'Balsam Mountain Road', r'balsam mountain road|round[- ]bottom|heintooga round', (-83.1750, 35.5900)),
    ('straightfork', 'Straight Fork Road', r'straight fork', (-83.1767, 35.5631)),
    ('cataloochee', 'Cataloochee Road', r'cataloochee (road|valley road|entrance)|cove creek road', (-83.0900, 35.6300)),
    ('greenbrier', 'Greenbrier Road', r'(?<!little )greenbrier road|road to greenbrier|greenbrier entrance', (-83.3900, 35.7150)),
    ('tremont', 'Tremont Road', r'tremont road|middle prong road', (-83.6900, 35.6380)),
    ('elkmont', 'Elkmont Road', r'elkmont road|road to elkmont', (-83.5830, 35.6620)),
    ('lakeview', 'Lakeview Drive (Road to Nowhere)', r'lakeview drive|road to nowhere', (-83.4800, 35.4600)),
    ('bigcreek', 'Big Creek Road', r'big creek road|big creek entrance', (-83.1100, 35.7500)),
]

# trailheads we can pin (lng, lat); everything else falls back to the shared place list
TRAILS = {
    'laurel falls': (-83.5953, 35.6795), 'alum cave': (-83.4511, 35.6290), 'chimney tops': (-83.4750, 35.6363),
    'rainbow falls': (-83.4985, 35.6747), 'trillium gap': (-83.4630, 35.6800), 'grotto falls': (-83.4633, 35.6803),
    'abrams falls': (-83.8526, 35.5911), 'ramsey cascades': (-83.3576, 35.7029), 'charlies bunion': (-83.4255, 35.6111),
    'appalachian trail': (-83.4255, 35.6111), 'andrews bald': (-83.4963, 35.5570), 'forney ridge': (-83.4963, 35.5570),
    'kuwohi': (-83.4985, 35.5605), 'clingmans dome': (-83.4985, 35.5605), 'little river trail': (-83.5806, 35.6563),
    'jakes creek': (-83.5850, 35.6480), 'cucumber gap': (-83.5806, 35.6563), 'porters creek': (-83.3890, 35.6820),
    'baskins creek': (-83.4950, 35.7165), 'gatlinburg trail': (-83.5368, 35.6854), 'cove hardwood': (-83.4300, 35.6000),
    'deep creek': (-83.4337, 35.4647), 'juney whank': (-83.4337, 35.4647), 'mingo falls': (-83.2770, 35.5310),
    'oconaluftee river trail': (-83.3065, 35.5130), 'kephart prong': (-83.3830, 35.5880), 'boulevard': (-83.4255, 35.6111),
    'bullhead': (-83.4985, 35.6747), 'mount cammerer': (-83.2100, 35.7550), 'hen wallow': (-83.2100, 35.7550),
    'mouse creek': (-83.1100, 35.7500), 'big creek trail': (-83.1100, 35.7500), 'middle prong': (-83.7105, 35.6206),
    'spruce flat': (-83.6870, 35.6390), 'lynn camp': (-83.7105, 35.6206), 'chestnut top': (-83.7250, 35.6560),
    'schoolhouse gap': (-83.7300, 35.6340), 'rich mountain loop': (-83.7740, 35.6050), 'gregory bald': (-83.8550, 35.5100),
    'spence field': (-83.8100, 35.5650), 'anthony creek': (-83.7790, 35.6020), 'cooper road': (-83.8000, 35.6100),
    'mount le ?conte': (-83.4368, 35.6543), 'sugarlands valley': (-83.5300, 35.6800), 'fighting creek': (-83.5368, 35.6854),
    'mount sterling': (-83.0970, 35.6990), 'boogerman': (-83.0900, 35.6300), 'rough fork': (-83.1100, 35.6100),
}
TRAIL_RX = re.compile(r'\b((?:[A-Z][\w\'.]*\s){0,4}?(?:[A-Z][\w\'.]*)\s(?:Trail|Nature Trail|Quiet Walkway|Falls|Cascades|Manway|Bald|Bunion))\b')
CLOSED_RX = re.compile(r'\b(closed|closure|closes|closing|not open|shut)\b', re.I)
CAUTION_RX = re.compile(r'single[- ]lane|lane closure|one lane|delays?|flagg|expect|intermittent|rolling|slow|may close|could close|partial|construction|paving|work zone|weekday', re.I)
OPEN_RX = re.compile(r'\b(re-?opened|is open|are open|now open|open again)\b', re.I)
BEAR_RX = re.compile(r'\bbears?\b|\bbruin', re.I)
SEASONAL_RX = re.compile(r'season|winter|for the year|until (spring|march|april)', re.I)


def status_of(text):
    """closed, caution or open, from the wording of one alert."""
    if OPEN_RX.search(text) and not CLOSED_RX.search(text.split('.')[0]): return 'open'
    if CAUTION_RX.search(text) and not re.search(r'\b(is|are|will be|remains?) closed\b|closed (to|for|due|until|through|from)', text, re.I): return 'caution'
    if CLOSED_RX.search(text): return 'closed'
    if CAUTION_RX.search(text): return 'caution'
    return 'info'


def nps(path, extra=''):
    return json.loads(F.get(f'https://developer.nps.gov/api/v1/{path}?parkCode=grsm&limit=100{extra}&api_key={KEY}', timeout=25)).get('data', [])


def eastern(dt):
    """US Eastern time without tz data: EDT from the 2nd Sunday of March to the 1st Sunday of November."""
    y = dt.year
    mar = datetime(y, 3, 8, 7, tzinfo=timezone.utc); mar += timedelta(days=(6 - mar.weekday()) % 7)
    nov = datetime(y, 11, 1, 6, tzinfo=timezone.utc); nov += timedelta(days=(6 - nov.weekday()) % 7)
    return dt + timedelta(hours=-4 if mar <= dt < nov else -5)


def fetch_closures():
    alerts = nps('alerts')
    roads = {k: {'key': k, 'name': n, 'status': 'open', 'lng': p[0], 'lat': p[1], 'why': [], 'links': []} for k, n, _, p in ROADS}
    rx = [(k, re.compile(w, re.I)) for k, _, w, _ in ROADS]
    trails, bears, other = [], [], []
    rank = {'open': 0, 'info': 0, 'caution': 1, 'closed': 2}
    for a in alerts:
        title, desc = F.clean(a.get('title'), 200), F.clean(a.get('description'), 900)
        text = f'{title}. {desc}'
        cat = (a.get('category') or '').lower()
        st = status_of(text)
        item = {'id': 'nps' + str(a.get('id'))[:20], 'title': title, 'text': desc, 'status': st, 'cat': cat,
                'link': a.get('url') or 'https://www.nps.gov/grsm/planyourvisit/conditions.htm', 'date': F.when(a.get('lastIndexedDate')),
                'seasonal': bool(SEASONAL_RX.search(text))}
        hit_road = False
        for k, r in rx:
            if not r.search(text): continue
            if k == 'littleriver' and re.search(r'little river trail', text, re.I) and not re.search(r'little river (road|gorge)', text, re.I): continue
            hit_road = True
            R = roads[k]
            if st in ('closed', 'caution') and rank[st] >= rank[R['status']]: R['status'] = st
            R['why'].append(F.clean(desc, 220) if desc and len(desc) > len(title) else title); R['links'].append(item['link'])
            if item['seasonal'] and st == 'closed': R['seasonal'] = True
        names = []
        for m in TRAIL_RX.finditer(f'{a.get("title") or ""}. {a.get("description") or ""}'):
            n = re.sub(r'^(The|A|An|And|Or|To|On|At|From|Of|In|Near|Including|Between|Both|All|Park|Due|Closed|Closure)\s+', '', m.group(1)).strip()
            if len(n) > 4 and n not in names and not re.search(r'Road|Parkway|Bypass|Motor Nature Trail$', n): names.append(n)
        is_bear = bool(BEAR_RX.search(text))
        if is_bear:
            spot = next(((n, TRAILS[t]) for n in names for t in TRAILS if re.search(t, n, re.I)), None)
            place = F.geotag(title, desc)
            ll = spot[1] if spot else ((place['lng'], place['lat']) if place else None)
            bears.append({**item, 'kind': 'closure' if st == 'closed' else 'warning', 'place': spot[0] if spot else (place or {}).get('name'),
                          'lng': ll[0] if ll else None, 'lat': ll[1] if ll else None, 'trails': names})
        if re.search(r'\btrails?\b|manway|campsite|shelter|falls|bald', text, re.I) and not (hit_road and not names):
            for n in names or [None]:
                key = next((t for t in TRAILS if n and re.search(t, n, re.I)), None)
                place = None if key else F.geotag(n or '', title)
                ll = TRAILS[key] if key else ((place['lng'], place['lat']) if place else None)
                trails.append({**item, 'name': n or title, 'lng': ll[0] if ll else None, 'lat': ll[1] if ll else None, 'bear': is_bear})
        elif not hit_road and not is_bear:
            place = F.geotag(title, desc)
            other.append({**item, 'lng': place['lng'] if place else None, 'lat': place['lat'] if place else None, 'place': (place or {}).get('name')})
    # the park's fixed schedules, in case no alert is posted for them
    loc = eastern(NOW)
    md = (loc.month, loc.day)
    k = roads['kuwohi']
    if k['status'] == 'open' and (md >= (12, 1) or md <= (3, 31)):
        k.update(status='closed', seasonal=True); k['why'].append('Closed to cars every winter, December 1 to March 31. You can still walk or ski the road.')
    c = roads['cadescove']
    if loc.weekday() == 2 and (5, 7) <= md <= (9, 24) and c['status'] == 'open':
        c.update(status='caution'); c['why'].append('Vehicle-free Wednesday: the loop is open only to people walking and biking today.')
    for R in roads.values():
        R['why'] = list(dict.fromkeys(R['why']))[:3]; R['link'] = (R.pop('links') or ['https://www.nps.gov/grsm/planyourvisit/temporary-road-closures.htm'])[0]
    note('alerts', True, len(alerts))
    return {'roads': list(roads.values()), 'trails': trails[:40], 'bears': bears, 'other': other[:20]}


def fetch_bear_news():
    """Bear stories from the park's own news releases in the last 45 days."""
    items = F.parse_feed(F.get('https://www.nps.gov/feeds/getNewsRSS.htm?id=grsm'))
    out = []
    for it in items:
        t = it.get('title') or ''
        if not BEAR_RX.search(t + ' ' + (it.get('summary') or '')[:300]): continue
        d = it.get('published')
        if d and NOW - datetime.fromisoformat(d) > timedelta(days=45): continue
        place = F.geotag(t, it.get('summary') or '')
        out.append({'id': 'bn' + hashlib.md5((it.get('link') or t).encode()).hexdigest()[:10], 'kind': 'news', 'title': F.clean(t, 200), 'text': F.clean(it.get('summary'), 500),
                    'link': it.get('link'), 'date': d, 'place': (place or {}).get('name'),
                    'lng': place['lng'] if place else None, 'lat': place['lat'] if place else None})
    note('bear-news', True, len(out))
    return out[:8]


# ---------------------------------------------------------------- snow on the peaks
PEAKS = [  # id, name, feet, lng, lat
    ('leconte', 'Mount Le Conte', 6593, -83.4368, 35.6543),
    ('kuwohi', 'Kuwohi', 6643, -83.4985, 35.5629),
    ('guyot', 'Mount Guyot', 6621, -83.2578, 35.7047),
    ('newfound', 'Newfound Gap', 5046, -83.4253, 35.6110),
    ('cadescove', 'Cades Cove', 1800, -83.8000, 35.6000),
]


def fetch_snow():
    lat = ','.join(str(p[4]) for p in PEAKS); lng = ','.join(str(p[3]) for p in PEAKS); el = ','.join(str(round(p[2] * 0.3048)) for p in PEAKS)
    url = (f'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lng}&elevation={el}&models=gfs_seamless'
           '&current=temperature_2m,snow_depth,weather_code,wind_speed_10m&hourly=snowfall,temperature_2m,precipitation_probability,snow_depth'
           '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FNew_York&forecast_hours=36')
    j = json.loads(F.get(url))
    if isinstance(j, dict): j = [j]
    peaks = []
    hour = eastern(NOW).hour
    tonight_n = (24 - hour + 8) if hour >= 15 else max(0, 8 - hour) if hour < 8 else 0  # hours until 8 AM tomorrow, counted from this evening
    for p, d in zip(PEAKS, j):
        h, c = d.get('hourly') or {}, d.get('current') or {}
        sf = [x or 0 for x in h.get('snowfall') or []]  # cm per hour
        temps = [x for x in (h.get('temperature_2m') or []) if x is not None]
        start = 0 if hour >= 15 or hour < 8 else (15 - hour)
        night = sf[start:start + (tonight_n or 17)]
        depth_m = c.get('snow_depth')
        if depth_m is None:
            depth_m = next((x for x in (h.get('snow_depth') or []) if x is not None), None)
        peaks.append({'id': p[0], 'name': p[1], 'ft': p[2], 'lng': p[3], 'lat': p[4],
                      'depth_in': round((depth_m or 0) * 39.37, 1), 'temp': round(c['temperature_2m']) if c.get('temperature_2m') is not None else None,
                      'wind': round(c['wind_speed_10m']) if c.get('wind_speed_10m') is not None else None, 'code': c.get('weather_code'),
                      'snow24_in': round(sum(sf[:24]) / 2.54, 1), 'snow36_in': round(sum(sf) / 2.54, 1),
                      'tonight_in': round(sum(night) / 2.54, 1), 'low': round(min(temps[start:start + 17])) if temps[start:start + 17] else None})
    note('snow-model', True, len(peaks))
    # tonight's wording from the National Weather Service, for the high peaks only
    for P in peaks:
        if P['ft'] < 4000: continue
        try:
            pt = json.loads(F.get(f'https://api.weather.gov/points/{P["lat"]},{P["lng"]}', headers={'Accept': 'application/geo+json'}))
            fc = json.loads(F.get(pt['properties']['forecast'], headers={'Accept': 'application/geo+json'}))
            per = fc['properties']['periods']
            nt = next((x for x in per[:3] if not x.get('isDaytime')), per[0])
            pop = (nt.get('probabilityOfPrecipitation') or {}).get('value') or 0
            P['nws'] = {'name': nt.get('name'), 'text': F.clean(nt.get('detailedForecast'), 300), 'short': nt.get('shortForecast'), 'pop': pop}
            time.sleep(0.4)
        except Exception as e:
            note('nws:' + P['id'], False, err=e)
    likely = []
    for P in peaks:
        n = P.get('nws') or {}
        words = (n.get('short') or '') + ' ' + (n.get('text') or '')
        nws_snow = bool(re.search(r'\bsnow', words, re.I)) and (n.get('pop') or 0) >= 50
        P['tonight'] = bool(nws_snow or P['tonight_in'] >= 0.5)
        if P['tonight']: likely.append(P)
    head = None
    if likely:
        top = max(likely, key=lambda x: x['tonight_in'])
        amt = top['tonight_in']
        how = 'a dusting' if amt < 1 else f'about {round(amt)} inch{"es" if round(amt) != 1 else ""}' if amt < 3 else f'{int(amt)} to {int(amt) + 2} inches'
        head = f'Snow likely tonight on {", ".join(x["name"] for x in likely[:3])}: {how} up high.'
    return {'peaks': peaks, 'tonight': bool(likely), 'headline': head}


def main():
    path = os.path.join(OUT, 'park.json')
    try: last = json.load(open(path))
    except Exception: last = {}
    out = {'updated': NOW.isoformat(timespec='seconds')}
    for name, fn in (('closures', fetch_closures), ('bearnews', fetch_bear_news), ('snow', fetch_snow)):
        try:
            r = fn()
            if name == 'closures': out.update(r); out['closures_at'] = out['updated']
            elif name == 'bearnews': out['bearnews'] = r
            else: out['snow'] = {**r, 'at': out['updated']}
        except Exception as e:
            traceback.print_exc(); note(name, False, err=e)
            keep = ['roads', 'trails', 'bears', 'other', 'closures_at'] if name == 'closures' else ['bearnews'] if name == 'bearnews' else ['snow']
            for k in keep:
                if k in last: out[k] = last[k]
    out['sources'] = src
    with open(path, 'w') as f: json.dump(out, f, separators=(',', ':'))
    print('park.json', os.path.getsize(path), 'bytes')
    for r in out.get('roads', []):
        if r['status'] != 'open': print('  road', r['key'], r['status'], '|', '; '.join(r['why'])[:140])
    for t in out.get('trails', []): print('  trail', t['name'], t['status'], t['lng'], t['lat'])
    for b in out.get('bears', []) + out.get('bearnews', []): print('  bear', b['kind'], b['title'][:90], b.get('place'))
    for o in out.get('other', []): print('  other', o['status'], o['title'][:90])
    sn = out.get('snow') or {}
    print('  snow', sn.get('headline'), [(p['id'], p['depth_in'], p['temp'], p['tonight_in'], (p.get('nws') or {}).get('short')) for p in sn.get('peaks', [])])


if __name__ == '__main__':
    main()
