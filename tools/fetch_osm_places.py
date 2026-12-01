"""Download today's named businesses and landmarks from OpenStreetMap for the map area.

OpenStreetMap is edited every day by local people, so it often has a new name before the
big data companies do. Every place also carries the date it was last edited, and many carry
old_name (what it used to be called), which tells us which old names to retire.

Runs on GitHub's servers (this needs the Overpass API, which the build machine can reach).
Usage: python3 tools/fetch_osm_places.py out.json
Writes [[name, lng, lat, "key=value", "YYYY-MM-DD last edit", check_date, old_name, housenumber, osm id], ...]
"""
import json, sys, time, urllib.request, urllib.parse

W, S, E, N = -84.07, 35.41, -82.98, 36.20
MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
           'https://overpass.kumi.systems/api/interpreter']
KEYS = ['amenity', 'shop', 'tourism', 'leisure', 'craft', 'office', 'healthcare', 'historic', 'club', 'man_made']
# Things that have names but are not places people would call a spot by
SKIP = {'amenity': {'parking', 'parking_space', 'parking_entrance', 'bench', 'waste_basket', 'waste_disposal', 'toilets',
                    'drinking_water', 'fountain', 'vending_machine', 'atm', 'post_box', 'charging_station', 'bicycle_parking',
                    'telephone', 'recycling', 'grave_yard', 'hunting_stand', 'clock', 'loading_dock', 'motorcycle_parking',
                    'compressed_air', 'water_point', 'bbq', 'shower', 'letter_box', 'dog_toilet', 'public_bookcase',
                    'give_box', 'device_charging_station', 'smoking_area', 'watering_place', 'trolley_bay'},
        'leisure': {'pitch', 'track', 'swimming_pool', 'playground', 'picnic_table', 'firepit', 'garden', 'slipway',
                    'fitness_station', 'outdoor_seating', 'common', 'dog_park_area'},
        'man_made': None,  # only the kinds listed in KEEP_MM
        'historic': {'memorial', 'wayside_cross', 'boundary_stone', 'milestone'}}
KEEP_MM = {'lighthouse', 'tower', 'observatory', 'water_tower', 'windmill', 'watermill'}

q = '[out:json][timeout:300];(' + ''.join(f'nwr["name"]["{k}"]({S},{W},{N},{E});' for k in KEYS) + ');out center meta;'

def get():
    for attempt in range(6):
        url = MIRRORS[attempt % len(MIRRORS)]
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(),
                                         headers={'User-Agent': 'smokies-live-map-places/1.0 (github.com/Isaacalmighty/smokies-live)'})
            return json.load(urllib.request.urlopen(req, timeout=400))
        except Exception as e:
            print('overpass', url, e, flush=True); time.sleep(30 * (attempt + 1))
    raise SystemExit('Overpass did not answer')

out = []
for el in get()['elements']:
    t = el.get('tags', {}); n = (t.get('name') or '').strip()
    if not n: continue
    kind = None
    for k in KEYS:
        v = t.get(k)
        if not v or v in ('no', 'yes') and k != 'shop': continue
        if k == 'man_made' and v not in KEEP_MM: continue
        if v in (SKIP.get(k) or ()): continue
        kind = f'{k}={v}'; break
    if not kind: continue
    lon, lat = (el['lon'], el['lat']) if 'lon' in el else (el['center']['lon'], el['center']['lat'])
    out.append([n, round(lon, 6), round(lat, 6), kind, el.get('timestamp', '')[:10], t.get('check_date', '')[:10],
                t.get('old_name', ''), t.get('addr:housenumber', ''), el['type'][0] + str(el['id'])])
json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))
print('osm places', len(out))
