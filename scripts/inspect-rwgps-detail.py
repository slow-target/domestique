#!/usr/bin/env python3
"""Inspect RWGPS route details - POI structure and GPX export format."""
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

route_id = sys.argv[1] if len(sys.argv) > 1 else '54613678'
action = sys.argv[2] if len(sys.argv) > 2 else 'pois'

if action == 'pois':
    url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
    with urllib.request.urlopen(url) as resp:
        data = json.loads(resp.read())
    route = data.get('route', data)
    pois = route.get('points_of_interest', [])
    print(f"=== {len(pois)} POIs ===")
    for i, p in enumerate(pois[:10]):
        print(f"\nPOI {i}:")
        for k, v in sorted(p.items()):
            print(f"  {k}: {v}")

elif action == 'gpx':
    url = f'https://ridewithgps.com/routes/{route_id}.gpx?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
    with urllib.request.urlopen(url) as resp:
        gpx = resp.read().decode()
    # Print first 200 lines
    for i, line in enumerate(gpx.splitlines()[:200]):
        print(line)

elif action == 'cues':
    url = f'https://ridewithgps.com/routes/{route_id}.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}'
    with urllib.request.urlopen(url) as resp:
        data = json.loads(resp.read())
    route = data.get('route', data)
    cps = route.get('course_points', [])
    print(f"=== {len(cps)} COURSE POINTS ===")
    for i, cp in enumerate(cps[:20]):
        print(f"\nCP {i}:")
        for k, v in sorted(cp.items()):
            print(f"  {k}: {v}")
