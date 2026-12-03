"""Outdoors timing for the Today page and the map: synchronous fireflies, spring
wildflowers, a "good fishing" score for the mountain streams, and Dollywood ride waits.

Writes outdoors.json next to the other feeds. Each part refreshes on its own clock
and keeps its last good value if a source is down, so the file is always whole:

  fireflies + wildflowers  every 6 hours   Open-Meteo (weather history + forecast)
  fishing                  every 20 min    USGS stream gauges (water temperature, flow)
  Dollywood waits          every run       Queue-Times.com (free, asks for a credit link)

Fireflies: Faust and Weston (2009, Environmental Entomology 38:1505) fit 15 years of
Elkmont records to a modified growing degree-day count: daily highs capped at 86 F,
lows floored at 50 F, base 50 F, counted from March 1. Males start flashing at about
839 degree-days and the peak display is about 1,094. We count this year's degree-days
from Elkmont's weather, fill the days still to come with the forecast and then the
average of the last six years, and read off the dates.

Wildflowers: spring ephemerals (trillium, trout lily, spring beauty) bloom once the
top of the soil warms. We call the start the first day the week-long average soil
temperature (0 to 7 cm) at a low-elevation cove stays at 50 F or above, and give the
usual date from the last six years when it is out of season.
"""
import json, math, os, sys, time, traceback, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone

OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
PATH = os.path.join(OUT, 'outdoors.json')
UA = 'SmokiesLive/1.0 (+https://github.com/Isaacalmighty/smokies-live)'
NOW = datetime.now(timezone.utc)
ET = timezone(timedelta(hours=-5))  # close enough for picking "today" in the mountains
TODAY = (NOW - timedelta(hours=5)).date()

ELKMONT = (35.6538, -83.5805, 655)       # lat, lng, metres: the synchronous firefly site
COVE = (35.6814, -83.3897, 610)          # Porters Creek / Greenbrier, a classic spring wildflower cove
FF_START, FF_PEAK = 839, 1094            # degree-days (F) to first flashing and to the peak display
FF_GOOD = 993


def get(url, timeout=30):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', 'replace')


def getj(url, timeout=30):
    return json.loads(get(url, timeout))


def age_min(part):
    try:
        return (NOW - datetime.fromisoformat(part['t'])).total_seconds() / 60
    except Exception:
        return 1e9


def iso(d):
    return d.isoformat() if d else None


# ---------------------------------------------------------------- fireflies and wildflowers
def mgdd(hi, lo):
    """Modified growing degree-days for one day, Fahrenheit, base 50 / cap 86."""
    if hi is None or lo is None:
        return None
    hi = min(max(hi, 50.0), 86.0)
    lo = min(max(lo, 50.0), 86.0)
    return (hi + lo) / 2 - 50


def om(base, lat, lng, elev, **q):
    q.update(latitude=lat, longitude=lng, elevation=elev, temperature_unit='fahrenheit', timezone='America/New_York')
    return getj(f'{base}?{urllib.parse.urlencode(q)}', 60)


