# Architecture

## System Overview

Domestique is a two-phase system: **prep** (before the ride) and **companion** (during the ride).

```
┌─────────────────────────────────────────────────────────────────┐
│                        PREP PHASE                               │
│                    (hours/days before ride)                      │
│                                                                 │
│  RWGPS URL ──┐                                                  │
│  or GPX file ─┤                                                 │
│  Pace target ─┤──▶ prepare CLI ──▶ rides/<name>/context.json    │
│  Start time ──┤       │                                         │
│  Controls ────┘       ├─▶ Fetch route from RWGPS API            │
│                       ├─▶ Simplify to polyline + distance index  │
│                       ├─▶ Query OSM Overpass for services        │
│                       ├─▶ Build pace schedule (with elevation)   │
│                       └─▶ Bundle into single context.json        │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                      COMPANION PHASE                            │
│                       (during ride)                             │
│                                                                 │
│  ┌──────────┐    ┌────────────────┐    ┌────────────────────┐  │
│  │  Rider   │    │   Channel      │    │   Agent            │  │
│  │  Phone   │───▶│   (Telegram /  │───▶│   (Claude + Tools) │  │
│  │          │◀───│    API)        │◀───│                    │  │
│  │  GPS ────│───▶│                │    │   Tools:           │  │
│  │  Voice ──│───▶│   Voice→Text   │    │   ├─ pace_check    │  │
│  │  Text ───│───▶│   Text→Voice   │    │   ├─ nearby        │  │
│  └──────────┘    └────────────────┘    │   ├─ schedule      │  │
│                                        │   ├─ weather       │  │
│                                        │   └─ web_search    │  │
│                                        │                    │  │
│                                        │   Context:         │  │
│                                        │   └─ context.json  │  │
│                                        └────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

## Prep Pipeline Detail

### 1. Route Ingestion (`ingest-rwgps.ts`)

Accepts either:
- A Ride With GPS route URL → uses RWGPS API v2 to fetch track data as GeoJSON
- A GPX file path → parses GPX XML into the same internal format

Output: Array of `{ lat, lon, elevation }` trackpoints.

**RWGPS API:** Free tier allows route downloads. Requires API key (personal use is fine). Alternative: scrape the GPX download link. We should support both API and direct GPX to avoid vendor lock-in.

### 2. Route Simplification (`simplify-route.ts`)

Raw RWGPS routes can have 10,000+ trackpoints. We need:
- **Simplified polyline** (Ramer-Douglas-Peucker, ~500-1000 points) for snap-to-route
- **Cumulative distance index** mapping each simplified point to a km value
- **Elevation profile** for pace adjustment

The snap-to-route function needs to be fast (< 10ms) since it's called on every interaction.

### 3. Service Fetching (`fetch-services.ts`)

For each section of route, query OSM Overpass API for:
- `amenity=cafe|restaurant|pub|fast_food`
- `shop=convenience|supermarket`
- `shop=bicycle`
- `railway=station|halt`
- `amenity=fuel` (for shops at petrol stations)
- `amenity=toilets`
- `amenity=drinking_water`

Query strategy: Build a corridor polygon (route ± 5km), chunk into bounding boxes to stay within Overpass limits, deduplicate results.

Each result gets:
- Name, type, coordinates
- Opening hours (if available in OSM)
- Distance from route (perpendicular distance to nearest route segment)
- Cumulative route km (where on the route it's closest to)

### 4. Schedule Builder (`calc-schedule.ts`)

Given start time and target pace (km/h), build a timeline:
- Pure flat-pace schedule: `km / pace = hours from start`
- Elevation-adjusted: Reduce effective pace on climbs (e.g., Naismith's rule adaptation)
- Control windows: For events with time controls, validate that pace meets all cutoffs

Output: Array of `{ km, expected_time_iso, elevation_m, notes }`.

### 5. Context Bundler (`build-context.ts`)

Combines all outputs into a single `context.json`:

```typescript
interface RideContext {
  meta: {
    name: string;
    rwgps_url?: string;
    target_pace_kmh: number;
    start_time: string;        // ISO 8601
    total_distance_km: number;
    total_elevation_m: number;
  };
  route: {
    points: Array<{ lat: number; lon: number; ele: number; km: number }>;
  };
  schedule: Array<{
    km: number;
    expected_time: string;     // ISO 8601
    elevation_m: number;
  }>;
  controls?: Array<{
    name: string;
    km: number;
    opens?: string;
    closes?: string;
    type: string;
  }>;
  services: {
    food: Array<ServicePoint>;
    bike_shops: Array<ServicePoint>;
    stations: Array<ServicePoint>;
    water: Array<ServicePoint>;
    toilets: Array<ServicePoint>;
  };
}

interface ServicePoint {
  name: string;
  type: string;
  lat: number;
  lon: number;
  km: number;                   // cumulative route km
  distance_from_route_m: number;
  opening_hours?: string;
  phone?: string;
  website?: string;
  notes?: string;
}
```

## Agent Design

### System Prompt Strategy

The system prompt is built dynamically from the ride context:

```
You are Domestique, an AI cycling companion. You are riding with {rider_name}
on {ride_name}, a {total_km}km route starting at {start_time}.

Target pace: {pace}km/h. Current ride status will be provided by tools.

You speak like a knowledgeable, calm riding companion. Be concise — the rider
is on a bike and hearing this through earbuds. Lead with the key number
(time in hand, distance to next stop), then add detail if helpful.

When the rider asks "how am I doing?", use the pace_check tool.
When they ask about food/services/stations, use the nearby tool.
For control timing, use the schedule tool.
```

### Tool Definitions

Each tool receives the rider's current GPS position (injected automatically from the latest location update) and returns structured data for the agent to narrate.

**`pace_check`**: Core "how am I doing?" tool
- Inputs: `lat`, `lon`, `timestamp`
- Process: Snap to route → get cumulative km → look up expected time at that km → diff
- Returns: `{ route_km, leg, time_elapsed, time_expected, time_in_hand, pace_actual_kmh, next_control, next_control_km, next_control_closes }`

**`nearby`**: "What's near me?" spatial query
- Inputs: `lat`, `lon`, `category` (food|station|bike_shop|water|all), `radius_km`, `direction` (ahead|behind|both)
- Returns: Array of services sorted by distance, with opening hours

**`schedule`**: Control/checkpoint timings
- Inputs: `lat`, `lon`
- Returns: Upcoming controls with distances, closing times, time in hand for each

**`weather`**: Current and forecast weather
- Inputs: `lat`, `lon`
- Returns: Current conditions, wind, precipitation forecast for next 3 hours

**`search`**: Fallback web search for anything not in context
- Inputs: `query`
- Returns: Search results summary

## Data Flow During a Ride

```
1. Rider shares live location in Telegram (or phone sends GPS via webhook)
2. Location stored as "latest position" in server memory
3. Rider sends voice message → Telegram transcribes → text arrives at bot
4. Bot constructs agent call:
   - System prompt (from ride context)
   - User message (transcribed text)
   - Available tools (with latest GPS auto-injected)
5. Claude reasons, calls tools as needed
6. Bot sends text response back to Telegram
7. If voice mode: TTS converts response, sends as voice message
```

## Deployment

### Minimal (MVP)
- Single Node.js process on Fly.io or Railway
- All ride context loaded in memory at startup
- Telegram webhook for messages
- Environment variables for API keys

### Scaled (later, if needed)
- Multiple ride sessions (different riders/rides)
- Persistent session storage (SQLite or Redis)
- Background location processing pipeline
- PWA frontend for non-Telegram users
