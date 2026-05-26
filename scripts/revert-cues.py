#!/usr/bin/env python3
"""
Revert cue sheet on an RWGPS route by stripping appended text after || separator.

Usage:
    python3 scripts/revert-cues.py ROUTE_ID

Any course point whose `n` field contains ' || ' will have everything from
' || ' onwards stripped, restoring the original RWGPS auto-generated cue text.
"""
import json
import sys
import urllib.request
from pathlib import Path

env = {}
for line in (Path(__file__).parent.parent / '.env').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip()

API_KEY = env['RWGPS_API_KEY']
AUTH_TOKEN = env['RWGPS_AUTH_TOKEN']
BASE_PARAMS = f'apikey={API_KEY}&auth_token={AUTH_TOKEN}'

if len(sys.argv) < 2:
    print(f"Usage: {sys.argv[0]} ROUTE_ID")
    sys.exit(1)

route_id = sys.argv[1]

# Fetch current route
print(f"Fetching route {route_id}...")
url = f'https://ridewithgps.com/routes/{route_id}.json?{BASE_PARAMS}&version=2'
req = urllib.request.Request(url)
with urllib.request.urlopen(req) as resp:
    data = json.loads(resp.read())
route = data.get('route', data)
cps = route.get('course_points', [])
print(f"  {len(cps)} course points")

# Strip appended text
modified = 0
reverted_cps = []
for cp in cps:
    new_cp = dict(cp)
    if ' || ' in cp['n']:
        new_cp['n'] = cp['n'].split(' || ')[0]
        modified += 1
    reverted_cps.append(new_cp)

if modified == 0:
    print("  No cues contain ' || ' — nothing to revert.")
    sys.exit(0)

print(f"  Reverting {modified} cues (stripping after ' || ')...")

# PUT the reverted cues
payload = json.dumps({'route': {'course_points': reverted_cps}}).encode()
url = f'https://ridewithgps.com/routes/{route_id}.json?{BASE_PARAMS}&version=2'
req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='PUT')

try:
    with urllib.request.urlopen(req) as resp:
        result = json.loads(resp.read())
    r = result.get('route', result)
    print(f"  Done — {len(r.get('course_points', []))} course points on route")
except urllib.error.HTTPError as e:
    print(f"  PUT failed ({e.code}): {e.read().decode()[:300]}")
    sys.exit(1)