def season(prev):
    lat, lng, elev = ELKMONT
    yr = TODAY.year
    years = list(range(yr - 6, yr))
    # last six years of daily highs and lows at Elkmont, March to July
    hist = om('https://archive-api.open-meteo.com/v1/archive', lat, lng, elev,
              start_date=f'{years[0]}-03-01', end_date=f'{years[-1]}-07-31',
              daily='temperature_2m_max,temperature_2m_min')['daily']
    by_year = {y: {} for y in years}
    for t, hi, lo in zip(hist['time'], hist['temperature_2m_max'], hist['temperature_2m_min']):
        d = date.fromisoformat(t)
        if d.year in by_year and 3 <= d.month <= 7:
            by_year[d.year][(d.month, d.day)] = mgdd(hi, lo)
    # the average degree-days for each calendar day, for filling the future
    clim = {}
    for y in years:
        for k, v in by_year[y].items():
            if v is not None:
                clim.setdefault(k, []).append(v)
    clim = {k: sum(v) / len(v) for k, v in clim.items()}

    def walk(y, daily):
        """Dates the running total passes each threshold, March 1 of year y onward."""
        tot, d, hit = 0.0, date(y, 3, 1), {}
        while d.month <= 7:
            v = daily(d)
            tot += v if v is not None else clim.get((d.month, d.day), 0)
            for name, need in (('start', FF_START), ('good', FF_GOOD), ('peak', FF_PEAK)):
                if name not in hit and tot >= need:
                    hit[name] = d
            d += timedelta(days=1)
        return hit

    past = []
    for y in years:
        h = walk(y, lambda d, y=y: by_year[y].get((d.month, d.day)))
        if 'peak' in h:
            past.append({'year': y, 'start': iso(h.get('start')), 'peak': iso(h['peak'])})

    # this year so far plus the 16-day forecast
    fc = om('https://api.open-meteo.com/v1/forecast', lat, lng, elev, past_days=92, forecast_days=16,
            daily='temperature_2m_max,temperature_2m_min,soil_temperature_0_to_7cm_mean')['daily']
    known = {}
    for t, hi, lo in zip(fc['time'], fc['temperature_2m_max'], fc['temperature_2m_min']):
        known[date.fromisoformat(t)] = mgdd(hi, lo)
    # archive covers older days of this season (the forecast only looks back 92 days)
    if TODAY >= date(yr, 3, 1) and TODAY - date(yr, 3, 1) > timedelta(days=85):
        try:
            a = om('https://archive-api.open-meteo.com/v1/archive', lat, lng, elev,
                   start_date=f'{yr}-03-01', end_date=iso(TODAY - timedelta(days=85)),
                   daily='temperature_2m_max,temperature_2m_min')['daily']
            for t, hi, lo in zip(a['time'], a['temperature_2m_max'], a['temperature_2m_min']):
                known.setdefault(date.fromisoformat(t), mgdd(hi, lo))
        except Exception:
            traceback.print_exc()

    # which season are we counting toward? After July it is next year's
    sy = yr if TODAY < date(yr, 8, 1) else yr + 1
    fc_end = max(known) if known else TODAY
    hit = walk(sy, lambda d: known.get(d) if d <= fc_end else None)
    so_far = 0.0
    d = date(sy, 3, 1)
    while d <= min(TODAY, date(sy, 7, 31)):
        v = known.get(d)
        so_far += v if v is not None else clim.get((d.month, d.day), 0)
        d += timedelta(days=1)

    def doy_avg(key):
        ds = [date.fromisoformat(p[key]) for p in past if p.get(key)]
        if not ds:
            return None
        n = sum(x.timetuple().tm_yday for x in ds) / len(ds)
        return date(sy, 1, 1) + timedelta(days=round(n) - 1)

    ff = {
        'season': sy,
        'counting': TODAY >= date(sy, 3, 1),
        'gdd': round(so_far, 1),
        'need_start': FF_START, 'need_peak': FF_PEAK,
        'start': iso(hit.get('start')), 'good': iso(hit.get('good')), 'peak': iso(hit.get('peak')),
        'usual_start': iso(doy_avg('start')), 'usual_peak': iso(doy_avg('peak')),
        'past': past,
    }
    # the forecast reaches the date: more certain than an estimate from averages
    for k in ('start', 'peak'):
        ff[k + '_firm'] = bool(hit.get(k) and hit[k] <= fc_end)

    # ---- spring wildflowers from soil warmth at a low cove
    clat, clng, celev = COVE
    soil_h = om('https://archive-api.open-meteo.com/v1/archive', clat, clng, celev,
                start_date=f'{years[0]}-02-01', end_date=f'{years[-1]}-05-31',
                hourly='soil_temperature_0_to_7cm')['hourly']
    daily_soil = {}
    for t, v in zip(soil_h['time'], soil_h['soil_temperature_0_to_7cm']):
        if v is not None:
            daily_soil.setdefault(t[:10], []).append(v)
    daily_soil = {date.fromisoformat(k): sum(v) / len(v) for k, v in daily_soil.items()}

    def warm_day(days):
        """First day from Feb 15 the 7-day average soil temp reaches 50 F."""
        ds = sorted(d for d in days if (d.month, d.day) >= (2, 15) and d.month <= 5)
        for d in ds:
            wk = [days.get(d - timedelta(days=i)) for i in range(7)]
            if None not in wk and sum(wk) / 7 >= 50:
                return d
        return None

    bloom_past = []
    for y in years:
        w = warm_day({d: v for d, v in daily_soil.items() if d.year == y})
        if w:
            bloom_past.append({'year': y, 'start': iso(w)})
    by = yr if TODAY < date(yr, 6, 1) else yr + 1
    usual = None
    if bloom_past:
        n = sum(date.fromisoformat(p['start']).timetuple().tm_yday for p in bloom_past) / len(bloom_past)
        usual = date(by, 1, 1) + timedelta(days=round(n) - 1)
    # soil right now (cove) and this spring's warm-up date if it already happened
    cs = om('https://api.open-meteo.com/v1/forecast', clat, clng, celev, past_days=92, forecast_days=3,
            hourly='soil_temperature_6cm')['hourly']
    cur = {}
    for t, v in zip(cs['time'], cs['soil_temperature_6cm']):
        if v is not None:
            cur.setdefault(date.fromisoformat(t[:10]), []).append(v)
    cur = {d: sum(v) / len(v) for d, v in cur.items()}
    week = [cur.get(TODAY - timedelta(days=i)) for i in range(7)]
    week = [v for v in week if v is not None]
    started = warm_day({d: v for d, v in cur.items() if d.year == by}) if TODAY.year == by else None
    blooms = {
        'season': by,
        'soil_now': round(cur.get(TODAY), 1) if cur.get(TODAY) is not None else None,
        'soil_week': round(sum(week) / len(week), 1) if week else None,
        'need': 50,
        'started': iso(started),
        'usual_start': iso(usual),
        # the first ones (hepatica, bloodroot) open as the soil warms; trillium time in the
        # low coves peaks about five weeks later, the higher slopes into May
        'usual_peak': iso(usual + timedelta(days=35)) if usual else None,
        'past': bloom_past,
    }
    return ff, blooms


