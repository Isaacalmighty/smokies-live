#!/usr/bin/env python3
"""Smokies Live feed refresher.

Runs on a GitHub Actions schedule. Fetches public feeds that browsers can't
read directly (no CORS) or that need light processing, and writes small JSON
files the app reads from the `feeds` branch. Standard library only.

Every source is optional: a failure is logged in status.json and the last good
file is kept, so the app never goes blank because one site hiccuped.

Alerts are the exception: nothing older than a day stays in our system. A fire
detection older than 24 hours is dropped, and every road or park alert is
stamped with when we last saw it at its source ('seen'); the app hides any that
the source hasn't confirmed in the last day. One that is still active is simply
picked up again on the next run.
"""
import csv, gzip, html, html.entities, io, json, os, re, sys, time, traceback
import urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import xml.etree.ElementTree as ET

OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))
BBOX = (-84.25, 35.30, -82.90, 36.20)  # w, s, e, n: the park, Sevier County and nearby towns, Knoxville and Farragut, Newport, north to Strawberry Plains, Dandridge and Jefferson City
UA = 'SmokiesLive/1.0 (+https://github.com/Isaacalmighty/smokies-live)'
NOW = datetime.now(timezone.utc)
status = {'updated': NOW.isoformat(timespec='seconds'), 'sources': {}}
PROBE = os.environ.get('PROBE') == '1'
ALERT_MAX = timedelta(hours=24)  # how long an alert may stay in our system without its source confirming it again


def get(url, headers=None, timeout=25, raw=False):
    h = {'User-Agent': UA, 'Accept': '*/*', 'Accept-Encoding': 'gzip'}
    if headers: h.update(headers)
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
        if r.headers.get('Content-Encoding') == 'gzip': data = gzip.decompress(data)
        if raw: return data, r.status, dict(r.headers)
        return data


def note(name, ok, n=0, err=None, sample=None, url=None):
    s = {'ok': ok, 'count': n}
    if err: s['error'] = str(err)[:300]
    if url: s['url'] = url
    if sample is not None and PROBE: s['sample'] = sample[:1500]
    status['sources'][name] = s
    print(('OK  ' if ok else 'ERR ') + name, n, err or '', flush=True)


def save(name, obj):
    with open(os.path.join(OUT, name), 'w') as f: json.dump(obj, f, separators=(',', ':'))


def in_bbox(lng, lat, pad=0.0):
    return BBOX[0] - pad <= lng <= BBOX[2] + pad and BBOX[1] - pad <= lat <= BBOX[3] + pad


# ---------------------------------------------------------------- places
GAZ = json.load(open(os.path.join(HERE, 'gazetteer.json')))  # [name, lng, lat, kind, priority, current name if renamed], longest first
GAZ_RE = [(re.compile(r'(?<![\w\'])' + re.escape(g[0]) + r'(?![\w])'), g[5] if len(g) > 5 else g[0], g[1], g[2], g[3], g[4]) for g in GAZ]
TRUSTED = re.compile(r'Mountain Press|Plain ?Talk|Standard Banner|Citizen Tribune|Jefferson County Post|WBIR|WATE|WVLT|Knox ?News|News Sentinel|Smoky Mountain News|Smoky Mountain Times|Citizen[- ]Times|Daily Times|Cherokee One Feather|WLOS|WJHL|Tennessee Lookout|Tennessean|AP News|Associated Press|National Park Service|NPS\.gov|City of|County|Blue Ridge Public Radio|WUOT|Cardinal & Pine|Asheville|Knoxville|Tennessee|Gatlinburg|Pigeon Forge|Sevier', re.I)
LOCAL_WORDS = re.compile(r'Sevier|Gatlinburg|Pigeon Forge|Sevierville|Smoky|Smokies|Kodak|Seymour|Wears Valley|Townsend|Cosby|Pittman|Cherokee|Bryson|Cades Cove|Dollywood|LeConte|Le Conte|Newfound|Dandridge|Strawberry Plains|Jefferson City|Jefferson County|Douglas Lake|Douglas Dam|New Market|White Pine|Mascot|Knoxville|Knox County|Farragut|Fountain City|Newport|Cocke County|Parrottsville', re.I)


def geotag(*texts):
    """Find the most specific known place named in the text."""
    best = None
    t = ' '.join(x for x in texts if x)
    for rx, n, lng, lat, kind, pri in GAZ_RE:
        if rx.search(t):
            score = pri * 100 + len(n)
            if not best or score > best[0]: best = (score, {'name': n, 'lng': lng, 'lat': lat, 'kind': kind})
    return best[1] if best else None


def clean(s, n=280):
    if not s: return ''
    s = re.sub(r'<[^>]+>', ' ', html.unescape(s))
    s = re.sub(r'\s+', ' ', s).strip()
    return s if len(s) <= n else s[:n].rsplit(' ', 1)[0] + '…'


def when(s):
    if not s: return None
    for f in (lambda x: parsedate_to_datetime(x), lambda x: datetime.fromisoformat(x.replace('Z', '+00:00'))):
        try:
            d = f(s.strip())
            if d.tzinfo is None: d = d.replace(tzinfo=timezone.utc)
            return d.astimezone(timezone.utc).isoformat(timespec='seconds')
        except Exception: pass
    return None


NS = {'media': 'http://search.yahoo.com/mrss/', 'atom': 'http://www.w3.org/2005/Atom', 'content': 'http://purl.org/rss/1.0/modules/content/', 'dc': 'http://purl.org/dc/elements/1.1/'}


