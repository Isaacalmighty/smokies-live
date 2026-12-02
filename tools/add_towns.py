"""Add town labels that the Overture data is missing (it has no point for Kodak, for example).

Writes a point into the 'place' layer of the vector tiles at zoom 8 to 13 (the zooms where
towns show) and adds the town to the search list. Safe to run more than once.
Needs: pip install mapbox_vector_tile shapely

Usage: python3 tools/add_towns.py
"""
import json, math, os, struct, collections
import mapbox_vector_tile as mvt
from shapely.geometry import Point

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
# [name, lng, lat, class]
TOWNS = [['Kodak', -83.6180, 35.9690, 'town'], ['Fountain City', -83.9277, 36.0368, 'village'], ['Karns', -84.1200, 35.9800, 'village']]

def read_pack(p):
    b = open(p, 'rb').read(); n = struct.unpack('<I', b[4:8])[0]; idx = json.loads(b[8:8 + n]); st = 8 + n
    return {k: b[st + o:st + o + l] for k, (o, l) in idx.items()}
def write_pack(p, tiles):
    L = sorted(tiles.items(), key=lambda kv: tuple(map(int, kv[0].split('/'))))
    idx, blobs, off = {}, [], 0
    for k, v in L: idx[k] = [off, len(v)]; blobs.append(v); off += len(v)
    j = json.dumps(idx, separators=(',', ':')).encode()
    with open(p, 'wb') as f:
        f.write(b'SLPK'); f.write(struct.pack('<I', len(j))); f.write(j)
        for v in blobs: f.write(v)
def pack_name(z, x, y):
    if z <= 8: return 'base'
    L = (z - 9) // 3 * 3 + 8; d = z - L; return f'{L}-{x >> d}-{y >> d}'
def tile_xy(lng, lat, z):
    n = 2 ** z; r = math.radians(lat)
    fx = (lng + 180) / 360 * n; fy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n
    return int(fx), int(fy), fx % 1, fy % 1

packs = {}
changed = set()
for name, lng, lat, cls in TOWNS:
    for z in range(8, 14):
        x, y, fx, fy = tile_xy(lng, lat, z); pn = pack_name(z, x, y); k = f'{z}/{x}/{y}'
        if pn not in packs:
            p = os.path.join(DATA, 'vector', pn + '.wasm')
            if not os.path.exists(p): continue
            packs[pn] = read_pack(p)
        t = packs[pn]
        layers = mvt.decode(t[k], default_options={'y_coord_down': True}) if k in t else {}
        place = layers.setdefault('place', {'features': []})['features']
        if any(f['properties'].get('n') == name for f in place): continue
        place.append({'geometry': {'type': 'Point', 'coordinates': [round(fx * 4096), round(fy * 4096)]}, 'properties': {'n': name, 'c': cls, 'pop': 0}})
        out = [{'name': ln, 'features': [{'geometry': f['geometry'], 'properties': f['properties']} for f in L['features']]} for ln, L in layers.items()]
        t[k] = mvt.encode(out, default_options={'y_coord_down': True, 'extents': 4096, 'quantize_bounds': None})
        changed.add(pn); print('added', name, k)
for pn in changed: write_pack(os.path.join(DATA, 'vector', pn + '.wasm'), packs[pn])

sp = os.path.join(DATA, 'search.json'); s = json.load(open(sp))
for name, lng, lat, cls in TOWNS:
    if not any(r[0] == name and r[4] == 1 for r in s):
        s.append([name, lng, lat, cls, 1]); print('search +', name)
json.dump(s, open(sp, 'w'), separators=(',', ':'))