# ---------------------------------------------------------------- fishing
BBOX = '-84.10,35.40,-82.95,36.05'  # the park and the valleys around it
# the gauges worth fishing near, with plain names; big lowland rivers and the paper-mill reach are left out
NAMES = {
    '03469251': ('West Prong, Gatlinburg', 'Trout stream in the park'),
    '03497300': ('Little River, Townsend', 'Trout stream in the park'),
    '03460000': ('Cataloochee Creek', 'Trout stream in the park'),
    '03512000': ('Oconaluftee River', 'Trout water, Cherokee'),
    '03513000': ('Tuckasegee River, Bryson City', 'Trout and smallmouth'),
    '0351706800': ('Cheoah River', 'Trout water below the dam'),
    '03470000': ('Little Pigeon, Sevierville', 'Smallmouth and stocked trout'),
    '03498500': ('Little River, Maryville', 'Smallmouth bass'),
    '03459500': ('Pigeon River, Hepco', 'Trout water'),
}


def fishing(prev):
    url = ('https://waterservices.usgs.gov/nwis/iv/?format=json&siteType=ST&siteStatus=active'
           f'&bBox={BBOX}&parameterCd=00010,00060&period=PT6H')
    ts = getj(url, 40)['value']['timeSeries']
    sites = {}
    for s in ts:
        si = s['sourceInfo']
        code = si['siteCode'][0]['value']
        p = s['variable']['variableCode'][0]['value']
        vals = [v for v in s['values'][0]['value'] if v.get('value') not in (None, '', '-999999')]
        if not vals:
            continue
        g = sites.setdefault(code, {'id': code, 'name': si['siteName'],
                                    'lat': si['geoLocation']['geogLocation']['latitude'],
                                    'lng': si['geoLocation']['geogLocation']['longitude']})
        nums = [float(v['value']) for v in vals]
        if p == '00060':
            g['cfs'] = nums[-1]
            g['cfs3h'] = nums[max(0, len(nums) - 13)]  # 15-minute readings: 12 back is 3 hours
            g['t'] = vals[-1]['dateTime']
        elif p == '00010':
            g['tempF'] = round(nums[-1] * 9 / 5 + 32, 1)
            g['tempT'] = vals[-1]['dateTime']
    sites = {k: v for k, v in sites.items() if 'cfs' in v}

    sites = {k: v for k, v in sites.items() if k in NAMES}
    med = medians(list(sites))
    # gauges with no thermometer borrow the nearest one's water temperature (marked as about)
    have = [g for g in sites.values() if g.get('tempF') is not None]
    for g in sites.values():
        if g.get('tempF') is None and have:
            n = min(have, key=lambda h: (h['lat'] - g['lat']) ** 2 + ((h['lng'] - g['lng']) * 0.81) ** 2)
            if ((n['lat'] - g['lat']) ** 2 + ((n['lng'] - g['lng']) * 0.81) ** 2) ** 0.5 < 0.4:
                g['tempF'], g['tempFrom'] = n['tempF'], NAMES[n['id']][0]
    out = []
    for g in sites.values():
        m = (med.get(g['id']) or {}).get(f'{TODAY.month}-{TODAY.day}')
        r = g['cfs'] / m if m else None
        rise = g['cfs'] / g['cfs3h'] if g.get('cfs3h') else 1
        sc, why = score(g.get('tempF'), r, rise, bass=NAMES[g['id']][1] == 'Smallmouth bass')
        out.append({k: g.get(k) for k in ('id', 'lat', 'lng', 'cfs', 'tempF', 'tempFrom', 't')} |
                   {'name': NAMES[g['id']][0], 'kind': NAMES[g['id']][1]} |
                   {'median': m, 'ratio': round(r, 2) if r else None, 'rise': round(rise, 2), 'score': sc, 'why': why})
    out.sort(key=lambda x: (x['tempF'] is None, -(x['score'] or 0)))
    return out


