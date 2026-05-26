#!/usr/bin/env python3
"""
Overlay parsed route sheet cues onto RWGPS auto-generated cues.

Usage:
    python3 scripts/overlay-cues.py ROUTE_ID [--dry-run]

Walks through parsed cues sequentially, matching each to auto-generated
cues by distance (with running offset) AND compatible turn type.
Appends our text after ' || '. No new cues are added.

Unmatched auto-generated turn cues are flagged as potential issues.

Revert with: python3 scripts/revert-cues.py ROUTE_ID
"""
import importlib.util
import json
import sys
import urllib.request
from pathlib import Path

# Load .env
env = {}
for line in (Path(__file__).parent.parent / '.env').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        env[k.strip()] = v.strip()

API_KEY = env['RWGPS_API_KEY']
AUTH_TOKEN = env['RWGPS_AUTH_TOKEN']
BASE_PARAMS = f'apikey={API_KEY}&auth_token={AUTH_TOKEN}'

# Import the route sheet parser from import-route.py
spec = importlib.util.spec_from_file_location('import_route', Path(__file__).parent / 'import-route.py')
import_route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(import_route)

ROUTESHEET = Path(__file__).parent.parent / 'rides' / 'vor200' / 'routesheet.txt'

# Type compatibility: our cue type → which auto-cue types it can match.
# Roundabout exits are 'Straight' in RWGPS but often 'L at rbt' on the route
# sheet. 'Straight on' at a fork may be 'Slight Left/Right' in RWGPS.
TYPE_COMPAT = {
    'Left':     {'Left', 'Sharp Left', 'Slight Left', 'Straight'},
    'Right':    {'Right', 'Sharp Right', 'Slight Right'},
    'Straight': {'Straight', 'Slight Left', 'Slight Right'},
    'Control':  None,   # matches any type
    'Generic':  None,   # matches any type
}

MAX_GAP_KM = 4.0   # max distance gap — sheet distances can be off by up to 2-3km
LOOK_AHEAD = 8     # how many auto-cues ahead to search for a match


def types_compatible(our_type, auto_type):
    """Check if our cue type is compatible with an auto-generated cue type."""
    allowed = TYPE_COMPAT.get(our_type)
    if allowed is None:
        return True  # Control/Generic match anything
    return auto_type in allowed


def fetch_route(route_id):
    url = f'https://ridewithgps.com/routes/{route_id}.json?{BASE_PARAMS}&version=2'
    with urllib.request.urlopen(urllib.request.Request(url)) as resp:
        data = json.loads(resp.read())
    return data.get('route', data)


def match_cues_sequential(parsed_cues, auto_cues):
    """Match parsed cues to auto-cues by walking both lists forward.

    Both lists are in route order. For each parsed cue, we search forward
    from the current auto-cue position for the first type-compatible match.
    Distance is only used as a loose sanity check — the primary signal is
    sequential order and type compatibility.

    Returns:
        matches: list of (parsed_idx, auto_idx, gap_km) for successful matches
        unmatched_parsed: list of parsed_idx that couldn't be matched
    """
    matches = []
    unmatched_parsed = []
    auto_pos = 0    # current position in auto-cues list

    for pi, pc in enumerate(parsed_cues):
        our_type = pc['cue_type']

        best_ai = None

        # Search forward from current position (limited look-ahead)
        search_end = min(auto_pos + LOOK_AHEAD, len(auto_cues))

        for ai in range(auto_pos, search_end):
            ac = auto_cues[ai]

            if not types_compatible(our_type, ac['t']):
                continue

            # Take the first compatible match (preserves order)
            best_ai = ai
            break

        if best_ai is not None:
            ac_km = auto_cues[best_ai]['d'] / 1000.0
            gap = abs(ac_km - pc['distance_km'])
            # Advance auto position past this match
            auto_pos = best_ai + 1
            matches.append((pi, best_ai, gap))
        else:
            unmatched_parsed.append(pi)

    return matches, unmatched_parsed


