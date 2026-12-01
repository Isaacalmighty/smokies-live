"""Rebuild every business and landmark name on the map from the newest free data.

Two sources, checked against each other:
  * Overture Maps places (Meta, Microsoft, Foursquare...), a new release every month. Its
    "recently confirmed open" signal decides which businesses are still there.
  * OpenStreetMap, edited daily by local people. Each place has the date it was last edited,
    and often old_name (what it used to be called).
Rules, in order:
  1. Overture's own clean-up (tools/clean_places.py): fake check-in pins, copies, closed and
     unconfirmed businesses, renamed landmarks.
  2. An OpenStreetMap place whose old_name matches a nearby Overture name retires that old name.
  3. The same place in both: keep one pin, with the newer-looking name.
  4. Two different names at the same spot and address for the same kind of place: the one edited
     in the last two years wins (an Overture name confirmed open counts as recent).
  5. An OpenStreetMap business nobody has touched in two years and Overture can't confirm is left
     out; one Overture says is permanently closed is left out.
Then the poi layer of every detailed map tile is rewritten (waterfalls and every other layer are
kept as they were), and the search list is rebuilt. Run tools/apply_places_fix.py afterwards for
the hand-made fixes (ADD list, old-name aliases for the news, building renames).

Usage: python3 tools/refresh_places.py places.parquet osm_places.json [report.md]
"""
import sys, os, json, re, math, struct, glob, datetime, collections
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from clean_places import clean, norm, km, lev

today = datetime.date.today()
def ago(days): return (today - datetime.timedelta(days=days)).isoformat()

# ---------------------------------------------------------------- kinds of place
GROUPS = [('food', r'restaurant|eatery|food|coffee|cafe|^bar$|_bar|pub|bakery|pizza|ice_cream|dessert|brewery|winery|distillery|diner|steak|grill|deli'),
          ('lodging', r'lodging|hotel|motel|inn$|cabin|resort|bed_and_breakfast|rv_park|vacation|hostel|chalet'),
          ('fuel', r'gas_station|fuel'), ('worship', r'worship|church|religious'),
          ('school', r'school|learning|college|university|education'),
          ('health', r'health|clinic|medical|dental|doctor|pharmacy|hospital|_care'),
          ('finance', r'bank|credit|financial|insurance'), ('auto', r'automotive|auto_|car_'),
          ('fun', r'amusement|attraction|entertainment|theater|theatre|arcade|zoo|aquarium|mini_golf|go_kart'),
          ('shop', r'store|shop|market|mall|outlet|boutique|retail|dealer')]
BUSINESS = {'food', 'lodging', 'fuel', 'shop', 'auto', 'finance', 'fun', None}
def group(cat):
    for g, pat in GROUPS:
        if re.search(pat, cat or ''): return g
    return None