def medians(ids):
    """Each gauge's median flow for every day of the year, from USGS daily statistics.
    The statistics service is slow (several seconds a gauge), so the whole year is kept
    in its own file (not downloaded by the app) and refreshed monthly, in parallel."""
    path = os.path.join(OUT, 'fish_medians.json')
    try:
        c = json.load(open(path))
    except Exception:
        c = {'v': {}, 'got': {}, 'tried': {}}
    now = time.time()
    need = [i for i in ids if now - c['got'].get(i, 0) > 30 * 86400 and now - c['tried'].get(i, 0) > 6 * 3600]

    def one(sid):
        rdb = get('https://waterservices.usgs.gov/nwis/stat/?format=rdb&statReportType=daily&statTypeCd=median'
                  f'&parameterCd=00060&sites={sid}', 25)
        hdr, v = None, {}
        for line in rdb.splitlines():
            if line.startswith('#') or not line.strip():
                continue
            cols = line.split('\t')
            if hdr is None:
                hdr = cols
                continue
            if cols[0].endswith('s') and cols[0][:-1].isdigit():
                continue  # the column-width row
            r = dict(zip(hdr, cols))
            try:
                v[f"{int(r['month_nu'])}-{int(r['day_nu'])}"] = float(r.get('p50_va') or 'nan')
            except (KeyError, ValueError):
                pass
        return {k: x for k, x in v.items() if not math.isnan(x)}

    if need:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=6) as ex:
            for sid, fut in [(i, ex.submit(one, i)) for i in need]:
                c['tried'][sid] = now
                try:
                    v = fut.result(timeout=40)
                    if v:
                        c['v'][sid], c['got'][sid] = v, now
                except Exception as e:
                    print('no median for', sid, e)
        json.dump(c, open(path, 'w'), separators=(',', ':'))
    return c['v']


def score(tF, ratio, rise, bass=False):
    """0 to 10 for trout fishing (or smallmouth bass). Water temperature matters most, then flow."""
    why = []
    if bass and tF is not None:
        ts = 10 if 62 <= tF <= 78 else 7 if 55 <= tF < 62 or 78 < tF <= 82 else 4 if 48 <= tF < 55 else 2
        why.append({10: 'bass are active', 7: 'bass are fairly active', 4: 'cool water, bass slow', 2: 'cold water, bass hold deep'}[ts])
    elif tF is None:
        ts = None
    elif 50 <= tF <= 64:
        ts = 10; why.append('water temperature is just right for trout')
    elif 45 <= tF < 50:
        ts = 7; why.append('cool water, trout a little slow')
    elif 64 < tF <= 67:
        ts = 7; why.append('warm water, fish early or late')
    elif 40 <= tF < 45:
        ts = 4; why.append('cold water, trout sluggish: fish slow and deep midday')
    elif 67 < tF <= 70:
        ts = 3; why.append('water getting too warm, go easy on the fish')
    elif tF < 40:
        ts = 2; why.append('very cold water')
    else:
        ts = 1; why.append('too warm: trout are stressed, give them a break')
    if ratio is None:
        fs = None
    elif ratio > 2.5 or rise > 1.5:
        fs = 1; why.append('high and muddy after rain')
    elif ratio > 1.6 or rise > 1.2:
        fs = 5; why.append('running high')
    elif ratio < 0.45:
        fs = 5; why.append('low and clear, fish are spooky')
    elif ratio < 0.7:
        fs = 8; why.append('a bit low and clear')
    else:
        fs = 10; why.append('normal flow')
    if ts is None and fs is None:
        return None, why
    if ts is None:
        s = fs * 0.8
    elif fs is None:
        s = ts
    else:
        # good flow can't make up for water that's too cold or warm for the fish
        s = min(0.7 * ts + 0.3 * fs, ts)
        if fs == 1:
            s = min(s, 2)
    return round(max(0, min(10, s))), why


