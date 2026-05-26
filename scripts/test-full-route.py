#!/usr/bin/env python3
"""Test: PUT points_of_interest + track_points (with elevation) onto a new route.

Strategy: create route, PUT track_points with elevation from reference route,
plus course_points and points_of_interest."""
import json
import math
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

RIDE_DIR = Path(__file__).parent.parent / 'rides' / 'vor200'

env = {}
for line in (Path(__file__).parent.parent / '.env').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip()

API_KEY = env['RWGPS_API_KEY']
AUTH_TOKEN = env['RWGPS_AUTH_TOKEN']
BASE_PARAMS = f'apikey={API_KEY}&auth_token={AUTH_TOKEN}'

# Load reference route (the good one) to get elevation data and POI structure
ref = json.loads((RIDE_DIR / 'rwgps-route-54613793.json').read_text())
ref_tps = ref['track_points']
ref_pois = ref['points_of_interest']
ref_cps = ref['course_points']

print(f"Reference route: {len(ref_tps)} TPs, {len(ref_cps)} CPs, {len(ref_pois)} POIs")
print(f"  Elevation range: {min(tp['e'] for tp in ref_tps):.0f} - {max(tp['e'] for tp in ref_tps):.0f}m")

# Step 1: Create empty route
print("\nStep 1: POST /routes.json...")
boundary = '----DomTest'
parts = []
for name, value in {'apikey': API_KEY, 'auth_token': AUTH_TOKEN, 'route[name]': 'VoR200 Full Test'}.items():
    parts.append(f'--{boundary}\r\n'.encode())
    parts.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
    parts.append(f'{value}\r\n'.encode())
parts.append(f'--{boundary}--\r\n'.encode())

req = urllib.request.Request(
    'https://ridewithgps.com/routes.json',
    data=b''.join(parts),
    headers={'Content-Type': f'multipart/form-data; boundary={boundary}'},
    method='POST',
)
with urllib.request.urlopen(req) as resp:
    result = json.loads(resp.read())
route_id = result['route']['id']
print(f"  Created route {route_id}")

# Step 2: PUT everything — track_points (with ele), course_points, points_of_interest
print(f"\nStep 2: PUT track + course points + POIs...")

# Strip server-generated fields from POIs, keep what we control
pois_to_send = []
for p in ref_pois:
    pois_to_send.append({
        't': p['t'],       # 31 = checkpoint
        'n': p['n'],       # name
        'lat': p['lat'],
        'lng': p['lng'],
        'd': p.get('d', ''),  # description
    })

payload = json.dumps({'route': {
    'track_points': ref_tps,        # includes elevation + S + R
    'course_points': ref_cps,       # includes all cue data
    'points_of_interest': pois_to_send,
}}).encode()

url = f'https://ridewithgps.com/routes/{route_id}.json?{BASE_PARAMS}&version=2'
req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='PUT')

try:
    with urllib.request.urlopen(req) as resp:
        data = json.loads(resp.read())
    r = data.get('route', data)
    print(f"  Distance: {r.get('distance', 0)/1000:.1f} km")
    print(f"  Elevation gain: {r.get('elevation_gain')}")
    print(f"  Track points: {len(r.get('track_points', []))}")
    print(f"  Course points: {len(r.get('course_points', []))}")
    print(f"  POIs: {len(r.get('points_of_interest', []))}")
    
    # Check if track points now have elevation
    new_tps = r.get('track_points', [])
    if new_tps:
        print(f"  TP[0] ele: {new_tps[0].get('e', 'MISSING')}")
        print(f"  TP keys: {list(new_tps[0].keys())}")
    
    print(f"\n  https://ridewithgps.com/routes/{route_id}")
except urllib.error.HTTPError as e:
    body = e.read().decode()[:500]
    print(f"  PUT failed ({e.code}): {body}")
    # Cleanup
    try:
        urllib.request.urlopen(urllib.request.Request(
            f'https://ridewithgps.com/routes/{route_id}.json?{BASE_PARAMS}', method='DELETE'))
        print(f"  Cleaned up route {route_id}")
    except Exception:
        pass
