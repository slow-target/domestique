#!/usr/bin/env python3
"""
Parse the Valley of the Rocks route sheet, expand abbreviations,
match cues to GPX track positions, and upload to RWGPS.
"""
import re
import math
import json
import xml.etree.ElementTree as ET
from pathlib import Path
import urllib.request
import urllib.parse

RIDE_DIR = Path(__file__).parent.parent / "rides" / "vor200"
GPX_FILE = RIDE_DIR / "vor200.gpx"
ROUTESHEET = RIDE_DIR / "routesheet.txt"

# --- Abbreviation expansion ---

ABBREVIATIONS = {
    r'\bL\b': 'Left',
    r'\bR\b': 'Right',
    r'\bSO\b': 'Straight on',
    r'\bSOX\b': 'Straight on at crossroads',
    r'\bX\b': 'crossroads',
    r'\bT\b': 'T-junction',
    r'\bsp\b': 'signposted',
    r'\btrls\b': 'traffic lights',
    r'\brbt\b': 'roundabout',
    r'\bimm\b': 'immediately',
    r'\bno sp\b': 'no signpost',
    r'\bthro\b': 'through',
}

# RWGPS course point types
CUE_TYPE_MAP = {
    'L': 'Left',
    'R': 'Right',
    'SO': 'Straight',
    'SOX': 'Straight',
    'Sharp R': 'Right',
    'Sharp L': 'Left',
    'bear R': 'Right',
    'bear L': 'Left',
    '1st L': 'Left',
    '1st R': 'Right',
    '2nd exit': 'Straight',
    'L&R': 'Left',
    'L & R': 'Left',
    'R & L': 'Right',
    'CONTROL': 'Control',
    'FINISH': 'Control',
    'follow': 'Straight',
    'Retrace': 'Straight',
    'Over': 'Straight',
    'Under': 'Straight',
    'pass': 'Straight',
}


def expand_abbreviations(text: str) -> str:
    """Expand route sheet abbreviations to full words."""
    result = text

    # Handle compound abbreviations first (order matters)
    result = re.sub(r'\bSOX\b', 'Straight on at crossroads', result)
    result = re.sub(r'\bSO\b', 'Straight on', result)

    # Expand L/R at the start of a cue
    result = re.sub(r'^L &', 'Left &', result)
    result = re.sub(r'^L&R\b', 'Left & Right', result)
    result = re.sub(r'^L\b', 'Left', result)
    result = re.sub(r'^R &', 'Right &', result)
    result = re.sub(r'^R\b', 'Right', result)

    # Expand L/R after common navigation prefixes
    result = re.sub(r'\band imm\b', 'and immediately', result)
    result = re.sub(r'\bimm R\b', 'immediately Right', result)
    result = re.sub(r'\bimm L\b', 'immediately Left', result)
    result = re.sub(r'\bimm\b', 'immediately', result)

    # Expand remaining standalone L/R after &, and, or whitespace mid-sentence
    result = re.sub(r'& R\b', '& Right', result)
    result = re.sub(r'& L\b', '& Left', result)
    result = re.sub(r'\bFINISH\s+R\b', 'FINISH Right', result)

    # Expand L/R after "and", "&", "1st", "2nd", "Sharp", "bear"
    result = re.sub(r'\bSharp R\b', 'Sharp Right', result)
    result = re.sub(r'\bSharp L\b', 'Sharp Left', result)
    result = re.sub(r'\bbear R\b', 'bear Right', result)
    result = re.sub(r'\bbear L\b', 'bear Left', result)
    result = re.sub(r'\b1st L\b', '1st Left', result)
    result = re.sub(r'\b1st R\b', '1st Right', result)
    result = re.sub(r'\b2nd L\b', '2nd Left', result)
    result = re.sub(r'\b2nd R\b', '2nd Right', result)

    # L/R after "on" (e.g. "on L bend")
    result = re.sub(r'\bon L\b', 'on Left', result)
    result = re.sub(r'\bon R\b', 'on Right', result)

    # "the R" / "the L" (e.g. "on the R after")
    result = re.sub(r'\bthe R\b', 'the right', result)
    result = re.sub(r'\bthe L\b', 'the left', result)

    # L/R at end or before punctuation (e.g. "CONTROL Pack o'Cards(opens at 12) L")
    result = re.sub(r'\) L$', ') Left', result)
    result = re.sub(r'\) R$', ') Right', result)

    # Other abbreviations
    result = re.sub(r'\btrls\b', 'traffic lights', result)
    result = re.sub(r'\brbt\b', 'roundabout', result)
    result = re.sub(r'\brbts\b', 'roundabouts', result)
    result = re.sub(r'\bsp\b', 'signposted', result)
    result = re.sub(r'\bthro\b', 'through', result)
    result = re.sub(r'\bno sp\b', 'no signpost', result)
    result = re.sub(r'no signposted', 'no signpost', result)

    # Expand T-junction but not T in other contexts
    result = re.sub(r'\bat T\b', 'at T-junction', result)

    # Expand X for crossroads
    result = re.sub(r'\bat X\b', 'at crossroads', result)

    return result.strip()


