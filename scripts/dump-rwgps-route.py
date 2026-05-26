#!/usr/bin/env python3
"""Dump the full JSON of an RWGPS route to understand its structure."""
import json
import urllib.request
from pathlib import Path
import sys

env = {}
for line in (Path(__file__).parent.parent / '.env').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip()

route_id = sys.argv[1] if len(sys.argv) > 1 else '54613793'
url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={env["RWGPS_API_KEY"]}&auth_token={env["RWGPS_AUTH_TOKEN"]}&version=2'

req = urllib.request.Request(url)
with urllib.request.urlopen(req) as resp:
    data = json.loads(resp.read())

route = data.get('route', data)
output = Path(__file__).parent.parent / 'rides' / 'vor200' / f'rwgps-route-{route_id}.json'
output.write_text(json.dumps(route, indent=2))
print(f"Written to {output}")
print(f"Top-level keys: {list(route.keys())}")
print(f"Track points: {len(route.get('track_points', []))}")
print(f"Course points: {len(route.get('course_points', []))}")
print(f"POIs: {len(route.get('points_of_interest', []))}")
print(f"Distance: {route.get('distance')}")
print(f"Elevation gain: {route.get('elevation_gain')}")
print(f"Elevation loss: {route.get('elevation_loss')}")

# Show sample track points
tps = route.get('track_points', [])
if tps:
    print(f"\n--- Track point keys: {list(tps[0].keys())}")
    print(f"First: {json.dumps(tps[0])}")
    print(f"Second: {json.dumps(tps[1])}")
    print(f"Last: {json.dumps(tps[-1])}")
    # Find a TP with special fields (POI marker, etc)
    for tp in tps:
        if 'poi_id' in tp or 'options' in tp:
            print(f"TP with poi_id/options: {json.dumps(tp)}")
            break

# Show POIs
pois = route.get('points_of_interest', [])
if pois:
    print(f"\n--- POIs ---")
    for p in pois:
        print(f"  {json.dumps(p)}")

# Show first 3 course points
cps = route.get('course_points', [])
if cps:
    print(f"\n--- First 3 course points ---")
    for cp in cps[:3]:
        print(f"  {json.dumps(cp)}")
