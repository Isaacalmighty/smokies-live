import json, urllib.request
UA = {'User-Agent': 'SmokiesLive/1.0 (+https://github.com/Isaacalmighty/smokies-live)'}
def g(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30) as r: return r.read().decode()
    except Exception as e: return f'ERR {e}'
d = g('https://api.themeparks.wiki/v1/destinations')
ids = []
try:
    for x in json.loads(d)['destinations']:
        if 'olly' in x['name'] or 'Herschend' in x['name']:
            print('DEST', x['id'], x['name'], [(p['id'], p['name']) for p in x['parks']]); ids += [p['id'] for p in x['parks']]
except Exception as e: print('dest fail', d[:300])
for pid in ids[:3]:
    for kind in ('live', 'schedule', 'children'):
        t = g(f'https://api.themeparks.wiki/v1/entity/{pid}/{kind}')
        print('==', pid, kind, len(t)); print(t[:3500])
print('== qt parks'); t = g('https://queue-times.com/parks.json')
try:
    for c in json.loads(t):
        for p in c['parks']:
            if 'olly' in p['name'] or 'Splash' in p['name']: print(p)
except Exception: print(t[:200])
print('== qt 55'); print(g('https://queue-times.com/parks/55/queue_times.json')[:800])