def determine_cue_type(instruction: str) -> str:
    """Map an instruction to an RWGPS cue type."""
    for prefix, cue_type in CUE_TYPE_MAP.items():
        if instruction.startswith(prefix):
            return cue_type
    return 'Generic'


def is_instruction_start(line: str) -> bool:
    """Does this line start a new navigation instruction?"""
    # Direction keywords that begin a new instruction
    prefixes = [
        'L ', 'L&', 'R ', 'SO ', 'SOX', 'Sharp ', 'bear ',
        '1st ', '2nd ', '3rd ', 'Over ', 'Under ', 'CONTROL',
        'FINISH', 'follow', 'Retrace', 'pass ',
    ]
    return any(line.startswith(p) for p in prefixes)


def is_place_name_only(line: str) -> bool:
    """Is this line just a place name in CAPITALS (pass-through point)?"""
    return bool(re.match(r'^[A-Z][A-Z ]+$', line.strip()))


SKIP_LINES = {
    'VALLEY OF THE ROCKS', 'Organised by', 'on behalf of', 'Start:',
    '(East end', '18th April', 'Please ensure', 'roadworthy',
    'checking brakes', 'Some Devon', 'You should bring', "If you can't",
    'with particular', 'Ensure you get', '10 High St, Honiton',
}


def should_skip(line: str) -> bool:
    return any(line.startswith(s) for s in SKIP_LINES)