def parse_feed(data):
    try:
        root = ET.fromstring(data)
    except ET.ParseError:  # common feed sloppiness: bare ampersands and control characters
        t = data.decode('utf8', 'replace')
        t = re.sub(r'&(?!(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);)', '&amp;', t)
        # HTML names like &nbsp; or &rsquo; aren't XML: turn them into numbers XML understands
        t = re.sub(r'&([a-zA-Z][a-zA-Z0-9]*);', lambda m: m.group(0) if m.group(1) in ('amp', 'lt', 'gt', 'quot', 'apos') else (f'&#{html.entities.name2codepoint[m.group(1)]};' if m.group(1) in html.entities.name2codepoint else '&amp;' + m.group(1) + ';'), t)
        t = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', t)
        root = ET.fromstring(t.encode('utf8'))
    items = []
    for it in root.iter('item'):
        g = lambda tag: (it.findtext(tag) or '').strip()
        img = None
        for m in it.findall('media:content', NS) + it.findall('media:thumbnail', NS) + it.findall('enclosure'):
            u = m.get('url')
            if u and (m.get('type', 'image').startswith('image') or m.tag.endswith('thumbnail')): img = u; break
        desc = g('description') or (it.findtext('content:encoded', namespaces=NS) or '')
        if not img:
            m = re.search(r'<img[^>]+src="([^"]+)"', desc)
            if m: img = html.unescape(m.group(1))
        src = it.find('source')
        items.append({'title': clean(g('title'), 200), 'link': g('link'), 'published': when(g('pubDate') or it.findtext('dc:date', namespaces=NS)),
                      'summary': clean(desc), 'img': img, 'via': src.text.strip() if src is not None and src.text else None})
    for e in root.findall('atom:entry', NS):
        link = e.find('atom:link', NS)
        items.append({'title': clean(e.findtext('atom:title', '', NS), 200), 'link': link.get('href') if link is not None else '',
                      'published': when(e.findtext('atom:updated', '', NS) or e.findtext('atom:published', '', NS)),
                      'summary': clean(e.findtext('atom:summary', '', NS) or e.findtext('atom:content', '', NS)), 'img': None, 'via': None})
    return items


# ---------------------------------------------------------------- news
NEWS = [
    # The Mountain Press rate-limits automated requests, so its stories come through Google News
    ('Google News', 'https://news.google.com/rss/search?q=site:themountainpress.com+when:7d&hl=en-US&gl=US&ceid=US:en'),
    ('WBIR 10News', 'https://www.wbir.com/feeds/syndication/rss/news/local'),
    ('WATE 6', 'https://www.wate.com/news/local-news/sevier-county/feed/'),
    ('WVLT', 'https://www.wvlt.tv/arc/outboundfeeds/rss/?outputType=xml'),
    ('Smoky Mountain News', 'https://www.smokymountainnews.com/news?format=feed&type=rss'),
    ('National Park Service', 'https://www.nps.gov/feeds/getNewsRSS.htm?id=grsm'),
    ('Google News', 'https://news.google.com/rss/search?q=%22Sevier+County%22+OR+Gatlinburg+OR+%22Pigeon+Forge%22+OR+Sevierville+when:7d&hl=en-US&gl=US&ceid=US:en'),
    ('Google News', 'https://news.google.com/rss/search?q=%22Great+Smoky+Mountains%22+when:7d&hl=en-US&gl=US&ceid=US:en'),
    ('Google News', 'https://news.google.com/rss/search?q=Dandridge+OR+%22Strawberry+Plains%22+OR+%22Jefferson+City%22+OR+%22Jefferson+County%22+Tennessee+OR+%22Douglas+Lake%22+OR+Kodak+Tennessee+when:7d&hl=en-US&gl=US&ceid=US:en'),
    ('Google News', 'https://news.google.com/rss/search?q=(Knoxville+OR+%22Knox+County%22)+Tennessee+when:2d&hl=en-US&gl=US&ceid=US:en'),
    ('Google News', 'https://news.google.com/rss/search?q=(Newport+OR+%22Cocke+County%22+OR+Parrottsville)+Tennessee+when:7d&hl=en-US&gl=US&ceid=US:en'),
]


def fetch_news():
    seen, out = set(), []
    for name, url in NEWS:
        key = name + ' ' + url.split('?')[0][-30:]
        try:
            items = parse_feed(get(url))
            n = 0
            for it in items:
                src = it.pop('via') or name
                if name == 'Google News' and ' - ' in it['title']:
                    it['title'], src = it['title'].rsplit(' - ', 1)
                    if not TRUSTED.search(src): continue  # skip content farms that Google News mixes in
                k = re.sub(r'\W+', '', it['title'].lower())[:80]
                if not it['title'] or k in seen: continue
                text = it['title'] + ' ' + it['summary']
                broad = name in ('WVLT', 'WBIR 10News', 'Google News')
                if broad and not LOCAL_WORDS.search(text): continue
                seen.add(k); n += 1
                it['source'] = src.strip()
                it['place'] = geotag(it['title'], it['summary'])
                it['id'] = k[:40]
                out.append(it)
            note('news:' + key, True, n, url=url, sample=None)
        except Exception as e:
            note('news:' + key, False, err=e, url=url)
    out.sort(key=lambda x: x['published'] or '', reverse=True)
    cutoff = (NOW - timedelta(days=10)).isoformat()
    out = [x for x in out if (x['published'] or NOW.isoformat()) >= cutoff][:120]
    if out: save('news.json', {'updated': NOW.isoformat(timespec='seconds'), 'items': out})
    return len(out)


