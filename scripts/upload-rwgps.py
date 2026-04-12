#!/usr/bin/env python3
"""Upload GPX to RWGPS via their import endpoint."""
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

gpx_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / 'rides/vor200/vor200-enriched.gpx'
gpx_content = gpx_path.read_bytes()

boundary = '----DomestiqueUpload'

# Try multiple import endpoints and payload formats
attempts = [
    # 1. trips.json (import as trip/ride)
    {
        'url': 'https://ridewithgps.com/trips.json',
        'fields': {'apikey': API_KEY, 'auth_token': AUTH_TOKEN},
    },
    # 2. routes/import.json
    {
        'url': 'https://ridewithgps.com/routes/import.json',
        'fields': {'apikey': API_KEY, 'auth_token': AUTH_TOKEN},
    },
    # 3. imports.json  
    {
        'url': 'https://ridewithgps.com/imports.json',
        'fields': {'apikey': API_KEY, 'auth_token': AUTH_TOKEN},
    },
    # 4. routes.json with route[name] param
    {
        'url': 'https://ridewithgps.com/routes.json',
        'fields': {'apikey': API_KEY, 'auth_token': AUTH_TOKEN, 'route[name]': 'Valley of the Rocks 200k'},
    },
]

for attempt in attempts:
    parts = []
    for fname, fval in attempt['fields'].items():
        parts.append(f'--{boundary}\r\n'.encode())
        parts.append(f'Content-Disposition: form-data; name="{fname}"\r\n\r\n'.encode())
        parts.append(f'{fval}\r\n'.encode())
    
    parts.append(f'--{boundary}\r\n'.encode())
    parts.append(f'Content-Disposition: form-data; name="file"; filename="{gpx_path.name}"\r\n'.encode())
    parts.append(b'Content-Type: application/gpx+xml\r\n\r\n')
    parts.append(gpx_content)
    parts.append(b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())

    req = urllib.request.Request(
        attempt['url'],
        data=b''.join(parts),
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}'},
        method='POST',
    )

    try:
        with urllib.request.urlopen(req) as resp:
            result = json.loads(resp.read())
            # Look for route or trip ID
            for key in ['route', 'trip']:
                obj = result.get(key, {})
                if isinstance(obj, dict) and 'id' in obj:
                    print(f"SUCCESS via {attempt['url']}")
                    print(f"  {key}: https://ridewithgps.com/{key}s/{obj['id']}")
                    print(f"  Response keys: {list(result.keys())}")
                    sys.exit(0)
            print(f"SUCCESS via {attempt['url']} (unknown format)")
            print(f"  Keys: {list(result.keys())}")
            print(f"  First 500 chars: {json.dumps(result)[:500]}")
            sys.exit(0)
    except urllib.error.HTTPError as e:
        body = e.read().decode()[:200]
        print(f"  {attempt['url']}: HTTP {e.code} -> {body}")

print("\nAll upload endpoints failed. Import manually at https://ridewithgps.com/import")