def parse_routesheet(text: str) -> list[dict]:
    """
    Parse the route sheet text into individual cues with distances.

    Rules:
    - Each line starting with a direction keyword is a separate cue
    - Lines that are just a number are a distance marker for the previous cue(s)
    - Lines ending with a number have inline distance
    - Lines that don't start with a direction keyword are continuations
    - Place names in ALL CAPS are pass-through points (separate cues)
    """
    lines = text.strip().split('\n')
    skip_key = False
    raw_cues = []  # list of (instruction_text, distance_km | None)

    # First pass: extract instruction lines + distance associations
    pending_lines = []
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        i += 1

        if not line:
            continue

        # Skip key/legend blocks
        if line.startswith('Key:-'):
            skip_key = True
            continue
        if skip_key:
            if any(line.startswith(x) for x in ['L -', 'R -', 'SO -', 'X -', 'trls', 'T -', 'rbt', 'sp -']):
                continue
            if '(route passes' in line or 'places in CAPITALS' in line:
                continue
            skip_key = False

        if should_skip(line):
            continue

        # Is this just a distance number?
        dist_match = re.match(r'^(\d+\.?\d*)\s*$', line)
        if dist_match:
            distance = float(dist_match.group(1))
            # Assign to all pending instructions (they share this distance)
            if pending_lines:
                for pl in pending_lines:
                    raw_cues.append((pl, distance))
                pending_lines = []
            continue

        # Does line end with a distance?
        dist_end = re.match(r'^(.+?)\s+(\d{2,}\.\d+|\d{3,})\s*$', line)
        if dist_end:
            text_part = dist_end.group(1).strip()
            distance = float(dist_end.group(2))

            # If there were pending lines, flush them first at this distance
            if pending_lines:
                # Check if text_part is a continuation of the last pending
                if not is_instruction_start(text_part) and not is_place_name_only(text_part):
                    pending_lines[-1] = pending_lines[-1] + ' ' + text_part
                    for pl in pending_lines:
                        raw_cues.append((pl, distance))
                    pending_lines = []
                else:
                    # Flush pending at this distance, then add new one
                    for pl in pending_lines:
                        raw_cues.append((pl, distance))
                    pending_lines = []
                    raw_cues.append((text_part, distance))
            else:
                raw_cues.append((text_part, distance))
            continue

        # It's an instruction or continuation line
        if is_instruction_start(line) or is_place_name_only(line):
            # New instruction
            pending_lines.append(line)
        elif pending_lines:
            # Continuation of the last pending instruction
            pending_lines[-1] = pending_lines[-1] + ' ' + line
        else:
            # Orphan line — start a new pending
            pending_lines.append(line)

    # Flush anything remaining
    for pl in pending_lines:
        raw_cues.append((pl, None))

    # Second pass: build cue objects
    cues = []
    for idx, (text_raw, dist) in enumerate(raw_cues):
        if dist is None:
            # Try to interpolate or skip
            if 'FINISH' in text_raw:
                dist = 209.5
            elif idx == 0:
                dist = 0.0
            else:
                continue  # skip cues with no distance

        cues.append({
            'distance_km': dist,
            'raw_instruction': text_raw,
            'cue_type': determine_cue_type(text_raw),
            'instruction': expand_abbreviations(text_raw),
        })

    # Ensure the very first cue is at km 0 (start of ride)
    if cues and cues[0]['distance_km'] > 1.0:
        cues[0] = {**cues[0], 'distance_km': 0.0}

    return cues


def haversine(lat1, lon1, lat2, lon2) -> float:
    """Return distance in km between two lat/lon points."""
    R = 6371.0
    lat1, lon1, lat2, lon2 = map(math.radians, [lat1, lon1, lat2, lon2])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat/2)**2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon/2)**2
    return R * 2 * math.asin(math.sqrt(a))


def parse_gpx(gpx_path: Path) -> tuple[list[dict], list[dict]]:
    """Parse GPX file, return (track_points, waypoints)."""
    ns = {'gpx': 'http://www.topografix.com/GPX/1/1'}
    tree = ET.parse(gpx_path)
    root = tree.getroot()

    waypoints = []
    for wpt in root.findall('gpx:wpt', ns):
        waypoints.append({
            'lat': float(wpt.get('lat')),
            'lon': float(wpt.get('lon')),
            'name': wpt.find('gpx:name', ns).text if wpt.find('gpx:name', ns) is not None else '',
        })

    track_points = []
    for trkpt in root.findall('.//gpx:trkpt', ns):
        ele_el = trkpt.find('gpx:ele', ns)
        track_points.append({
            'lat': float(trkpt.get('lat')),
            'lon': float(trkpt.get('lon')),
            'ele': float(ele_el.text) if ele_el is not None else 0.0,
        })

    return track_points, waypoints


def compute_cumulative_distances(track_points: list[dict]) -> list[float]:
    """Compute cumulative distance in km at each track point."""
    distances = [0.0]
    for i in range(1, len(track_points)):
        d = haversine(
            track_points[i-1]['lat'], track_points[i-1]['lon'],
            track_points[i]['lat'], track_points[i]['lon']
        )
        distances.append(distances[-1] + d)
    return distances


def find_track_point_at_km(track_points, cumulative_km, target_km):
    """Find the track point index closest to a target cumulative km."""
    best_idx = 0
    best_diff = abs(cumulative_km[0] - target_km)
    for i, km in enumerate(cumulative_km):
        diff = abs(km - target_km)
        if diff < best_diff:
            best_diff = diff
            best_idx = i
    return best_idx