# ---------------------------------------------------------------- events
EVENTS = [
    ('Gatlinburg', 'https://www.gatlinburg.com/event/rss/'),
    ('Pigeon Forge', 'https://www.mypigeonforge.com/event/rss/'),
    ('Sevierville', 'https://www.visitsevierville.com/event/rss/'),
    ('Google News', 'https://news.google.com/rss/search?q=(Gatlinburg+OR+%22Pigeon+Forge%22+OR+Sevierville)+(festival+OR+parade+OR+concert+OR+event)+when:14d&hl=en-US&gl=US&ceid=US:en'),
    ('Google News', 'https://news.google.com/rss/search?q=(Dandridge+OR+%22Strawberry+Plains%22+OR+%22Jefferson+City%22+OR+Kodak)+Tennessee+(festival+OR+parade+OR+concert+OR+event)+when:14d&hl=en-US&gl=US&ceid=US:en'),
    ('Google News', 'https://news.google.com/rss/search?q=(Knoxville+OR+Farragut+OR+Newport)+Tennessee+(festival+OR+parade+OR+concert+OR+event)+when:14d&hl=en-US&gl=US&ceid=US:en'),
]


EVENTY = re.compile(r'festival|parade|concert|fair\b|market|craft show|celebration|tournament|fireworks|tree lighting|lighting ceremony|christmas at|winterfest|homecoming|\bshow\b|races?\b|run\b|5k|rodeo|cook-?off|open house|santa|carol', re.I)
NOT_EVENT = re.compile(r'shoot|dead|death|killed|crash|arrest|missing|investigat|charged|police|sheriff|fire department|lawsuit|podcast|guide to|where to see|things to do|ultimate guide|up for .*award|traffic advisory|closure|closed', re.I)
MONTHS = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}
TIME_RE = re.compile(r'\b(\d{1,2})(?::(\d\d))?\s*(a\.?m\.?|p\.?m\.?)', re.I)


def ev_time(text):
    """'7:30 PM' style start time from free text, or None."""
    m = TIME_RE.search(text or '')
    if not m: return None
    h, mi, ap = int(m.group(1)), m.group(2) or '00', m.group(3).lower()[0]
    if not 1 <= h <= 12: return None
    return f'{h}:{mi} {"AM" if ap == "a" else "PM"}'


def ev_dates(it, published=None):
    """(start, end) as YYYY-MM-DD for a calendar item, or (None, None)."""
    m = re.search(r'(\d\d)/(\d\d)/(\d{4})\s+to\s+(\d\d)/(\d\d)/(\d{4})', it.get('summary') or '')
    if m: return f'{m[3]}-{m[1]}-{m[2]}', f'{m[6]}-{m[4]}-{m[5]}'
    m = re.search(r'\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s*(20\d\d))?', it.get('title') or '', re.I)
    if m:
        mo, d = MONTHS[m[1].lower()], int(m[2])
        base = published or NOW
        y = int(m[3]) if m[3] else base.year + (1 if mo < base.month - 1 else 0)
        try: day = datetime(y, mo, d).strftime('%Y-%m-%d')
        except ValueError: return None, None
        return day, day
    return None, None


def fetch_events():
    out, seen = [], set()
    for name, url in EVENTS:
        try:
            data = get(url)
            items = parse_feed(data)
            n = 0
            for it in items:
                src = it.pop('via') or name
                if name == 'Google News' and ' - ' in it['title']: it['title'], src = it['title'].rsplit(' - ', 1)
                if name == 'Google News' and not TRUSTED.search(src): continue
                k = re.sub(r'\W+', '', it['title'].lower())[:80]
                if not it['title'] or k in seen: continue
                pub = None
                try: pub = datetime.fromisoformat(it['published']) if it.get('published') else None
                except ValueError: pass
                start, end = ev_dates(it, pub)
                if name == 'Google News':  # news search mixes in crime and roundups: keep real happenings with a date
                    if not start or not EVENTY.search(it['title']) or NOT_EVENT.search(it['title']): continue
                seen.add(k); n += 1
                it['summary'] = re.sub(r'^\d\d/\d\d/\d{4}\s+to\s+\d\d/\d\d/\d{4}\s*-\s*', '', it['summary'] or '')
                it['start'], it['end'], it['time'] = start, end, ev_time(it['title'] + ' ' + it['summary'])
                it['source'] = src; it['place'] = geotag(it['title'], it['summary']) or (geotag(name) if name != 'Google News' else None); it['id'] = k[:40]
                out.append(it)
            note('events:' + name, True, n, url=url, sample=data[:1500].decode('utf8', 'replace'))
        except Exception as e:
            note('events:' + name, False, err=e, url=url)
    try:  # NPS events (DEMO_KEY is rate limited but enough for this schedule)
        key = os.environ.get('NPS_API_KEY') or 'DEMO_KEY'
        j = json.loads(get(f'https://developer.nps.gov/api/v1/events?parkCode=grsm&pageSize=50&api_key={key}'))
        n = 0
        for e in j.get('data', []):
            lat, lng = e.get('latitude'), e.get('longitude')
            place = {'name': e.get('location') or 'Great Smoky Mountains', 'lng': float(lng), 'lat': float(lat), 'kind': 'nps'} if lat and lng else geotag(e.get('location', ''), e.get('title', ''))
            dates = sorted(d for d in (e.get('dates') or []) if re.match(r'\d{4}-\d\d-\d\d$', str(d)))
            times = e.get('times') or []
            t0 = (times[0] or {}).get('timestart') if times else None
            out.append({'id': 'nps' + str(e.get('id'))[:20], 'title': clean(e.get('title'), 200), 'link': e.get('infourl') or e.get('url') or 'https://www.nps.gov/grsm/planyourvisit/calendar.htm',
                        'summary': clean(e.get('description')), 'published': None, 'start': dates[0] if dates else e.get('datestart'), 'end': dates[-1] if dates else e.get('dateend'),
                        'dates': dates[:60], 'times': times, 'time': ev_time(t0) if t0 else None, 'source': 'National Park Service', 'place': place, 'img': None})
            n += 1
        note('events:nps', True, n)
    except Exception as e:
        note('events:nps', False, err=e)
    today = NOW.astimezone(timezone(timedelta(hours=-5))).strftime('%Y-%m-%d')
    out = [x for x in out if not x.get('end') or x['end'] >= today]  # finished events drop off
    out.sort(key=lambda x: x.get('start') or '9999')
    if out: save('events.json', {'updated': NOW.isoformat(timespec='seconds'), 'items': out[:120]})
    return len(out)