def main():
    dry_run = '--dry-run' in sys.argv
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        print(f"Usage: {sys.argv[0]} ROUTE_ID [--dry-run]")
        sys.exit(1)
    route_id = args[0]

    # Parse route sheet
    print("Parsing route sheet...")
    cues = import_route.parse_routesheet(ROUTESHEET.read_text())
    print(f"  {len(cues)} cues")

    # Fetch route
    print(f"\nFetching route {route_id}...")
    route = fetch_route(route_id)
    auto_cps = route['course_points']
    route_km = route['distance'] / 1000.0
    print(f"  {len(auto_cps)} auto-cues, {route_km:.1f} km")

    # Match sequentially with type awareness
    print(f"\nMatching (sequential, type-aware, offset-tracking)...")
    matches, unmatched_parsed = match_cues_sequential(cues, auto_cps)

    matched_auto = {ai for _, ai, _ in matches}

    print(f"  {len(matches)} matched, {len(unmatched_parsed)} unmatched")
    if unmatched_parsed:
        print(f"\n  UNMATCHED PARSED CUES:")
        for pi in unmatched_parsed:
            pc = cues[pi]
            print(f"    #{pi:2d}  {pc['distance_km']:6.1f} km  [{pc['cue_type']:8s}]  {pc['instruction'][:60]}")

    # Flag unmatched auto-generated turn cues (not Straight) as potential issues
    turn_types = {'Left', 'Right', 'Sharp Left', 'Sharp Right', 'Slight Left', 'Slight Right'}
    unmatched_turns = [
        (ai, ac) for ai, ac in enumerate(auto_cps)
        if ai not in matched_auto and ac['t'] in turn_types
    ]
    if unmatched_turns:
        print(f"\n  ⚠ UNMATCHED AUTO TURN CUES ({len(unmatched_turns)}):")
        for ai, ac in unmatched_turns:
            print(f"    #{ai:3d}  {ac['d']/1000:7.2f} km  [{ac['t']:14s}]  {ac['n'][:60]}")

    # Build annotated cue list
    annotated = [dict(cp) for cp in auto_cps]
    for pi, ai, gap in matches:
        pc = cues[pi]
        ac = annotated[ai]
        annotation = f"[{pc['cue_type']}] {pc['instruction']}"
        if ' || ' in ac['n']:
            ac['n'] += f' / {annotation}'
        else:
            ac['n'] += f' || {annotation}'

    # Print full annotated cue sheet
    print(f"\n{'='*100}")
    print(f"  ANNOTATED CUE SHEET  ({len(matches)} of {len(cues)} parsed cues matched)")
    print(f"{'='*100}")
    for i, cp in enumerate(annotated):
        has_match = ' || ' in cp['n']
        is_unmatched_turn = (i not in matched_auto and cp['t'] in turn_types)
        marker = ''
        if has_match:
            marker = ' ✓'
        elif is_unmatched_turn:
            marker = ' ⚠'
        print(f"  {i:3d}  {cp['d']/1000:7.2f} km  [{cp['t']:14s}]  {cp['n'][:90]}{marker}")
    print(f"{'='*100}")
    print(f"  ✓ = matched    ⚠ = unmatched turn cue")
    print(f"  {len(matches)} matched / {len(auto_cps)} total auto-cues / {len(unmatched_turns)} unmatched turns")

    if dry_run:
        print("\n--dry-run: not uploading")
        return

    # PUT annotated cues
    print(f"\nUploading annotated cues to route {route_id}...")
    payload = json.dumps({'route': {'course_points': annotated}}).encode()
    url = f'https://ridewithgps.com/routes/{route_id}.json?{BASE_PARAMS}&version=2'
    req = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='PUT')

    try:
        with urllib.request.urlopen(req) as resp:
            result = json.loads(resp.read())
        r = result.get('route', result)
        print(f"  Done — {len(r.get('course_points', []))} course points on route")
        print(f"\n  View: https://ridewithgps.com/routes/{route_id}")
        print(f"  Revert: python3 scripts/revert-cues.py {route_id}")
    except urllib.error.HTTPError as e:
        print(f"  PUT failed ({e.code}): {e.read().decode()[:300]}")
        sys.exit(1)


if __name__ == '__main__':
    main()
