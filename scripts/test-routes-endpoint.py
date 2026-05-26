#!/usr/bin/env python3
"""Test which RWGPS endpoint creates a route from GPX file upload."""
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
gpx_path = Path(__file__).parent.parent / 'rides/vor200/vor200-enriched.gpx'
gpx_content = gpx_path.read_bytes()
boundary = '----DomTest'


def try_upload(url, fields, file_field='file'):
    parts = []
    for name, value in fields.items():
        parts.append(f'--{boundary}\r\n'.encode())
        parts.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
        parts.append(f'{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\n'.encode())
    parts.append(f'Content-Disposition: form-data; name="{file_field}"; filename="vor200.gpx"\r\nContent-Type: application/gpx+xml\r\n\r\n'.encode())
    parts.append(gpx_content)
    parts.append(b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())

    req = urllib.request.Request(
        url,
        data=b''.join(parts),
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req) as resp:
            result = json.loads(resp.read())
            return ('OK', result)
    except urllib.error.HTTPError as e:
        return (f'HTTP {e.code}', e.read().decode()[:300])


# Test 1: routes.json with route[name]
print("=== Test 1: POST /routes.json with route[name] ===")
status, result = try_upload(
    'https://ridewithgps.com/routes.json',
    {'apikey': API_KEY, 'auth_token': AUTH_TOKEN, 'route[name]': 'VoR200 Test Import'},
)
print(f"  {status}")
if status == 'OK':
    print(f"  {json.dumps(result, indent=2)[:600]}")
else:
    print(f"  {result}")

# Test 2: routes.json with route[name] and file as route[file]
print("\n=== Test 2: POST /routes.json, file_field=route[file] ===")
status, result = try_upload(
    'https://ridewithgps.com/routes.json',
    {'apikey': API_KEY, 'auth_token': AUTH_TOKEN, 'route[name]': 'VoR200 Test Import 2'},
    file_field='route[file]',
)
print(f"  {status}")
if status == 'OK':
    print(f"  {json.dumps(result, indent=2)[:600]}")
else:
    print(f"  {result}")

# Test 3: trips.json (known working — async task)
print("\n=== Test 3: POST /trips.json ===")
status, result = try_upload(
    'https://ridewithgps.com/trips.json',
    {'apikey': API_KEY, 'auth_token': AUTH_TOKEN},
)
print(f"  {status}")
if status == 'OK':
    print(f"  {json.dumps(result, indent=2)[:600]}")
else:
    print(f"  {result}")