# ---------------------------------------------------------------- cameras
# Every camera is checked on each run from GitHub's servers: a camera only reaches the map if its
# picture is fresh (or its live video / page answers). Dead or frozen cameras drop off by themselves.
TOWNS = [('Gatlinburg', -83.5102, 35.7143), ('Pigeon Forge', -83.5549, 35.7884), ('Sevierville', -83.5619, 35.8681), ('Kodak', -83.6176, 35.9748),
         ('Seymour', -83.7749, 35.8865), ('Strawberry Plains', -83.6866, 36.0423), ('Dandridge', -83.4146, 36.0154), ('Jefferson City', -83.4924, 36.1223),
         ('Newport', -83.1871, 35.9668), ('Hartford', -83.1580, 35.8190), ('Cosby', -83.2290, 35.7840), ('Townsend', -83.7557, 35.6762),
         ('Maryville', -83.9705, 35.7565), ('Alcoa', -83.9738, 35.7898), ('Knoxville', -83.9207, 35.9606), ('West Knoxville', -84.0700, 35.9230),
         ('Farragut', -84.1535, 35.8845), ('Powell', -84.0310, 36.0315), ('Fountain City', -83.9238, 36.0368), ('Halls', -83.9330, 36.0820),
         ('Cherokee', -83.3157, 35.4743), ('Bryson City', -83.4482, 35.4313), ('Maggie Valley', -83.0979, 35.5187), ('Waynesville', -82.9907, 35.4887),
         ('Newfound Gap', -83.4255, 35.6111), ('Cades Cove', -83.8075, 35.6015), ('Look Rock', -83.9431, 35.6326), ('Purchase Knob', -83.0745, 35.5887)]


def near_town(lng, lat):
    import math
    best = min(TOWNS, key=lambda t: (t[1] - lng) ** 2 * math.cos(math.radians(lat)) ** 2 + (t[2] - lat) ** 2)
    return best[0]


def tdot_name(c):
    n = re.sub(r'\s+', ' ', c.get('name') or '').strip()
    road = c.get('route') or ''
    if not re.match(r'^(I-|SR-|US-|Alcoa|Pellissippi|Hall of Fame)', n) and road:  # 'At Midway Rd' -> 'I-40 at Midway Rd'
        n = road + ' ' + n[0].lower() + n[1:] if n else road
    n = re.sub(r'(\d+)\.\d Mile Marker', r'mile \1', n).replace(' @ ', ' at ').replace(' W/O ', ' west of ').replace(' E/O ', ' east of ').replace(' N/O ', ' north of ').replace(' S/O ', ' south of ')
    m = re.match(r'^I-40-(\d+)\.\d\w?$', n)
    if m: n = f'I-40 at mile {m.group(1)}'
    n = re.sub(r' at (East|West|North|South) of ', lambda m: ' ' + m.group(1).lower() + ' of ', n)
    n = re.sub(r'mile 0+(\d)', r'mile \1', n).replace('Tn River', 'Tennessee River').replace('Strawplains', 'Strawberry Plains').replace('I-140E-', 'I-140 at ')
    n = re.sub(r'^(I-\d+)(E|W)B? ', r'\1 ', n)
    return n


def check_cam(c):
    """Returns the camera with 'ok' set, after looking at what it actually serves right now."""
    try:
        if c.get('img'):
            data, code, hdr = get(c['img'], timeout=12, raw=True)
            ct = hdr.get('Content-Type', '')
            ok = code == 200 and ('image' in ct or data[:4] in (b'\x89PNG', b'\xff\xd8\xff\xe0', b'\xff\xd8\xff\xe1', b'\xff\xd8\xff\xdb')) and len(data) > 1500
            lm = hdr.get('Last-Modified')
            if ok and lm and c.get('still', True):
                try:
                    age = (NOW - parsedate_to_datetime(lm)).total_seconds() / 3600
                    c['age_h'] = round(age, 1)
                    if age > c.get('max_age_h', 12): ok = False; c['why'] = f'picture is {round(age)} hours old'
                except Exception: pass
            c['ok'] = ok
            if not ok and 'why' not in c: c['why'] = f'picture failed ({code}, {ct}, {len(data)} bytes)'
        elif c.get('yt'):  # the video must exist and allow embedding; if YouTube says whether it is live right now, it must be live
            get('https://www.youtube.com/oembed?format=json&url=' + urllib.parse.quote('https://www.youtube.com/watch?v=' + c['yt']), timeout=12)
            c['ok'] = True
            try:
                page = get('https://www.youtube.com/watch?v=' + c['yt'], timeout=15, headers={'Accept-Language': 'en-US'}).decode('utf8', 'replace')
                m = re.search(r'"playabilityStatus":\{"status":"(\w+)"', page)
                st = m.group(1) if m else ''
                # GitHub's servers often get YouTube's "confirm you're not a bot" page (LOGIN_REQUIRED): then oEmbed's answer stands
                if st in ('ERROR', 'UNPLAYABLE') or (st == 'OK' and '"isLiveNow":false' in page):
                    c['ok'] = False; c['why'] = f'YouTube stream is not live ({st})'
            except Exception: pass
        elif c.get('embed'):  # a camera player page the app shows inside the card: it must load and allow being shown on another site
            data, code, hdr = get(c['embed'], timeout=15, raw=True)
            h = {k.lower(): v for k, v in hdr.items()}
            xfo = (h.get('x-frame-options') or '').lower()
            fa = re.search(r'frame-ancestors([^;]*)', h.get('content-security-policy') or '')
            framable = not xfo and (not fa or '*' in fa.group(1) or 'smokieslive' in fa.group(1))
            c['ok'] = code < 400 and len(data) > 300 and framable
            if not c['ok']: c['why'] = f'player page {code}' + ('' if framable else ', will not show inside other sites')
        if c.get('ok') and c.get('video'):  # live video plays in the app only if the stream answers and allows other sites
            try:
                data, code, hdr = get(c['video'], timeout=10, raw=True, headers={'Origin': 'https://smokieslive.tech'})
                if not (code == 200 and b'#EXTM3U' in data[:200] and hdr.get('Access-Control-Allow-Origin') in ('*', 'https://smokieslive.tech')):
                    c['video'] = None
            except Exception:
                c['video'] = None
    except Exception as e:
        c['ok'] = False; c['why'] = str(e)[:120]
    return c


