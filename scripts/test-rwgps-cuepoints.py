#!/usr/bin/env python3
"""Test adding course points to an RWGPS route via API."""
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

route_id = sys.argv[1] if len(sys.argv) > 1 else '54613755'

# Test course points - just two to see if it works
test_cps = [
    {'lat': 50.80119, 'lng': -3.18376, 'd': 0.0, 'n': 'Left from start', 't': 'Left'},
    {'lat': 50.84216, 'lng': -3.30629, 'd': 10900.0, 'n': 'Right at traffic lights', 't': 'Right'},
]

# Try several payload formats
formats = [
    ('route.course_points_attributes', {'route': {'course_points_attributes': test_cps}}),
    ('route.course_points', {'route': {'course_points': test_cps}}),
    ('route.nav_cue_points', {'route': {'nav_cue_points': test_cps}}),
]

for label, payload in formats:
    data = json.dumps(payload).encode()
    url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
    req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'}, method='PUT')
    try:
        with urllib.request.urlopen(req) as resp:
            result = json.loads(resp.read())
            r = result.get('route', result)
            cps = r.get('course_points', [])
            has = r.get('has_course_points')
            print(f'{label}: OK -> {len(cps)} course_points, has_course_points={has}')
            if cps:
                for cp in cps[:3]:
                    print(f'  d={cp.get("d")} t={cp.get("t")} n={cp.get("n")}')
                break  # Found working format
    except urllib.error.HTTPError as e:
        body = e.read().decode()[:200]
        print(f'{label}: HTTP {e.code} -> {body}')

# Also try POST to a sub-resource
print()
print("Trying POST to /course_points.json...")
data = json.dumps({'course_point': test_cps[0]}).encode()
url = f'https://ridewithgps.com/routes/{route_id}/course_points.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'}, method='POST')
try:
    with urllib.request.urlopen(req) as resp:
        print(f'POST OK: {resp.read().decode()[:300]}')
except urllib.error.HTTPError as e:
    print(f'POST HTTP {e.code}: {e.read().decode()[:200]}')
