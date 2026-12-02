"""Download the newest Overture Maps places release for the map area.

Usage: python3 tools/fetch_overture_places.py places.parquet
Overture publishes a new release about once a month; this always takes the latest one.
"""
import sys, re, urllib.request, concurrent.futures as cf
import pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc, fsspec

W, S, E, N = -84.20, 35.41, -82.97, 36.20
B = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
COLS = ['id', 'geometry', 'names', 'basic_category', 'categories', 'confidence', 'sources', 'addresses', 'websites',
        'socials', 'operating_status']
rels = re.findall(r'<Prefix>(release/[\d-]+\.\d+)/', urllib.request.urlopen(B + '?list-type=2&prefix=release/&delimiter=/').read().decode())
REL = sorted(rels)[-1]
print('Overture', REL, flush=True)
keys = re.findall(r'<Key>([^<]*\.parquet)</Key>', urllib.request.urlopen(B + f'?list-type=2&prefix={REL}/theme=places/type=place/').read().decode())
fs = fsspec.filesystem('https', block_size=2 ** 20)

def part(k):
    for attempt in range(3):
        try:
            f = pq.ParquetFile(fs.open(B + k, 'rb')); md = f.metadata
            idx = {md.schema.column(i).path: i for i in range(md.num_columns)}
            sel = []
            for r in range(md.num_row_groups):
                rg = md.row_group(r); st = lambda n: rg.column(idx[n]).statistics
                if st('bbox.xmax').max < W or st('bbox.xmin').min > E or st('bbox.ymax').max < S or st('bbox.ymin').min > N: continue
                sel.append(r)
            if not sel: return None
            have = [c for c in COLS if any(p == c or p.startswith(c + '.') for p in idx)]
            t = f.read_row_groups(sel, columns=have + ['bbox'])
            bb = t.column('bbox').combine_chunks()
            m = pc.and_(pc.and_(pc.greater_equal(bb.field('xmax'), W), pc.less_equal(bb.field('xmin'), E)),
                        pc.and_(pc.greater_equal(bb.field('ymax'), S), pc.less_equal(bb.field('ymin'), N)))
            t = t.filter(m)
            return t if t.num_rows else None
        except Exception as e:
            print('retry', k, e, flush=True)
    raise SystemExit('could not read ' + k)

with cf.ThreadPoolExecutor(16) as ex:
    tabs = [t for t in ex.map(part, keys) if t is not None]
T = pa.concat_tables(tabs, promote_options='default')
pq.write_table(T, sys.argv[1])
print('places', T.num_rows)