def windy_name(title, city):
    """Windy titles look like 'Gatlinburg › East: Great Smoky Mountains National Park - Tennessee, United States'; keep the readable part."""
    t = (title or '').strip()
    m = re.match(r'^(.*?)\s*›\s*([\w-]+)\s*(?::\s*(.*))?$', t)
    if m:
        place, way, rest = m.groups()
        t = rest or f'{place}, looking {way.lower().replace("-", " ")}'
    t = re.split(r'\s+-\s+(?:Tennessee|North Carolina)\b', t)[0]
    t = re.sub(r'^[^:]{1,30}:\s*', '', t) if ':' in t else t
    return clean(t or city or 'Webcam', 80)


def fetch_cameras(tdot_api):
    from concurrent.futures import ThreadPoolExecutor
    groups = {}
    # TDOT SmartWay highway cameras: from the TDOT data feed when a key is set, else TDOT's published camera list saved in the repo
    saved = json.load(open(os.path.join(HERE, 'tdot_cams.json')))
    known = {r['id']: r for r in saved}  # hand-checked names (exits and roads people know) and areas
    rows = tdot_api or saved
    groups['tdot'] = [{'id': r['id'], 'name': known.get(r['id'], {}).get('label') or tdot_name(r), 'spot': known.get(r['id'], {}).get('area'), 'lng': r['lng'], 'lat': r['lat'],
                       'img': r['img'], 'video': r.get('video'), 'still': True, 'max_age_h': 6,
                       'page': 'https://smartway.tn.gov/allcams/camera/' + r['id'].replace('tdot', ''), 'source': 'TDOT SmartWay', 'kind': 'road'} for r in rows if r.get('img') and in_bbox(r['lng'], r['lat'], 0.05)]
    note('cameras:tdot-list', True, len(groups['tdot']), url='TDOT data feed' if tdot_api else 'scripts/tdot_cams.json')
    # NC DOT cameras (I-40 through the Pigeon River gorge, US-19, US-441 Cherokee) when a free DriveNC key is set
    key = os.environ.get('DRIVENC_API_KEY')
    if key:
        try:
            j = json.loads(get('https://www.drivenc.gov/api/v2/get/cameras?format=json&key=' + urllib.parse.quote(key)))
            g = []
            for r in j:
                lat, lng = r.get('Latitude'), r.get('Longitude')
                if lat is None or not in_bbox(float(lng), float(lat), 0.05): continue
                for v in (r.get('Views') or [])[:1]:
                    if str(v.get('Status', '')).lower() not in ('enabled', 'active', ''): continue
                    g.append({'id': 'nc' + str(r.get('Id')), 'name': clean(r.get('Location') or r.get('Roadway') or 'NCDOT camera', 80), 'lng': float(lng), 'lat': float(lat),
                              'img': v.get('Url'), 'video': v.get('VideoUrl'), 'still': True, 'max_age_h': 6, 'source': 'NCDOT', 'kind': 'road', 'page': 'https://drivenc.gov/'})
            groups['ncdot'] = g
            note('cameras:ncdot', True, len(g))
        except Exception as e:
            note('cameras:ncdot', False, err=e)
    # National Park Service cameras (air quality stills refresh every 15 minutes)
    try:
        key = os.environ.get('NPS_API_KEY') or 'DEMO_KEY'
        j = json.loads(get(f'https://developer.nps.gov/api/v1/webcams?parkCode=grsm&api_key={key}'))
        LIVE_STILL = {'look rock': 'https://www.nps.gov/featurecontent/ard/webcams/images/grsmlarge.jpg',
                      'purchase knob': 'https://www.nps.gov/featurecontent/ard/webcams/images/grpklarge.jpg'}
        g, seen = [], set()
        for w in j.get('data', []):
            title = (w.get('title') or '').strip()
            if title in seen or str(w.get('status', '')).lower() == 'inactive': continue
            seen.add(title)
            lat, lng = w.get('latitude'), w.get('longitude')
            still = next((u for k, u in LIVE_STILL.items() if k in title.lower()), None)
            imgs = w.get('images') or []
            img = still or (imgs[0].get('url') if imgs else None)
            if img and img.startswith('/'): img = 'https://www.nps.gov' + img
            img = re.sub(r'^https://www\.nps\.gov(?=https?://)', '', img or '') or None
            if not (lat and lng): continue
            g.append({'id': 'nps' + str(w.get('id'))[:20], 'name': title.replace(' Webcam', ''), 'lng': float(lng), 'lat': float(lat), 'img': img, 'still': bool(still), 'max_age_h': 24,
                      'page': w.get('url'), 'source': 'National Park Service', 'kind': 'park'})
        groups['nps'] = g
        note('cameras:nps', True, len(g))
    except Exception as e:
        note('cameras:nps', False, err=e)
    # USGS river cameras, if any are put up in the area
    try:
        j = json.loads(get('https://api.waterdata.usgs.gov/nims/v0/cameras?returnFields=camId,camName,lat,lng,stateAbrv,hideCam,smallDir,newestImageDT'))
        g = []
        for r in j if isinstance(j, list) else j.get('data', []):
            try: lat, lng = float(r.get('lat')), float(r.get('lng'))
            except Exception: continue
            if r.get('hideCam') in (True, 'true', 1) or not in_bbox(lng, lat, 0.05) or not r.get('smallDir'): continue
            g.append({'id': 'usgs' + r['camId'][:40], 'name': clean(r.get('camName') or r['camId'].replace('_', ' '), 80), 'lng': lng, 'lat': lat,
                      'img': r['smallDir'] + r['camId'] + '_newest.jpg', 'still': True, 'max_age_h': 6, 'source': 'USGS river camera', 'kind': 'river',
                      'page': 'https://apps.usgs.gov/hivis/camera/' + r['camId']})
        groups['usgs'] = g
        note('cameras:usgs', True, len(g))
    except Exception as e:
        note('cameras:usgs', False, err=e)
    # Windy.com webcams, placed where Windy says each camera really is (needs a free WINDY_API_KEY from api.windy.com/keys)
    key = os.environ.get('WINDY_API_KEY')
    if key:
        try:
            g, off = [], 0
            while off < 500:
                q = f'bbox={BBOX[3]},{BBOX[2]},{BBOX[1]},{BBOX[0]}&limit=50&offset={off}&include=location,images,urls'
                j = json.loads(get('https://api.windy.com/webcams/api/v3/webcams?' + q, headers={'x-windy-api-key': key}))
                for w in j.get('webcams', []):
                    loc, wid = w.get('location') or {}, str(w.get('webcamId'))
                    try: lat, lng = float(loc['latitude']), float(loc['longitude'])
                    except Exception: continue
                    if w.get('status') != 'active' or not in_bbox(lng, lat): continue
                    g.append({'id': 'windy' + wid, 'name': windy_name(w.get('title'), loc.get('city')), 'lng': lng, 'lat': lat,
                              'img': f'https://images-webcams.windy.com/{wid[-2:]}/{wid}/current/full/{wid}.jpg', 'still': True, 'max_age_h': 24,
                              'page': ((w.get('urls') or {}).get('detail')) or 'https://www.windy.com/webcams/' + wid, 'source': 'Windy.com webcams', 'kind': 'view'})
                off += 50
                if off >= int(j.get('total') or 0): break
            groups['windy'] = g
            note('cameras:windy', True, len(g))
        except Exception as e:
            note('cameras:windy', False, err=e)
    # hand-picked public webcams (scripts/cams.json): a still picture, a YouTube live stream, or a link to the operator's page
    try:
        g = []
        for c in json.load(open(os.path.join(HERE, 'cams.json'))):
            if c.get('off'): continue
            if c.get('windy'): continue  # Windy cams only come from Windy's own list (above), which gives each one's true spot
            g.append({'id': c['id'], 'name': c['name'], 'lng': c['lng'], 'lat': c['lat'], 'img': c.get('img'), 'yt': c.get('yt'), 'embed': c.get('embed'), 'still': bool(c.get('img')), 'max_age_h': c.get('max_age_h', 24),
                      'page': c['url'], 'source': c.get('operator') or 'Webcam', 'spot': c.get('spot'), 'kind': c.get('kind', 'view')})
        groups['curated'] = g
    except Exception as e:
        note('cameras:curated', False, err=e)
    every = [c for g in groups.values() for c in g]
    with ThreadPoolExecutor(16) as ex: list(ex.map(check_cam, every))
    out = []
    for name, g in groups.items():
        good = [c for c in g if c.get('ok')]
        # if nearly everything in a group failed at once, the check itself probably hiccuped: keep the group rather than empty the map
        keep = good if (len(good) >= len(g) * 0.3 or len(g) < 3) else g
        status['sources']['cameras:check:' + name] = {'ok': True, 'count': len(good), 'of': len(g), 'dropped': [f"{c['name']}: {c.get('why', 'no answer')}" for c in g if not c.get('ok')][:40]}
        print('CAMS', name, len(good), 'of', len(g), flush=True)
        out += keep
    for c in out:
        c['area'] = (c.get('spot') if c.get('kind') == 'road' else None) or near_town(c['lng'], c['lat'])  # list groups by town; the card shows the exact spot
        c['live'] = bool(c.get('video') or c.get('yt'))
        for k in ('ok', 'why', 'max_age_h', 'age_h'): c.pop(k, None)
        for k in [k for k, v in c.items() if v in (None, '', False)]: c.pop(k)
    return out