# ---------------------------------------------------------------- Dollywood
DOLLYWOOD = 55  # queue-times.com park id
TPW = 'https://api.themeparks.wiki/v1/entity/'
TPW_PARK = '7502308a-de08-41a3-b997-961f8275ab3c'  # ThemeParks.wiki: Dollywood


def norm(name):
    """'Thunderhead ®' / 'The Scrambler' / 'Frogs & Fireflies' -> a key both sources share."""
    n = name.lower().replace('&', 'and').replace('\u00ae', '').replace('\u2122', '')
    n = ''.join(ch for ch in n if ch.isalnum() or ch == ' ').split()
    return ' '.join(w for w in n if w != 'the')


def dolly_meta():
    """Every ride, show and place to eat with its spot in the park, ride type and height rule.
    These hardly change, so they are kept in dolly_meta.json and refreshed weekly."""
    path = os.path.join(OUT, 'dolly_meta.json')
    try:
        m = json.load(open(path))
        if time.time() - m.get('got', 0) < 7 * 86400 and m.get('items'):
            return m['items']
    except Exception:
        pass
    ch = getj(TPW + TPW_PARK + '/children', 30)['children']
    items = {}
    for c in ch:
        loc = c.get('location') or {}
        items[c['id']] = {'n': c['name'], 'k': c['entityType'], 'lng': loc.get('longitude'), 'lat': loc.get('latitude')}
    rides = [i for i, c in items.items() if c['k'] == 'ATTRACTION']
    from concurrent.futures import ThreadPoolExecutor

    def one(i):
        return i, getj(TPW + i, 20)
    with ThreadPoolExecutor(max_workers=8) as ex:
        for fut in [ex.submit(one, i) for i in rides]:
            try:
                i, e = fut.result(timeout=40)
                if e.get('minimumHeight'):
                    items[i]['cm'] = e['minimumHeight']
                if e.get('attractionType'):
                    items[i]['type'] = e['attractionType']
            except Exception as e:
                print('dolly entity', e)
    json.dump({'got': time.time(), 'items': items}, open(path, 'w'), separators=(',', ':'))
    return items