OSMCAT = {'amenity=restaurant': 'restaurant', 'amenity=fast_food': 'fast_food_restaurant', 'amenity=cafe': 'coffee_shop',
          'amenity=bar': 'bar', 'amenity=pub': 'bar', 'amenity=biergarten': 'bar', 'amenity=ice_cream': 'dessert_shop',
          'amenity=food_court': 'casual_eatery', 'amenity=fuel': 'gas_station', 'amenity=bank': 'bank_or_credit_union',
          'amenity=place_of_worship': 'christian_place_of_worship', 'amenity=school': 'school', 'amenity=kindergarten': 'school',
          'amenity=college': 'college_university', 'amenity=university': 'college_university', 'amenity=pharmacy': 'pharmacy',
          'amenity=hospital': 'hospital', 'amenity=clinic': 'health_care', 'amenity=doctors': 'health_care',
          'amenity=dentist': 'dental_clinic', 'amenity=veterinary': 'animal_or_pet_service', 'amenity=post_office': 'post_office',
          'amenity=fire_station': 'fire_station', 'amenity=police': 'police_department', 'amenity=library': 'library',
          'amenity=townhall': 'government_office', 'amenity=courthouse': 'government_office', 'amenity=community_centre': 'community_center',
          'amenity=theatre': 'theater', 'amenity=cinema': 'movie_theater', 'amenity=arts_centre': 'arts_center',
          'amenity=car_wash': 'automotive_service', 'amenity=car_rental': 'rental_service', 'amenity=shelter': 'shelter',
          'amenity=marketplace': 'farmers_market', 'amenity=nightclub': 'bar', 'amenity=childcare': 'school',
          'amenity=social_facility': 'social_or_community_service', 'amenity=events_venue': 'event_venue',
          'tourism=hotel': 'hotel', 'tourism=motel': 'hotel', 'tourism=guest_house': 'lodging', 'tourism=hostel': 'lodging',
          'tourism=chalet': 'private_lodging', 'tourism=apartment': 'private_lodging', 'tourism=camp_site': 'campground',
          'tourism=caravan_site': 'campground', 'tourism=attraction': 'attraction', 'tourism=museum': 'museum',
          'tourism=viewpoint': 'scenic_viewpoint', 'tourism=picnic_site': 'park', 'tourism=theme_park': 'amusement_park',
          'tourism=zoo': 'zoo', 'tourism=aquarium': 'aquarium', 'tourism=gallery': 'art_gallery', 'tourism=artwork': 'landmark',
          'leisure=park': 'park', 'leisure=golf_course': 'golf_course', 'leisure=sports_centre': 'sport_or_fitness_facility',
          'leisure=fitness_centre': 'gym', 'leisure=nature_reserve': 'nature_reserve', 'leisure=marina': 'marina',
          'leisure=stadium': 'stadium', 'leisure=water_park': 'amusement_park', 'leisure=miniature_golf': 'mini_golf',
          'leisure=amusement_arcade': 'arcade', 'leisure=bowling_alley': 'bowling_alley', 'leisure=resort': 'resort',
          'leisure=recreation_ground': 'park', 'leisure=ice_rink': 'sport_or_fitness_facility', 'leisure=dance': 'event_venue',
          'shop=convenience': 'convenience_store', 'shop=supermarket': 'grocery_store', 'shop=clothes': 'fashion_and_apparel_store',
          'shop=gift': 'flowers_and_gifts_store', 'shop=hardware': 'hardware_home_and_garden_store', 'shop=car': 'auto_dealer',
          'shop=car_repair': 'automotive_service', 'shop=tyres': 'automotive_service', 'shop=hairdresser': 'personal_or_beauty_service',
          'shop=beauty': 'personal_or_beauty_service', 'shop=antiques': 'antique_store', 'shop=department_store': 'discount_store',
          'shop=variety_store': 'discount_store', 'shop=second_hand': 'second_hand_store', 'shop=mall': 'shopping_center',
          'office=government': 'government_office', 'historic=monument': 'monument'}
def osm_cat(kind):
    if kind in OSMCAT: return OSMCAT[kind]
    k, v = kind.split('=', 1)
    if k == 'shop': return v + '_store'
    return {'craft': 'professional_service', 'office': 'professional_service', 'healthcare': 'health_care',
            'historic': 'historic_site', 'club': 'social_or_community_service', 'man_made': 'landmark'}.get(k, v)

