#!/usr/bin/env python3
"""Detailed inspection of RWGPS route - course points and GPX export."""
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

# Full JSON
url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
with urllib.request.urlopen(url) as resp:
    data = json.loads(resp.read())
route = data.get('route', data)

print('=== COURSE POINTS (full detail) ===')
for i, cp in enumerate(route.get('course_points', [])):
    print(f'\nCP {i}:')
    for k, v in sorted(cp.items()):
        print(f'  {k}: {v}')

print('\n=== POIs (full detail) ===')
for i, p in enumerate(route.get('points_of_interest', [])):
    print(f'\nPOI {i}:')
    for k, v in sorted(p.items()):
        print(f'  {k}: {v}')

# GPX export
print('\n=== GPX EXPORT ===')
gpx_url = f'https://ridewithgps.com/routes/{route_id}.gpx?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
with urllib.request.urlopen(gpx_url) as resp:
    gpx = resp.read().decode()

# Save to file
out = Path(__file__).parent.parent / 'rides' / 'vor200' / 'rwgps-export.gpx'
out.write_text(gpx)
print(f'Saved to {out}')

# Show non-trkpt content
for line in gpx.splitlines():
    if 'trkpt' not in line:
        print(line)