def dollywood(prev):
    stamp = NOW.isoformat(timespec='seconds')
    old = (prev or {}).get('dollywood') or {}
    # waits and open/closed from Queue-Times (their credit is shown in the app)
    qt = {}
    try:
        j = getj(f'https://queue-times.com/parks/{DOLLYWOOD}/queue_times.json', 25)
        for land in j.get('lands', []) + [{'name': '', 'rides': j.get('rides', [])}]:
            for r in land.get('rides', []):
                qt[norm(r['name'])] = {'land': land['name'], 'open': bool(r.get('is_open')), 'w': r.get('wait_time'), 't': r.get('last_updated')}
    except Exception as e:
        print('queue-times', e)
    # status (operating, down, closed for refurbishment), waits, showtimes from ThemeParks.wiki
    live = {}
    try:
        for x in getj(TPW + TPW_PARK + '/live', 25).get('liveData', []):
            live[x['id']] = x
    except Exception as e:
        print('themeparks live', e)
    # opening hours for the next week, every 6 hours
    hours = old.get('hours')
    if not hours or not old.get('hoursT') or (NOW - datetime.fromisoformat(old['hoursT'])).total_seconds() > 6 * 3600:
        try:
            sc = getj(TPW + TPW_PARK + '/schedule', 25).get('schedule', [])
            hours = [{'d': s['date'], 'type': s['type'], 'open': s.get('openingTime'), 'close': s.get('closingTime')}
                     for s in sc if s.get('date', '') >= iso(TODAY)][:21]
            old['hoursT'] = stamp
        except Exception as e:
            print('themeparks schedule', e)
    try:
        meta = dolly_meta()
    except Exception as e:
        print('themeparks children', e)
        meta = {}
    if not qt and not live:
        raise RuntimeError('no Dollywood source answered')

    # today's longest wait per ride, and the park's average through the day
    day = iso(TODAY)
    today = next((h for h in (hours or []) if h['d'] == day and h['type'] == 'OPERATING'), None)
    # after hours a ride can be left marked open in the feeds; the park's own hours win
    in_hours = (bool(today and today['open'] and today['close'] and
                     datetime.fromisoformat(today['open']) - timedelta(minutes=30) <= NOW <= datetime.fromisoformat(today['close']) + timedelta(minutes=30))
                if hours else True)
    peak = old.get('peak') if old.get('day') == day else {}
    trend = old.get('trend') if old.get('day') == day else []
    rides, seen = [], set()
    for i, m in meta.items():
        if m['k'] != 'ATTRACTION' or m.get('lng') is None:
            continue  # areas like "Wildwood Grove" have no spot of their own
        key = norm(m['n'])
        q, lv = qt.get(key, {}), live.get(i, {})
        st = lv.get('status') or ('OPERATING' if q.get('open') else 'CLOSED' if q else None)
        w = q.get('w') if q else None
        sb = ((lv.get('queue') or {}).get('STANDBY') or {}).get('waitTime')
        if w is None and sb is not None:
            w = sb
        op = (bool(q.get('open')) if q else st == 'OPERATING') and in_hours
        if op and w is not None:
            peak[key] = max(peak.get(key, 0), int(w))
        rides.append({'n': m['n'], 'land': q.get('land', ''), 'open': op, 'st': st, 'w': w if op else None,
                      'max': peak.get(key), 'in': round(m['cm'] / 2.54) if m.get('cm') else None,
                      'type': m.get('type'), 'lng': round(m['lng'], 6), 'lat': round(m['lat'], 6),
                      't': q.get('t') or lv.get('lastUpdated')})
        seen.add(key)
    for key, q in qt.items():  # a ride Queue-Times knows that has no map spot yet
        if key not in seen:
            op = q['open'] and in_hours
            rides.append({'n': key.title(), 'land': q['land'], 'open': op, 'st': None, 'w': q['w'] if op else None,
                          'max': peak.get(key), 'in': None, 'type': None, 'lng': None, 'lat': None, 't': q['t']})
    open_ = [r for r in rides if r['open']]
    avg = round(sum(r['w'] or 0 for r in open_) / len(open_)) if open_ else None
    if avg is not None and (not trend or trend[-1][0] != stamp[11:16]):
        trend = (trend + [[stamp[11:16], avg]])[-120:]

    # shows with today's times (ThemeParks.wiki only lists times on days they run)
    shows = []
    for i, m in meta.items():
        if m['k'] != 'SHOW':
            continue
        times = sorted({s['startTime'] for s in (live.get(i, {}).get('showtimes') or []) if s.get('startTime', '').startswith(day)})
        if times:
            shows.append({'n': m['n'], 'times': times, 'lng': m.get('lng'), 'lat': m.get('lat')})
    shows.sort(key=lambda x: x['times'][0])
    food = sorted({m['n'] for m in meta.values() if m['k'] == 'RESTAURANT'})

    return {'t': stamp, 'park': 'Dollywood', 'open': bool(open_), 'avg': avg,
            'rides': sorted(rides, key=lambda r: (r['land'], r['n'])), 'shows': shows, 'food': food,
            'hours': hours or [], 'hoursT': old.get('hoursT'), 'day': day, 'peak': peak, 'trend': trend,
            'credit': 'Powered by Queue-Times.com', 'creditUrl': 'https://queue-times.com/',
            'credit2': 'ThemeParks.wiki', 'credit2Url': 'https://themeparks.wiki/'}


# ---------------------------------------------------------------- main
def main():
    try:
        prev = json.load(open(PATH))
    except Exception:
        prev = {}
    out = dict(prev)
    stamp = NOW.isoformat(timespec='seconds')
    log = {}

    def part(name, every, fn):
        old = prev.get(name)
        if old and age_min(old) < every and not os.environ.get('FORCE'):
            log[name] = 'fresh'
            return
        try:
            out[name] = fn()
            log[name] = 'ok'
            out['t'] = stamp
            json.dump(out, open(PATH, 'w'), separators=(',', ':'))  # save as we go, in case the step runs out of time
        except Exception as e:
            traceback.print_exc()
            log[name] = f'failed: {e}'

    def do_season():
        ff, bl = season(prev)
        out['blooms'] = {'t': stamp, **bl}
        return {'t': stamp, **ff}

    def do_fish():
        out.pop('medians', None)  # older files kept them here
        return {'t': stamp, 'items': fishing(prev)}

    part('dollywood', 0, lambda: dollywood(prev))  # quickest first
    part('fishing', 19, do_fish)
    part('fireflies', 6 * 60, do_season)
    out['t'] = stamp
    json.dump(out, open(PATH, 'w'), separators=(',', ':'))
    print('outdoors.json', log, os.path.getsize(PATH), 'bytes')


if __name__ == '__main__':
    main()