def build_course_points(cues, track_points, cumulative_km):
    """Build RWGPS-compatible course points from parsed cues."""
    total_gpx_km = cumulative_km[-1]
    total_route_km = 209.5
    scale = total_gpx_km / total_route_km

    course_points = []
    for cue in cues:
        # Scale the route sheet km to match GPX track distance
        adjusted_km = cue['distance_km'] * scale
        idx = find_track_point_at_km(track_points, cumulative_km, adjusted_km)
        tp = track_points[idx]

        course_points.append({
            'lat': tp['lat'],
            'lon': tp['lon'],
            'distance_m': int(cumulative_km[idx] * 1000),
            'elevation': tp.get('ele', 0),
            'type': cue['cue_type'],
            'note': cue['instruction'],
            'raw': cue['raw_instruction'],
        })

    return course_points


def build_enriched_gpx(track_points, course_points, output_path: Path):
    """Create a GPX file with track and course points as waypoints."""
    gpx = ET.Element('gpx', {
        'xmlns': 'http://www.topografix.com/GPX/1/1',
        'version': '1.1',
        'creator': 'domestique',
    })

    metadata = ET.SubElement(gpx, 'metadata')
    name = ET.SubElement(metadata, 'name')
    name.text = 'Valley of the Rocks 200k'

    # Add course points as waypoints with cue info
    for cp in course_points:
        wpt = ET.SubElement(gpx, 'wpt', {
            'lat': f"{cp['lat']:.6f}",
            'lon': f"{cp['lon']:.6f}",
        })
        n = ET.SubElement(wpt, 'name')
        n.text = cp['note'][:40]  # RWGPS truncates long names
        desc = ET.SubElement(wpt, 'desc')
        desc.text = cp['note']
        sym = ET.SubElement(wpt, 'sym')
        sym.text = cp['type']
        type_el = ET.SubElement(wpt, 'type')
        type_el.text = cp['type']

    # Add track
    trk = ET.SubElement(gpx, 'trk')
    trk_name = ET.SubElement(trk, 'name')
    trk_name.text = 'Valley of the Rocks 200k'
    trkseg = ET.SubElement(trk, 'trkseg')
    for tp in track_points:
        trkpt = ET.SubElement(trkseg, 'trkpt', {
            'lat': f"{tp['lat']:.6f}",
            'lon': f"{tp['lon']:.6f}",
        })
        if tp.get('ele'):
            ele = ET.SubElement(trkpt, 'ele')
            ele.text = f"{tp['ele']:.1f}"

    tree = ET.ElementTree(gpx)
    ET.indent(tree, space='  ')
    tree.write(output_path, encoding='unicode', xml_declaration=True)
    print(f"Written enriched GPX to {output_path}")


