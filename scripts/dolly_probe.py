import json, urllib.request, collections
UA = {'User-Agent': 'SmokiesLive/1.0 (+https://github.com/Isaacalmighty/smokies-live)'}
def g(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30) as r: return json.loads(r.read().decode())
P = '7502308a-de08-41a3-b997-961f8275ab3c'
ch = g(f'https://api.themeparks.wiki/v1/entity/{P}/children')['children']
print('children types', collections.Counter(c['entityType'] for c in ch))
for c in ch:
    if c['entityType'] != 'RESTAURANT': print('C', c['entityType'], c['name'], (c.get('location') or {}).get('longitude'), (c.get('location') or {}).get('latitude'), c['id'][:8])
lv = g(f'https://api.themeparks.wiki/v1/entity/{P}/live')['liveData']
print('live types', collections.Counter((x['entityType'], x['status']) for x in lv))
keys = collections.Counter(k for x in lv for k in x)
print('live keys', keys)
for x in lv:
    extra = {k: v for k, v in x.items() if k not in ('id', 'name', 'entityType', 'parkId', 'externalId', 'status', 'lastUpdated')}
    if extra: print('L', x['entityType'], x['name'], json.dumps(extra)[:300])
sc = g(f'https://api.themeparks.wiki/v1/entity/{P}/schedule')['schedule']
print('schedule types', collections.Counter(s['type'] for s in sc), sc[0], [s for s in sc if s['type'] != 'OPERATING'][:5], 'last', sc[-1]['date'])
# a single ride entity
r = g(f'https://api.themeparks.wiki/v1/entity/{[c for c in ch if c["name"].startswith("Thunderhead")][0]["id"]}')
print('ENTITY', json.dumps(r)[:1500])
