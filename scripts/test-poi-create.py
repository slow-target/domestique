#!/usr/bin/env python3
"""Test: try creating POIs via different approaches on route 54614766."""
import json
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
ROUTE_ID = '54614766'

# Test 1: POST to /routes/{id}/points_of_interest.json
print("=== Test 1: POST /routes/{id}/points_of_interest.json ===")
poi_data = {'point_of_interest': {
    't': 31,
    'n': 'CONTROL: Dulverton',
    'd': '',
    'lat': 51.04026,
    'lng': -3.55052,
}}
payload = json.dumps(poi_data).encode()
url = f'https://ridewithgps.com/routes/{ROUTE_ID}/points_of_interest.json?{BASE_PARAMS}'
req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='POST')
try:
    with urllib.request.urlopen(req) as resp:
        result = json.loads(resp.read())
        print(f"  OK: {json.dumps(result)[:300]}")
except urllib.error.HTTPError as e:
    print(f"  HTTP {e.code}: {e.read().decode()[:300]}")

# Test 2: PUT with full POI schema matching reference format
print("\n=== Test 2: PUT /routes/{id}.json with full POI schema ===")
pois = [
    {'t': 31, 'n': 'Start - Honiton', 'd': '', 'lat': 50.8012, 'lng': -3.18374, 'v': 0, 'pids': [], 'url': None},
    {'t': 31, 'n': 'CONTROL: Dulverton', 'd': '', 'lat': 51.04026, 'lng': -3.55052, 'v': 0, 'pids': [], 'url': None},
]
payload = json.dumps({'route': {'points_of_interest': pois}}).encode()
url = f'https://ridewithgps.com/routes/{ROUTE_ID}.json?{BASE_PARAMS}&version=2'
req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='PUT')
try:
    with urllib.request.urlopen(req) as resp:
        data = json.loads(resp.read())
    r = data.get('route', data)
    print(f"  POIs returned: {len(r.get('points_of_interest', []))}")
    for p in r.get('points_of_interest', []):
        print(f"    {json.dumps(p)[:200]}")
except urllib.error.HTTPError as e:
    print(f"  HTTP {e.code}: {e.read().decode()[:300]}")

# Test 3: Check if POIs made it via GET
print(f"\n=== Test 3: GET to verify ===")
url = f'https://ridewithgps.com/routes/{ROUTE_ID}.json?{BASE_PARAMS}&version=2'
req = urllib.request.Request(url)
with urllib.request.urlopen(req) as resp:
    data = json.loads(resp.read())
r = data.get('route', data)
print(f"  POIs: {len(r.get('points_of_interest', []))}")
for p in r.get('points_of_interest', []):
    print(f"    t={p['t']} n={p['n']}")
