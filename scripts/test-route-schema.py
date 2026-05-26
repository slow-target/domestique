#!/usr/bin/env python3
"""Test putting track points onto an empty RWGPS route created via POST."""
import json
import urllib.request
from pathlib import Path
import sys

env = {}
for line in (Path(__file__).parent.parent / '.env').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip()

API_KEY = env['RWGPS_API_KEY']
AUTH_TOKEN = env['RWGPS_AUTH_TOKEN']

# First, inspect the existing working route to see its track_points format
route_id = sys.argv[1] if len(sys.argv) > 1 else '54613793'
url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}&version=2'

print(f"=== GET /routes/{route_id}.json ===")
req = urllib.request.Request(url)
with urllib.request.urlopen(req) as resp:
    data = json.loads(resp.read())

route = data.get('route', data)
print(f"Keys: {list(route.keys())}")
print(f"Track points: {len(route.get('track_points', []))}")
print(f"Course points: {len(route.get('course_points', []))}")
print(f"POIs: {len(route.get('pois', []))}")

# Show first 2 track points to understand the schema
tps = route.get('track_points', [])
if tps:
    print(f"\nFirst 2 track points:")
    for tp in tps[:2]:
        print(f"  {json.dumps(tp)}")
    print(f"\nLast track point:")
    print(f"  {json.dumps(tps[-1])}")

# Show first 2 course points
cps = route.get('course_points', [])
if cps:
    print(f"\nFirst 2 course points:")
    for cp in cps[:2]:
        print(f"  {json.dumps(cp)}")

# Show POIs
pois = route.get('pois', [])
if pois:
    print(f"\nPOIs:")
    for p in pois:
        print(f"  {json.dumps(p)}")
