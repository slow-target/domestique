#!/usr/bin/env python3
"""Inspect an RWGPS route to understand its structure."""
import json
import sys
import urllib.request
from pathlib import Path

# Load credentials from .env
env_path = Path(__file__).parent.parent / '.env'
env = {}
if env_path.exists():
    for line in env_path.read_text().splitlines():
        if '=' in line and not line.startswith('#'):
            k, v = line.split('=', 1)
            env[k.strip()] = v.strip()

API_KEY = env.get('RWGPS_API_KEY', '')
AUTH_TOKEN = env.get('RWGPS_AUTH_TOKEN', '')

route_id = sys.argv[1] if len(sys.argv) > 1 else '54613678'

url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
with urllib.request.urlopen(url) as resp:
    data = json.loads(resp.read())

route = data.get('route', data)

print(f"Name: {route.get('name')}")
print(f"Distance: {(route.get('distance') or 0)/1000:.1f} km")
print(f"Elevation gain: {route.get('elevation_gain', '?')} m")
print(f"Type: {route.get('type')}")
print(f"Track points: {len(route.get('track_points', []))}")
print(f"Course points: {len(route.get('course_points', []))}")
print(f"POIs: {len(route.get('points_of_interest', []))}")

print("\n=== COURSE POINTS ===")
for cp in route.get('course_points', []):
    d = cp.get('d', 0) / 1000
    print(f"  {d:6.1f} km  [{cp.get('t', '?'):12s}]  {cp.get('n', '?')}")

print(f"\n=== POIs ({len(route.get('points_of_interest', []))}) ===")
for p in route.get('points_of_interest', []):
    print(f"  {p.get('name', '?')} @ ({p.get('lat', '?')}, {p.get('lng', '?')})")

# Also dump top-level keys for exploration
print(f"\n=== TOP-LEVEL KEYS ===")
for k in sorted(route.keys()):
    v = route[k]
    if isinstance(v, list):
        print(f"  {k}: list[{len(v)}]")
    elif isinstance(v, dict):
        print(f"  {k}: dict{list(v.keys())[:5]}")
    else:
        print(f"  {k}: {v}")