def words(s): return set(w for w in norm(s).split() if w not in {'the', 'and', 'of', 'at', 'inc', 'llc', 'co', 'tn', 'gatlinburg', 'pigeon', 'forge', 'sevierville'})
def same_name(a, b, strict=False):
    x, y = norm(a), norm(b)
    if not x or not y: return False
    if x == y or lev(x, y) <= max(2, min(len(x), len(y)) // 8): return True
    if not strict and min(len(x), len(y)) >= 5 and (x in y or y in x): return True
    wa, wb = words(a), words(b)
    return bool(wa and wb) and len(wa & wb) / len(wa | wb) >= (0.75 if strict else 0.6)

class Grid:
    def __init__(self, items, cell=0.004):
        self.c, self.g = cell, collections.defaultdict(list)
        for it in items: self.g[(int(it['xy'][0] // cell), int(it['xy'][1] // cell))].append(it)
    def near(self, xy, r_km):
        n = int(r_km / (90 * self.c)) + 1; cx, cy = int(xy[0] // self.c), int(xy[1] // self.c)
        for dx in range(-n, n + 1):
            for dy in range(-n, n + 1):
                for it in self.g.get((cx + dx, cy + dy), ()):
                    if km(xy, it['xy']) <= r_km: yield it

# Renamed landmarks, fixed in every source (OpenStreetMap still says Ober Mountain in places)
NAME_FIXES = [(r"(?i)^ober mountain", 'Ober Gatlinburg'), (r"(?i)^clingman'?s? ?dome$", 'Kuwohi'),
              (r"(?i)^(gatlinburg )?sky ?lift( park)?$", 'Gatlinburg SkyPark'), (r"(?i)^dixie stampede$", "Dolly Parton's Stampede")]
def fix_name(n):
    for pat, new in NAME_FIXES: n = re.sub(pat, new, n)
    return n

def housenumber(addr): m = re.match(r'\s*(\d+)', addr or ''); return m and m.group(1)

def build(parquet, osm_path):
    rows, drop, rename, recat = clean(parquet)
    log = []  # (what, old name, new name or reason, lng, lat)
    for r in rows:
        r['show'] = rename.get(r['id'], r['name']); r['c'] = recat.get(r['id'], r['cat'] or 'place')
        r['hn'] = housenumber(r['addr']); r['src_'] = 'overture'
    ov = [r for r in rows if r['id'] not in drop and r['conf'] >= 0.6]
    allg, ovg = Grid(rows), Grid(ov)
    osm = []
    for n, lng, lat, kind, ts, cd, old, hn, oid in json.load(open(osm_path)):
        if kind == 'tourism=information' and not re.search(r'visitor|welcome|information center', n, re.I): continue
        osm.append(dict(show=n.strip(), name=n.strip(), xy=(lng, lat), c=osm_cat(kind), fresh=max(ts, cd), old=old, hn=hn or None,
                        id=oid, src_='osm', verified=False))
    gone = set()  # Overture ids retired by an OpenStreetMap place
    # 2. old_name in OpenStreetMap retires that old name
    for o in osm:
        for old in filter(None, (s.strip() for s in o['old'].split(';'))):
            for v in ovg.near(o['xy'], 0.25):
                if v['id'] not in gone and same_name(old, v['show'], strict=True) and not same_name(o['show'], v['show']):
                    gone.add(v['id']); log.append(('renamed', v['show'], o['show'], *o['xy']))
    keep_osm = []
    for o in osm:
        og = group(o['c'])
        # 3. same place in both sources
        match = next((v for v in ovg.near(o['xy'], 0.15) if v['id'] not in gone and same_name(o['show'], v['show'])), None)
        if not match:  # a big store whose two pins sit far apart
            match = next((v for v in ovg.near(o['xy'], 0.35) if v['id'] not in gone and same_name(o['show'], v['show'], strict=True)), None)
        if match:
            match['matched'] = True
            if o['show'] != match['show'] and o['fresh'] >= ago(3 * 365) and not match['verified']:
                match['show'] = o['show']
            continue
        # 5. stale or closed
        if any(r['closed'] and same_name(o['show'], r['name']) for r in allg.near(o['xy'], 0.15)) and o['fresh'] < ago(365):
            log.append(('left out', o['show'], 'closed (Overture)', *o['xy'])); continue
        if og in BUSINESS and o['c'] not in ('park', 'scenic_viewpoint', 'shelter', 'landmark') and o['fresh'] < ago(2 * 365):
            continue
        # 4. a different name at the same street address for the same kind of place. Only when both
        # sources give the house number and exactly one place there could be the old name, so shops
        # side by side in a strip mall never replace each other.
        lost = False
        rivals = [v for v in ovg.near(o['xy'], 0.08) if v['id'] not in gone and not v.get('matched') and og
                  and group(v['c']) == og and o['hn'] and v['hn'] == o['hn']]
        if len(rivals) == 1:
            v = rivals[0]
            if o['fresh'] >= ago(2 * 365) and not (v['verified'] and o['fresh'] < ago(365)):
                gone.add(v['id']); log.append(('renamed', v['show'], o['show'], *o['xy']))
            elif v['verified']: lost = True
        if not lost: keep_osm.append(o)
    final = [v for v in ov if v['id'] not in gone] + keep_osm
    for p in final: p['show'] = fix_name(p['show'])
    # one pin per name per spot
    out, seen = [], Grid([])
    for p in sorted(final, key=lambda p: (p['src_'] != 'osm', -p.get('conf', 0.9))):
        if any(same_name(p['show'], q['show']) for q in seen.near(p['xy'], 0.05)): continue
        seen.g[(int(p['xy'][0] // seen.c), int(p['xy'][1] // seen.c))].append(p); out.append(p)
    fix = {'drop': [[r['name'], round(r['xy'][0], 5), round(r['xy'][1], 5), drop.get(r['id']) or 'old name, current name from OpenStreetMap']
                    for r in rows if r['id'] in drop or r['id'] in gone],
           'rename': [[r['name'], round(r['xy'][0], 5), round(r['xy'][1], 5), rename[r['id']]] for r in rows if r['id'] in rename and r['id'] not in drop],
           'recat': [[r['name'], round(r['xy'][0], 5), round(r['xy'][1], 5), recat[r['id']]] for r in rows if r['id'] in recat]}
    # apply_places_fix.py drops by name + spot: never let it drop a place this refresh kept
    kept = Grid(out)
    fix['drop'] = [d for d in fix['drop'] if not any(norm(q['show']) == norm(d[0]) for q in kept.near((d[1], d[2]), 0.03))]
    return out, fix, log

# ---------------------------------------------------------------- vector tiles (protobuf)
def varint(b, i):
    v = s = 0
    while True:
        c = b[i]; i += 1; v |= (c & 0x7f) << s; s += 7
        if c < 0x80: return v, i
def ev(v):
    out = bytearray()
    while True:
        c = v & 0x7f; v >>= 7
        if v: out.append(c | 0x80)
        else: out.append(c); return bytes(out)
def fields(b):
    i = 0
    while i < len(b):
        start = i; tag, i = varint(b, i); f, wt = tag >> 3, tag & 7
        if wt == 0: v, i = varint(b, i)
        elif wt == 2: n, i = varint(b, i); v = b[i:i + n]; i += n
        elif wt == 1: v = b[i:i + 8]; i += 8
        elif wt == 5: v = b[i:i + 4]; i += 4
        else: raise ValueError('wire type %d' % wt)
        yield f, wt, v, b[start:i]
def ld(f, payload): return ev(f << 3 | 2) + ev(len(payload)) + payload
def packed(b):
    out, i = [], 0
    while i < len(b): v, i = varint(b, i); out.append(v)
    return out
def zz(v): return (v >> 1) ^ -(v & 1)
def tile_ll(z, x, y, px, py, ext):
    n = 2 ** z; lon = (x + px / ext) / n * 360 - 180
    yy = (y + py / ext) / n; return lon, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * yy))))
def ll_px(z, x, y, lon, lat, ext):
    n = 2 ** z; r = math.radians(lat)
    return round(((lon + 180) / 360 * n - x) * ext), round(((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n - y) * ext)

def poi_layer(old, z, x, y, places):
    """A fresh poi layer: the waterfalls from the old layer plus the given places."""
    ext, pts = 4096, []
    fresh = {p['show'] for p in places}
    if old is not None:
        parts = list(fields(old))
        ext = next((v for f, wt, v, raw in parts if f == 5), 4096)
        keys = [v.decode() for f, wt, v, raw in parts if f == 3]
        vals = [next((s.decode() for ff, _, s, _ in fields(v) if ff == 1), None) for f, wt, v, raw in parts if f == 4]
        for f, wt, v, raw in parts:
            if f != 2: continue
            fp = list(fields(v)); tags = next((packed(a) for ff, _, a, _ in fp if ff == 2), [])
            geom = next((packed(a) for ff, _, a, _ in fp if ff == 4), [])
            props = {keys[tags[j]]: vals[tags[j + 1]] for j in range(0, len(tags), 2)}
            if props.get('c') == 'waterfall' and props.get('n') not in fresh and len(geom) >= 3: pts.append((props, zz(geom[1]), zz(geom[2])))
    buf = 64
    for p in places:
        px, py = ll_px(z, x, y, p['xy'][0], p['xy'][1], ext)
        if -buf <= px < ext + buf and -buf <= py < ext + buf: pts.append(({'n': p['show'], 'c': p['c']}, px, py))
    if not pts: return None
    keys, vals, feats = ['n', 'c'], [], []
    def vi(s):
        if s not in vals: vals.append(s)
        return vals.index(s)
    for props, px, py in pts:
        tags = b''.join(ev(t) for k in ('n', 'c') if props.get(k) for t in (keys.index(k), vi(props[k])))
        g = b''.join(ev(t) for t in (9, (px << 1) ^ (px >> 31), (py << 1) ^ (py >> 31)))
        feats.append(ld(2, ld(2, tags) + ev(3 << 3) + ev(1) + ld(4, g)))
    body = ev(15 << 3) + ev(2) + ld(1, b'poi') + b''.join(feats) + b''.join(ld(3, k.encode()) for k in keys)
    body += b''.join(ld(4, ld(1, s.encode())) for s in vals) + ev(5 << 3) + ev(ext)
    return body

def write_tiles(places):
    g = collections.defaultdict(list)  # z13 tile -> places (a 64 px margin is handled by checking neighbours)
    for p in places:
        n = 2 ** 13; tx = (p['xy'][0] + 180) / 360 * n
        r = math.radians(p['xy'][1]); ty = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1): g[(int(tx) + dx, int(ty) + dy)].append(p)
    count = 0
    for path in sorted(glob.glob(os.path.join(ROOT, 'data/vector/*.wasm'))):
        b = open(path, 'rb').read()
        n = struct.unpack('<I', b[4:8])[0]; idx = json.loads(b[8:8 + n]); st = 8 + n
        blobs, new_idx, off = [], {}, 0
        for k, (o, l) in idx.items():
            z, x, y = map(int, k.split('/'))
            t = b[st + o:st + o + l]
            if z == 13:
                layers, old = [], None
                for f, wt, v, raw in fields(t):
                    if f == 3 and next(vv for ff, _, vv, _ in fields(v) if ff == 1) == b'poi': old = v; continue
                    layers.append(raw)
                new = poi_layer(old, z, x, y, g.get((x, y), []))
                if new is not None:
                    layers.append(ld(3, new)); count += sum(1 for f, *_ in fields(new) if f == 2)
                t = b''.join(layers)
            new_idx[k] = [off, len(t)]; blobs.append(t); off += len(t)
        head = json.dumps(new_idx, separators=(',', ':')).encode()
        out = b[:4] + struct.pack('<I', len(head)) + head + b''.join(blobs)
        if out != b: open(path, 'wb').write(out)
    return count

def current_pois():
    names = collections.Counter()
    for path in glob.glob(os.path.join(ROOT, 'data/vector/*.wasm')):
        b = open(path, 'rb').read(); n = struct.unpack('<I', b[4:8])[0]; idx = json.loads(b[8:8 + n]); st = 8 + n
        for k, (o, l) in idx.items():
            if not k.startswith('13/'): continue
            for f, wt, v, raw in fields(b[st + o:st + o + l]):
                if f == 3 and next(vv for ff, _, vv, _ in fields(v) if ff == 1) == b'poi':
                    names['all'] += sum(1 for ff, *_ in fields(v) if ff == 2)
    return names['all']

if __name__ == '__main__':
    places, fix, log = build(sys.argv[1], sys.argv[2])
    before = current_pois()
    print('places', len(places), 'from OpenStreetMap', sum(p['src_'] == 'osm' for p in places), 'pins in tiles before', before)
    if len(places) < 8000: raise SystemExit('too few places, not touching the map')
    json.dump(fix, open(os.path.join(HERE, 'places_fix.json'), 'w'), indent=0)
    after = write_tiles(places)
    print('pins in tiles after', after)
    sp = os.path.join(ROOT, 'data/search.json')
    s = [r for r in json.load(open(sp)) if r[4] != 3]
    s += [[p['show'].replace('\n', ' · '), round(p['xy'][0], 5), round(p['xy'][1], 5), p['c'].replace('_', ' '), 3]
          for p in places if p['src_'] == 'osm' or p['verified'] or p.get('conf', 0) >= 0.75]
    json.dump(s, open(sp, 'w'), separators=(',', ':'))
    if len(sys.argv) > 3:
        with open(sys.argv[3], 'w') as f:
            f.write(f'**{len(places):,} places** on the map ({sum(p["src_"] == "osm" for p in places):,} from OpenStreetMap).\n\n')
            f.write('| Change | Old name | New name / why |\n|---|---|---|\n')
            for what, a, b_, *_ in log[:400]: f.write(f'| {what} | {a} | {b_} |\n')
