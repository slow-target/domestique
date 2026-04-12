#!/usr/bin/env python3
"""Test adding course points to an RWGPS route via API PUT.

Now we know the exact course point schema from RWGPS:
  _e: 1              # enabled flag
  d: distance_metres # float, cumulative distance along route
  i: track_index     # integer, index into track_points array
  n: name            # string, cue text
  t: type            # string, one of: Generic, Left, Right, Slight Left, Slight Right, Sharp Left, Sharp Right
  x: longitude       # float
  y: latitude        # float
"""
import json
import sys
import urllib.request
from pathlib import Path

env_path = Path(__file__).parent.parent / '.env'
env = {}
if env_path.exists():
    for line in env_path.read_text().splitlines():
        if '=' in line and not line.startswith('#'):
            k, v = line.split('=', 1)
            env[k.strip()] = v.strip()

API_KEY = env.get('RWGPS_API_KEY', '')
AUTH_TOKEN = env.get('RWGPS_AUTH_TOKEN', '')
route_id = sys.argv[1] if len(sys.argv) > 1 else '54613793'

# First, get existing course points
url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
with urllib.request.urlopen(url) as resp:
    data = json.loads(resp.read())
route = data.get('route', data)

existing_cps = route.get('course_points', [])
print(f'Existing course points: {len(existing_cps)}')
for cp in existing_cps:
    print(f'  {cp.get("d",0)/1000:.1f}km [{cp.get("t")}] {cp.get("n")}')

# Add a test course point using the exact RWGPS schema
test_cp = {
    '_e': 1,
    'd': 10900.0,
    'i': 85,  # approximate trackpoint index
    'n': 'Right at traffic lights signposted Cullompton',
    't': 'Right',
    'x': -3.30629,
    'y': 50.84216,
}

new_cps = existing_cps + [test_cp]

# Try PUT with the full course_points array
payload = json.dumps({
    'route': {
        'course_points': new_cps
    }
}).encode()

req = urllib.request.Request(
    f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}',
    data=payload,
    headers={'Content-Type': 'application/json'},
    method='PUT',
)

try:
    with urllib.request.urlopen(req) as resp:
        result = json.loads(resp.read())
    r = result.get('route', result)
    cps = r.get('course_points', [])
    print(f'\nAfter PUT: {len(cps)} course points')
    for cp in cps:
        print(f'  {cp.get("d",0)/1000:.1f}km [{cp.get("t")}] {cp.get("n")}')
except urllib.error.HTTPError as e:
    print(f'HTTP {e.code}: {e.read().decode()[:500]}')

# Verify with a fresh GET
print('\n--- Verification GET ---')
with urllib.request.urlopen(url) as resp:
    data2 = json.loads(resp.read())
r2 = data2.get('route', data2)
cps2 = r2.get('course_points', [])
print(f'Course points: {len(cps2)}')
for cp in cps2:
    print(f'  {cp.get("d",0)/1000:.1f}km [{cp.get("t")}] {cp.get("n")}')