def upload_to_rwgps(gpx_path: Path, auth_token: str):
    """
    Upload GPX to RWGPS using the import endpoint.
    Uses the legacy routes.json endpoint which accepts GPX file uploads.
    """
    url = 'https://ridewithgps.com/routes.json'

    gpx_content = gpx_path.read_bytes()
    boundary = '----DomestiqueUpload'
    parts = []

    def add_field(name, value):
        parts.append(f'--{boundary}\r\n'.encode())
        parts.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
        parts.append(f'{value}\r\n'.encode())

    def add_file(name, filename, content, content_type='application/gpx+xml'):
        parts.append(f'--{boundary}\r\n'.encode())
        parts.append(f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode())
        parts.append(f'Content-Type: {content_type}\r\n\r\n'.encode())
        parts.append(content)
        parts.append(b'\r\n')

    add_field('auth_token', auth_token)
    add_file('file', 'vor200-enriched.gpx', gpx_content)
    parts.append(f'--{boundary}--\r\n'.encode())

    body_bytes = b''.join(parts)

    req = urllib.request.Request(
        url,
        data=body_bytes,
        headers={
            'Content-Type': f'multipart/form-data; boundary={boundary}',
        },
        method='POST',
    )

    try:
        with urllib.request.urlopen(req) as resp:
            result = json.loads(resp.read())
            route_id = result.get('route', {}).get('id')
            print(f"Route created: https://ridewithgps.com/routes/{route_id}")
            return result
    except urllib.error.HTTPError as e:
        error_body = e.read().decode()
        print(f"Upload failed ({e.code}): {error_body}")

        # If auth fails, try with api_key parameter name instead
        if e.code == 401:
            print("\nAuth token may need to be used as api_key.")
            print("Trying alternative auth...")
            parts2 = []
            add_field2 = lambda n, v: (
                parts2.append(f'--{boundary}\r\n'.encode()),
                parts2.append(f'Content-Disposition: form-data; name="{n}"\r\n\r\n'.encode()),
                parts2.append(f'{v}\r\n'.encode()),
            )
            parts2_list = []
            # Build with apikey
            parts2_list.append(f'--{boundary}\r\n'.encode())
            parts2_list.append(b'Content-Disposition: form-data; name="apikey"\r\n\r\n')
            parts2_list.append(f'{auth_token}\r\n'.encode())
            parts2_list.append(f'--{boundary}\r\n'.encode())
            parts2_list.append(b'Content-Disposition: form-data; name="file"; filename="vor200-enriched.gpx"\r\nContent-Type: application/gpx+xml\r\n\r\n')
            parts2_list.append(gpx_content)
            parts2_list.append(b'\r\n')
            parts2_list.append(f'--{boundary}--\r\n'.encode())

            body2 = b''.join(parts2_list)
            req2 = urllib.request.Request(url, data=body2, headers={'Content-Type': f'multipart/form-data; boundary={boundary}'}, method='POST')
            try:
                with urllib.request.urlopen(req2) as resp2:
                    result = json.loads(resp2.read())
                    route_id = result.get('route', {}).get('id')
                    print(f"Route created: https://ridewithgps.com/routes/{route_id}")
                    return result
            except urllib.error.HTTPError as e2:
                print(f"Also failed ({e2.code}): {e2.read().decode()}")

        print("\nYou can manually import the enriched GPX at https://ridewithgps.com/import")
        print(f"File: {gpx_path}")
        return None


def main():
    # Parse GPX
    print("Parsing GPX...")
    track_points, waypoints = parse_gpx(GPX_FILE)
    cumulative_km = compute_cumulative_distances(track_points)
    total_km = cumulative_km[-1]
    print(f"  {len(track_points)} track points, {total_km:.1f} km total")
    print(f"  {len(waypoints)} waypoints (controls): {[w['name'] for w in waypoints]}")

    # Parse route sheet
    print("\nParsing route sheet...")
    routesheet_text = ROUTESHEET.read_text()
    cues = parse_routesheet(routesheet_text)
    print(f"  {len(cues)} cues parsed")

    # Build course points
    print("\nMatching cues to track positions...")
    course_points = build_course_points(cues, track_points, cumulative_km)

    # Print expanded cue sheet
    print("\n=== EXPANDED CUE SHEET ===")
    for cp in course_points:
        print(f"  {cp['distance_m']/1000:6.1f} km  [{cp['type']:8s}]  {cp['note']}")

    # Build enriched GPX
    output_gpx = RIDE_DIR / "vor200-enriched.gpx"
    build_enriched_gpx(track_points, course_points, output_gpx)

    # Try uploading to RWGPS
    import os
    auth_token = os.environ.get('RWGPS_AUTH_TOKEN', '')
    if not auth_token:
        env_path = Path(__file__).parent.parent / '.env'
        if env_path.exists():
            for line in env_path.read_text().splitlines():
                if line.startswith('RWGPS_AUTH_TOKEN=') and not line.endswith('='):
                    auth_token = line.split('=', 1)[1].strip()

    if auth_token:
        print(f"\nUploading to RWGPS...")
        upload_to_rwgps(output_gpx, auth_token)
    else:
        print("\nNo RWGPS_AUTH_TOKEN found. Upload the GPX manually at https://ridewithgps.com/import")


if __name__ == '__main__':
    main()
