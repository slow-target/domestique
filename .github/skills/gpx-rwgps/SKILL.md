---
name: gpx-rwgps
description: "Build enriched GPX files for RideWithGPS upload. Use when creating GPX with waypoints, course points, controls, cue sheets, route sheets, Garmin extensions, or RWGPS import. Also use for parsing audax/sportive route sheets and expanding cycling abbreviations."
---

# GPX for RWGPS Upload

Build enriched GPX files that import cleanly into RideWithGPS with proper waypoints, cue sheets, and control markers.

## GPX Structure for RWGPS

RWGPS accepts GPX 1.1 files via manual import at https://ridewithgps.com/import. The enriched GPX should contain:

1. **Control waypoints** (`<wpt>` with `<type>checkpoint</type>`) — auto-included in route
2. **Track** (`<trk>` → `<trkseg>` → `<trkpt>`) — the route line

**IMPORTANT**: Do NOT use `<rte>` / `<rtept>` elements. RWGPS interprets these as a second route to navigate between the points, doubling the total distance.

### Required GPX Skeleton

```xml
<?xml version='1.0' encoding='utf-8'?>
<gpx xmlns="http://www.topografix.com/GPX/1/1"
     xmlns:gpxx="http://www.garmin.com/xmlschemas/GpxExtensions/v3"
     version="1.1"
     creator="domestique">
  <metadata>
    <name>Route Name</name>
  </metadata>
  <!-- checkpoint waypoints (auto-included in route) -->
  <wpt lat="51.040260" lon="-3.550520">
    <name>CONTROL: Dulverton</name>
    <cmt>control</cmt>
    <sym>Dot</sym>
    <type>checkpoint</type>
    <extensions>
      <gpxx:WaypointExtension>
        <gpxx:Proximity>200</gpxx:Proximity>
      </gpxx:WaypointExtension>
    </extensions>
  </wpt>
  <!-- ... more waypoints ... -->
  <trk>
    <name>Route Name</name>
    <trkseg>
      <trkpt lat="50.799420" lon="-3.194520">
        <ele>152.3</ele>
      </trkpt>
      <!-- ... -->
    </trkseg>
  </trk>
</gpx>
```

### RWGPS Import Behaviour (Empirical, April 2026)

| GPX Element | RWGPS Result |
|---|---|
| `<wpt>` with `<type>checkpoint</type>` + `<cmt>control</cmt>` | **Checkpoint POI (type 31)** — auto-included in route, shown with control icon on map |
| `<wpt>` with any other `<type>` or no type | Regular POI (type 17) — info icon, NOT auto-included in route |
| `<trk>` → `<trkseg>` → `<trkpt>` | Track line on map |
| `<rte>` → `<rtept>` | **BROKEN** — draws lines between rtepts as a SECOND route, doubling distance. Do NOT use. |

### Key Rules

- **No `<rte>` elements**: This is the most important rule. RWGPS will double your route distance.
- **Checkpoint format**: Use exactly `<type>checkpoint</type>` + `<cmt>control</cmt>` for controls. This is the format RWGPS's own GPX export uses.
- **Cue sheet / QSheet behaviour on import is not fully understood**: When the original (non-enriched) GPX was imported, RWGPS auto-generated a cue sheet (QSheet) from the track — the only thing missing was control points. After enriching the GPX with `<wpt type="checkpoint">` elements, the QSheet was no longer generated on import. This suggests RWGPS may auto-generate turn-by-turn cues from clean track-only GPX but skips this when waypoints are present. **TODO**: investigate what GPX structure triggers RWGPS auto-QSheet generation — it may be possible to get controls + cue sheet in a single GPX import without needing the API PUT step.
- **Current workaround (two-step)**: (1) manual GPX import for track + controls, (2) PUT course points via API (see RWGPS Course Point API section below). This works but is clumsy — ideally the enriched GPX would produce both controls and QSheet on import.
- **Name length**: RWGPS truncates waypoint names at ~40 characters. Keep `<name>` concise; put full text in `<desc>`.
- **Coordinate precision**: Use 6 decimal places for lat/lon (`f"{lat:.6f}"`).
- **Elevation**: Include `<ele>` on trackpoints when available; RWGPS fills from its DEM if missing.
- **Namespace**: Declare `xmlns:gpxx` on the root `<gpx>` element if using Garmin proximity alerts.

## Waypoint Types

### Control Waypoints (audax/sportive)

Controls are checkpoints where proof of passage is required. Use RWGPS's checkpoint format so they auto-include on import:

```xml
<wpt lat="51.040260" lon="-3.550520">
  <name>CONTROL: Dulverton</name>
  <cmt>control</cmt>
  <sym>Dot</sym>
  <type>checkpoint</type>
  <extensions>
    <gpxx:WaypointExtension>
      <gpxx:Proximity>200</gpxx:Proximity>
    </gpxx:WaypointExtension>
  </extensions>
</wpt>
```

