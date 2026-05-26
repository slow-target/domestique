#!/usr/bin/env python3
"""Test: create empty route via POST, then PUT track_points + course_points."""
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


def haversine(lat1, lon1, lat2, lon2):
    R = 6371000.0  # metres
    lat1, lon1, lat2, lon2 = map(math.radians, [lat1, lon1, lat2, lon2])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return R * 2 * math.asin(math.sqrt(a))


# Parse GPX for track points
ns = {'gpx': 'http://www.topografix.com/GPX/1/1'}
tree = ET.parse(RIDE_DIR / 'vor200.gpx')
root = tree.getroot()

track_points = []
cum_dist = 0.0
prev = None
for trkpt in root.findall('.//gpx:trkpt', ns):
    lat = float(trkpt.get('lat'))
    lon = float(trkpt.get('lon'))
    ele_el = trkpt.find('gpx:ele', ns)
    ele = float(ele_el.text) if ele_el is not None else 0.0
    if prev:
        cum_dist += haversine(prev[0], prev[1], lat, lon)
    track_points.append({'x': lon, 'y': lat, 'e': round(ele, 1), 'd': round(cum_dist, 1)})
    prev = (lat, lon)

print(f"Parsed {len(track_points)} track points, {cum_dist/1000:.1f} km")

# Step 1: Create empty route
print("\nStep 1: POST /routes.json...")
boundary = '----DomTest'
parts = []
for name, value in {'apikey': API_KEY, 'auth_token': AUTH_TOKEN, 'route[name]': 'VoR200 API Test'}.items():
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

# Step 2: PUT track_points onto the route
print(f"\nStep 2: PUT track_points to /routes/{route_id}.json...")
payload = json.dumps({'route': {'track_points': track_points}}).encode()
url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}&version=2'
req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='PUT')

try:
    with urllib.request.urlopen(req) as resp:
        data = json.loads(resp.read())
    r = data.get('route', data)
    print(f"  distance: {r.get('distance')}")
    print(f"  elevation_gain: {r.get('elevation_gain')}")
    print(f"  track_points: {len(r.get('track_points', []))}")
    print(f"  has_course_points: {r.get('has_course_points')}")
    print(f"  https://ridewithgps.com/routes/{route_id}")
except urllib.error.HTTPError as e:
    print(f"  PUT failed ({e.code}): {e.read().decode()[:500]}")

# Step 3: Cleanup — delete the test route
print(f"\nCleanup: DELETE /routes/{route_id}.json")
req = urllib.request.Request(
    f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}',
    method='DELETE',
)
try:
    with urllib.request.urlopen(req) as resp:
        print(f"  Deleted ({resp.status})")
except urllib.error.HTTPError as e:
    print(f"  Delete failed ({e.code})")