# ---------------------------------------------------------------- traffic and cameras
def fetch_traffic():
    incidents, cameras, tdot_api = [], [], []
    key = os.environ.get('TDOT_API_KEY')
    base = 'https://www.tdot.tn.gov/opendata/api/public/'
    for kind in ('RoadwayIncidents', 'RoadwayOperations', 'RoadwaySpecialEvents', 'RoadwayCameras'):
        url = base + kind
        try:
            data = get(url, headers={'ApiKey': key} if key else None)
            j = json.loads(data)
            rows = j if isinstance(j, list) else j.get('data') or j.get('features') or []
            n = 0
            for r in rows:
                p = r.get('properties', r) if isinstance(r, dict) else {}
                lat = p.get('lat') or p.get('latitude') or p.get('Latitude') or (p.get('location') or {}).get('lat')
                lng = p.get('lng') or p.get('lon') or p.get('longitude') or p.get('Longitude') or (p.get('location') or {}).get('lng')
                if lat is None and isinstance(r, dict) and r.get('geometry'):
                    c = r['geometry'].get('coordinates')
                    while isinstance(c, list) and c and isinstance(c[0], list): c = c[0]
                    if c: lng, lat = c[0], c[1]
                try: lat, lng = float(lat), float(lng)
                except Exception: continue
                if not in_bbox(lng, lat, 0.15): continue
                n += 1
                if kind == 'RoadwayCameras':
                    if str(p.get('active', 'true')).lower() == 'false': continue
                    tdot_api.append({'id': 'tdot' + str(p.get('id') or p.get('cameraId') or n), 'name': (p.get('title') or p.get('name') or p.get('description') or 'TDOT camera').strip(), 'route': (p.get('route') or '').strip(), 'lng': lng, 'lat': lat,
                                     'img': p.get('thumbnailUrl') or p.get('imageUrl') or p.get('snapshotUrl'), 'video': p.get('httpsVideoUrl') or p.get('hlsUrl') or p.get('videoUrl')})
                else:
                    incidents.append({'id': str(p.get('id') or p.get('eventId') or n), 'type': kind.replace('Roadway', '').rstrip('s').lower(), 'title': clean(p.get('eventType') or p.get('type') or p.get('headline') or kind, 120),
                                      'desc': clean(p.get('description') or p.get('message') or '', 300), 'road': p.get('roadway') or p.get('roadwayName') or p.get('route'), 'lng': lng, 'lat': lat,
                                      'severity': p.get('severity') or p.get('impact'), 'start': p.get('startTime') or p.get('start') or p.get('beginDate'), 'source': 'TDOT SmartWay'})
            note('traffic:tdot:' + kind, True, n, url=url)
        except urllib.error.HTTPError as e:
            if not key:  # no key: skip quietly, cameras come from the saved TDOT list instead
                note('traffic:tdot:' + kind, False, err='needs a TDOT_API_KEY secret', url=url); continue
            note('traffic:tdot:' + kind, False, err=f'HTTP {e.code}', url=url)
        except Exception as e:
            note('traffic:tdot:' + kind, False, err=e, url=url)
    # NC: Swain (87) and Haywood (44) counties, NCDOT TIMS
    for cid in (87, 44):
        url = f'https://eapps.ncdot.gov/services/traffic-prod/v1/counties/{cid}/incidents'
        try:
            j = json.loads(get(url))
            n = 0
            for r in j if isinstance(j, list) else []:
                lat, lng = r.get('latitude'), r.get('longitude')
                if lat is None: continue
                incidents.append({'id': 'nc' + str(r.get('id')), 'type': (r.get('incidentType') or 'incident').lower(), 'title': clean(r.get('incidentType') or 'Incident', 120), 'desc': clean(r.get('reason') or r.get('commonName') or '', 300),
                                  'road': r.get('road', {}).get('name') if isinstance(r.get('road'), dict) else r.get('road'), 'lng': float(lng), 'lat': float(lat), 'severity': r.get('severity'), 'start': r.get('start'), 'source': 'NCDOT'})
                n += 1
            note(f'traffic:ncdot:{cid}', True, n, url=url)
        except Exception as e:
            note(f'traffic:ncdot:{cid}', False, err=e, url=url)
    # park road status from NPS alerts
    try:
        key = os.environ.get('NPS_API_KEY') or 'DEMO_KEY'
        j = json.loads(get(f'https://developer.nps.gov/api/v1/alerts?parkCode=grsm&limit=50&api_key={key}'))
        n = 0
        for a in j.get('data', []):
            place = geotag(a.get('title', ''), a.get('description', ''))
            incidents.append({'id': 'nps' + str(a.get('id'))[:20], 'type': (a.get('category') or 'alert').lower(), 'title': clean(a.get('title'), 160), 'desc': clean(a.get('description'), 400),
                              'road': None, 'lng': place['lng'] if place else None, 'lat': place['lat'] if place else None, 'place': place, 'start': a.get('lastIndexedDate'), 'link': a.get('url'), 'source': 'National Park Service'})
            n += 1
        note('traffic:nps-alerts', True, n)
    except Exception as e:
        note('traffic:nps-alerts', False, err=e)
    cameras = fetch_cameras(tdot_api)
    seen = NOW.isoformat(timespec='seconds')
    for x in incidents: x['seen'] = seen  # still listed by its source right now
    save('traffic.json', {'updated': NOW.isoformat(timespec='seconds'), 'incidents': incidents, 'cameras': cameras})
    return len(incidents) + len(cameras)