Critical fields for RWGPS checkpoint recognition:
- `<type>checkpoint</type>` — **must be exactly this** (not "Control", "control", etc.)
- `<cmt>control</cmt>` — RWGPS checks this for the checkpoint sub-type
- `<sym>Dot</sym>` — the symbol RWGPS uses for its own checkpoint exports

```python
CONTROL_NAMES = {
    'control1': 'CONTROL: Location Name (Venue)',
    'Start': 'Start - Town',
    'Finish': 'Finish - Town',
}
```

- Prefix control names with `CONTROL:` for visibility
- Include the venue name in parentheses — riders need to find the specific place

### Cue/Course Point Waypoints

Turn-by-turn directions from a route sheet. RWGPS maps these to its own course point types:

| RWGPS Type | Usage |
|---|---|
| `Left` | Left turn, fork left, bear left |
| `Right` | Right turn, fork right, bear right |
| `Straight` | Straight on, roundabout exit, continue |
| `Control` | Control checkpoint, info point |
| `Generic` | Informational (town name, landmark) |

## Route Sheet Parsing

Organiser route sheets (PDF or text) use terse abbreviations. Parse and expand them for the GPX cue sheet.

### Common Cycling Route Sheet Abbreviations

| Abbreviation | Expansion |
|---|---|
| L | Left |
| R | Right |
| SO | Straight on |
| SOX | Straight on at crossroads |
| X | crossroads |
| T | T-junction |
| sp | signposted |
| trls | traffic lights |
| rbt | roundabout |
| imm | immediately |
| thro | through |
| no sp | no signpost |

### Abbreviation Expansion Gotchas

- **Order matters**: Expand `SOX` before `SO`, or `SO` will match first and leave a trailing `X`.
- **Context-sensitive L/R**: `L` at the start of a line means "Left turn", but `L` in "on L bend" means "on Left bend". Use `^L\b` for start-of-cue, separate patterns for mid-sentence contexts (`bear L`, `Sharp L`, `1st L`, `on L`, `& L`).
- **Compound cues**: "L&R" means "Left & Right" (chicane). "R & L" means "Right & Left".
- **Named prefixes**: "FINISH R" means "Finish, then Right" — don't expand the R in FINISH.
- **Multi-line cues**: Some route sheets split a single cue across lines — the distance appears on one line, the instruction on the next. Build a state machine that pairs them.

### Distance Matching

Route sheet distances won't match GPX distances exactly (different measurement methods). Scale linearly:

```python
scale = total_gpx_km / total_routesheet_km
adjusted_km = routesheet_km * scale
```

Then find nearest trackpoint by cumulative distance. This works well for routes with the same start/end point.

## Garmin Extensions

### Proximity Alerts

Triggers a notification on Garmin devices when approaching a waypoint:

```xml
<extensions>
  <gpxx:WaypointExtension>
    <gpxx:Proximity>200</gpxx:Proximity>  <!-- metres -->
  </gpxx:WaypointExtension>
</extensions>
```

- **200m** is good for controls (gives time to slow down and look)
- **50m** for precise waypoints (the original GPX from this event used 50m)
- Requires `xmlns:gpxx="http://www.garmin.com/xmlschemas/GpxExtensions/v3"` on the root element

## RWGPS Upload

### API Route Creation (Recommended)

Create a route entirely via API in two calls — no file upload or manual import needed:

1. **POST `/routes.json`** with `route[name]` → creates empty route, returns route ID
2. **PUT `/routes/{id}.json`** with `route[track_points]` + `route[course_points]` → populates track + cue sheet in one call

This is the only reliable programmatic approach. GPX file upload via `POST /routes.json` returns 422.

### Manual Import (Fallback)

Upload a GPX at `https://ridewithgps.com/import` — works for track + checkpoint waypoints. RWGPS auto-generates a QSheet from the track geometry. However, course points from the GPX are not imported.

### API (v1) — Endpoint Reference

RWGPS API v1 requires `apikey` + `auth_token` for authentication.

| Operation | Endpoint | Status |
|---|---|---|
| Read route | `GET /routes/{id}.json` | Works |
| List routes | `GET /users/{id}/routes.json` | Works |
| Delete route | `DELETE /routes/{id}.json` | Works |
| Create empty route | `POST /routes.json` with `route[name]` | **Works** — returns route ID |
| Populate route | `PUT /routes/{id}.json` with `route[track_points]` + `route[course_points]` | **Works** — sets track + cues in one call |
| Upload GPX as file | `POST /routes.json` with `file` (multipart) | **422 error** — "route param missing" |
| Upload GPX as trip | `POST /trips.json` (multipart) | Works (creates trip, not route; async `task_id`) |
| Course points sub-resource | `POST /routes/{id}/course_points.json` | **404 — does not exist** |

