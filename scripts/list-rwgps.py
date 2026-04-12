#!/usr/bin/env python3
"""List latest routes and trips on RWGPS."""
import json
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

# Latest routes
url = f'https://ridewithgps.com/users/1722791/routes.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}&offset=0&limit=5'
with urllib.request.urlopen(url) as resp:
    routes = json.loads(resp.read())
print('=== LATEST ROUTES ===')
for r in (routes if isinstance(routes, list) else routes.get('results', [])):
    dist = (r.get('distance') or 0) / 1000
    print(f"  {r.get('id')}: {r.get('name')} ({dist:.0f}km) created={r.get('created_at', '?')}")

# Latest trips
url2 = f'https://ridewithgps.com/users/1722791/trips.json?apikey={API_KEY}&auth_token={AUTH_TOKEN}&offset=0&limit=5'
with urllib.request.urlopen(url2) as resp2:
    trips = json.loads(resp2.read())
print('\n=== LATEST TRIPS ===')
for t in (trips if isinstance(trips, list) else trips.get('results', [])):
    dist = (t.get('distance') or 0) / 1000
    print(f"  {t.get('id')}: {t.get('name')} ({dist:.0f}km) created={t.get('created_at', '?')}")