# ---------------------------------------------------------------- fires
FIRMS = [
    ('VIIRS NOAA-20', 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_USA_contiguous_and_Hawaii_24h.csv'),
    ('VIIRS NOAA-21', 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_USA_contiguous_and_Hawaii_24h.csv'),
    ('VIIRS S-NPP', 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_USA_contiguous_and_Hawaii_24h.csv'),
    ('MODIS', 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_USA_contiguous_and_Hawaii_24h.csv'),
]


def fire_time(f):
    """When the satellite saw it (FIRMS dates and times are UTC), or None."""
    try: return datetime.strptime(f'{f["date"]} {int(f["time"]):04d}', '%Y-%m-%d %H%M').replace(tzinfo=timezone.utc)
    except Exception: return None


def fresh_fire(f):
    t = fire_time(f)
    return t is not None and NOW - t <= ALERT_MAX


def fetch_fires():
    out = []
    ok = False
    for name, url in FIRMS:
        try:
            rows = csv.DictReader(io.StringIO(get(url, timeout=60).decode('utf8', 'replace')))
            n = 0
            for r in rows:
                lat, lng = float(r['latitude']), float(r['longitude'])
                if not in_bbox(lng, lat, 0.3): continue
                f = {'lng': lng, 'lat': lat, 'sat': name, 'frp': float(r.get('frp') or 0), 'conf': r.get('confidence'), 'date': r.get('acq_date'), 'time': r.get('acq_time'), 'dn': r.get('daynight')}
                if not fresh_fire(f): continue  # the "24h" files can hold older passes; a day-old detection is gone
                out.append(f)
                n += 1
            ok = True
            note('fires:' + name, True, n, url=url)
        except Exception as e:
            note('fires:' + name, False, err=e, url=url)
    if ok: save('fires.json', {'updated': NOW.isoformat(timespec='seconds'), 'items': out})
    else:  # no satellite answered: still clear out detections that are now more than a day old
        try:
            last = json.load(open(os.path.join(OUT, 'fires.json')))
            keep = [f for f in last.get('items', []) if fresh_fire(f)]
            if len(keep) != len(last.get('items', [])): save('fires.json', {**last, 'items': keep})
            out = keep
        except Exception:
            pass
    return len(out)


# ---------------------------------------------------------------- rivers (fallback for the browser's direct call)
GAUGES = '03469000,03470000,03469175,03471500,03497300,03498500,03512000,03460000,03461500,03463300,03465500,03513000,03503000,03455000,03467609,03495005'


def fetch_gauges():
    url = f'https://waterservices.usgs.gov/nwis/iv/?format=json&sites={GAUGES}&parameterCd=00060,00065&period=PT24H&siteStatus=active'
    try:
        j = json.loads(get(url, timeout=40))
        sites = {}
        for ts in j['value']['timeSeries']:
            si = ts['sourceInfo']; code = si['siteCode'][0]['value']
            g = si['geoLocation']['geogLocation']
            s = sites.setdefault(code, {'id': code, 'name': si['siteName'], 'lng': g['longitude'], 'lat': g['latitude']})
            p = ts['variable']['variableCode'][0]['value']
            vals = [(v['dateTime'], float(v['value'])) for v in ts['values'][0]['value'] if v['value'] not in ('', '-999999')]
            if not vals: continue
            s['cfs' if p == '00060' else 'ft'] = vals[-1][1]
            s['t'] = vals[-1][0]
            s[('cfs' if p == '00060' else 'ft') + '24'] = [round(v, 2) for _, v in vals[::4]]
        save('gauges.json', {'updated': NOW.isoformat(timespec='seconds'), 'items': list(sites.values())})
        note('gauges:usgs', True, len(sites), url=url)
    except Exception as e:
        note('gauges:usgs', False, err=e, url=url)


# ---------------------------------------------------------------- probes (only when PROBE=1): checks what the browser can call directly
PROBES = {
    'open-meteo': 'https://api.open-meteo.com/v1/forecast?latitude=35.7,35.6&longitude=-83.5,-83.4&current=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,dew_point_2m&timezone=America%2FNew_York',
    'rainviewer': 'https://api.rainviewer.com/public/weather-maps.json',
    'gibs-caps': 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml',
    'nws-alerts': 'https://api.weather.gov/alerts/active?point=35.71,-83.51',
    'iss': 'https://api.wheretheiss.at/v1/satellites/25544',
    'nps-cam-lookrock': 'https://www.nps.gov/featurecontent/ard/webcams/images/grsmlarge.jpg',
    'nps-cam-purchase': 'https://www.nps.gov/featurecontent/ard/webcams/images/grpklarge.jpg',
    'smartway-home': 'https://smartway.tn.gov/',
    'smartway-cams': 'https://smartway.tn.gov/allcams',
    'smartway-api-cams': 'https://smartway.tn.gov/api/cameras',
}


def probe():
    for name, url in PROBES.items():
        try:
            data, code, hdr = get(url, raw=True, timeout=25)
            ctype = hdr.get('Content-Type', '')
            text = data[:3000].decode('utf8', 'replace') if 'image' not in ctype else f'<{len(data)} bytes image>'
            status['sources']['probe:' + name] = {'ok': True, 'code': code, 'type': ctype, 'cors': hdr.get('Access-Control-Allow-Origin'), 'sample': text}
            if name == 'gibs-caps':
                ids = sorted(set(re.findall(r'<ows:Identifier>(GOES-East[^<]*)</ows:Identifier>', data.decode('utf8', 'replace'))))
                tms = re.findall(r'<ows:Identifier>GOES-East_ABI_Band13_Clean_Infrared</ows:Identifier>.*?<TileMatrixSet>([^<]+)</TileMatrixSet>', data.decode('utf8', 'replace'), re.S)
                status['sources']['probe:' + name]['sample'] = json.dumps({'layers': ids, 'band13_tms': tms[:1]})
            if name.startswith('smartway'):
                status['sources']['probe:' + name]['links'] = sorted(set(re.findall(r'["\'](/[A-Za-z0-9_/\-\.]*(?:api|Api|cam|Cam|event|Event|incident|Incident)[A-Za-z0-9_/\-\.]*)["\']', data.decode('utf8', 'replace'))))[:80]
            print('PROBE', name, code, ctype, flush=True)
        except Exception as e:
            status['sources']['probe:' + name] = {'ok': False, 'error': str(e)[:300]}
            print('PROBE', name, 'ERR', e, flush=True)


if __name__ == '__main__':
    for fn in (fetch_news, fetch_events, fetch_traffic, fetch_fires, fetch_gauges):
        try: fn()
        except Exception: traceback.print_exc()
    if PROBE: probe()
    save('status.json', status)