### RWGPS Track Point Schema

Each track point in the `route[track_points]` array:

| Field | Type | Description |
|---|---|---|
| `x` | float | Longitude |
| `y` | float | Latitude |
| `e` | float | Elevation in metres |
| `d` | float | Cumulative distance from start in metres |

RWGPS recalculates elevation from its own DEM asynchronously after the PUT.

### RWGPS Course Point API

Course points (cue sheet) can be added via `PUT /routes/{id}.json` **but only with the full internal schema**. Minimal field sets are silently ignored.

#### Required Schema

Each course point must include ALL of these fields:

| Field | Type | Description |
|---|---|---|
| `_e` | int | Enabled flag. Always `1`. |
| `d` | float | Distance from start in **metres** |
| `i` | int | Index into the `track_points` array (0-based) |
| `n` | string | Cue text (e.g. "Right at T-junction signposted Dulverton") |
| `t` | string | Cue type — one of the RWGPS cue types (see table) |
| `x` | float | Longitude of the nearest trackpoint |
| `y` | float | Latitude of the nearest trackpoint |

**Missing any field causes silent failure** — the PUT returns 200 but no course points are persisted.

#### RWGPS Cue Types (for `t` field)

| Type String | Usage |
|---|---|
| `Left` | Left turn, fork left, bear left |
| `Right` | Right turn, fork right, bear right |
| `Straight` | Straight on, roundabout exit, continue |
| `Slight Left` | Slight left, gentle left fork |
| `Slight Right` | Slight right, gentle right fork |
| `Sharp Left` | Sharp left, hairpin left |
| `Sharp Right` | Sharp right, hairpin right |
| `Generic` | Informational (town name, landmark, control) |

#### API Call Example

```python
import requests, os

route_id = 54613793
url = f"https://ridewithgps.com/routes/{route_id}.json"
params = {
    "apikey": os.environ["RWGPS_API_KEY"],
    "auth_token": os.environ["RWGPS_AUTH_TOKEN"],
    "version": "2",
}

# Build course points with full internal schema
course_points = [
    {
        "_e": 1,
        "d": 10900.0,          # distance in metres
        "i": 142,              # trackpoint index
        "n": "Right at traffic lights signposted Cullompton",
        "t": "Right",
        "x": -3.38912,         # longitude
        "y": 50.84523,         # latitude
    },
    # ... more course points
]

resp = requests.put(url, params=params, json={
    "route": {"course_points": course_points}
})
resp.raise_for_status()
```

#### Full API Workflow (Recommended)

1. **POST `/routes.json`** with `route[name]` → creates empty route, returns ID
2. **PUT `/routes/{id}.json`** with `route[track_points]` + `route[course_points]` → populates everything

This creates a complete route with track line and cue sheet in two API calls, no manual import needed.

#### Fallback: Manual Import + API

1. **Import GPX manually** at https://ridewithgps.com/import — creates route with track (+ auto-generated QSheet)
2. **PUT course points via API** — replaces the auto-generated cue sheet with the parsed route sheet

### RWGPS POI Types (Internal)

From the API JSON response, `t` is the POI type:
- `t: 17` — Information (regular waypoint, info icon)
- `t: 31` — Checkpoint (control icon, auto-included in route)

## Python Implementation Pattern

Use `xml.etree.ElementTree` for GPX generation (stdlib, no dependencies):

```python
import xml.etree.ElementTree as ET

gpx = ET.Element('gpx', {
    'xmlns': 'http://www.topografix.com/GPX/1/1',
    'xmlns:gpxx': 'http://www.garmin.com/xmlschemas/GpxExtensions/v3',
    'version': '1.1',
    'creator': 'domestique',
})

# Build the tree, then write with proper indentation
tree = ET.ElementTree(gpx)
ET.indent(tree, space='  ')
tree.write(output_path, encoding='unicode', xml_declaration=True)
```

### Cumulative Distance Calculation

Use Haversine formula to compute cumulative km along trackpoints, then binary/linear search to match route sheet distances to track positions:

```python
def haversine(lat1, lon1, lat2, lon2):
    R = 6371.0
    lat1, lon1, lat2, lon2 = map(math.radians, [lat1, lon1, lat2, lon2])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat/2)**2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon/2)**2
    return R * 2 * math.asin(math.sqrt(a))
```

## Reference Implementation

See [scripts/import-route.py](../../../scripts/import-route.py) for a complete working example that:
- Parses a text route sheet with abbreviation expansion
- Matches cues to GPX track positions via distance scaling
- Preserves original control waypoints with proper names
- Generates an enriched GPX with Garmin proximity extensions
- Uploads cue sheet to RWGPS via API (PUT with full course point schema)
