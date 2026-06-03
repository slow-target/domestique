# Domestique — AI Riding Companion

## Project Overview

**Domestique** is an AI-powered real-time riding companion for long-distance cycling. Named after the cycling teammate who does the unglamorous support work — fetching water, reading the road, pacing — this is a "directeur sportif in your ear."

Given any route (RWGPS link or GPX file), a target pace, and a start time, Domestique:
1. **Prepares** a ride context (route geometry, nearby services, pace schedule)
2. **Accompanies** you in real time via voice/text chat (Telegram, Siri Shortcut, or API)
3. **Answers** questions like "How am I doing?", "Where's the next café?", "Nearest train station?"

## Architecture

```
domestique/
├── src/
│   ├── prep/                    # BEFORE RIDE — run once per route
│   │   ├── ingest-rwgps.ts      #   Fetch route from RWGPS API or parse GPX
│   │   ├── simplify-route.ts    #   Reduce trackpoints, build searchable polyline
│   │   ├── fetch-services.ts    #   OSM Overpass queries along route corridor
│   │   ├── calc-schedule.ts     #   Pace table from distance + target speed + elevation
│   │   └── build-context.ts     #   Bundle into ride context JSON
│   │
│   ├── agent/                   # THE BRAIN — LLM agent with tools
│   │   ├── agent.ts             #   Claude agent orchestration
│   │   ├── system-prompt.ts     #   Dynamic prompt built from ride context
│   │   └── tools/
│   │       ├── pace.ts          #   Snap GPS → route km, calc time in hand
│   │       ├── nearby.ts        #   Spatial query: services near current position
│   │       ├── schedule.ts      #   Control/checkpoint timing lookups
│   │       ├── weather.ts       #   Live weather at current/upcoming location
│   │       └── search.ts        #   Web search for ad-hoc queries
│   │
│   ├── spatial/                 # GEOMETRY — shared by prep and agent
│   │   ├── snap-to-route.ts     #   GPS coord → nearest point on route polyline
│   │   ├── haversine.ts         #   Great-circle distance calculations
│   │   └── corridor.ts          #   "Within X km of route" bounding queries
│   │
│   └── channels/                # COMMS — how the rider talks to the bot
│       ├── telegram.ts          #   Telegram Bot (primary — voice, text, live location)
│       ├── api.ts               #   REST API (testing, future channels)
│       └── webhook.ts           #   Telegram webhook handler for Lambda
│
├── cli/                         # CLI for ride preparation
│   └── prepare.ts               #   `domestique prepare --rwgps URL --pace 25 --start "..."`
│
├── rides/                       # Generated ride contexts (one per prepared ride)
│   └── .gitkeep
│
├── data/                        # Static reference data (optional enrichment)
│   └── .gitkeep
│
└── docs/                        # Architecture, plans, decisions
    ├── architecture.html
    └── implementation-plan.html
```

## Tech Stack

- **Language:** TypeScript (Node.js)
- **LLM:** AWS Bedrock (Claude Haiku/Sonnet) via `@aws-sdk/client-bedrock-runtime` tool-use
- **Spatial:** In-memory polyline index, Haversine distance, no external DB needed
- **Data sources:** RWGPS API, OSM Overpass API, Open-Meteo (free, keyless)
- **Channels:** Telegram Bot (primary — Android), REST API, WhatsApp/Discord (future)
- **Hosting:** AWS Lambda + API Gateway (free tier), AWS profile: `slowtarget`
- **Package manager:** npm

## Key Concepts

### Route Snapping
Every interaction starts with: "where is the rider on the route?" A GPS coordinate (lat/lon) is snapped to the nearest point on the pre-loaded route polyline, yielding a **cumulative km** value. All service data is indexed by cumulative km, making lookups O(log n).

### Pace Calculation
Given cumulative km and current time, compare against the expected schedule (start time + distance / target pace, adjusted for elevation). Report as **time in hand** — the rider's buffer before missing a target.

### Ride Context
A single JSON bundle containing everything the agent needs: simplified route polyline, pace schedule, pre-fetched services (cafés, shops, stations, bike shops), control points with timing windows. Built once during prep, loaded into memory at ride time.

### Corridor Queries
Services are pre-fetched within a configurable corridor (default 5 km) of the route. At query time, results are filtered by proximity to current position and direction of travel.

## Coding Conventions

- TypeScript strict mode, ES modules
- Functional style where practical; classes for stateful services (agent session, Telegram bot)
- Keep methods and handlers small; extract named helpers before complexity becomes a lint problem.
- Design for multi-user isolation: Telegram bot flows should key identity from Telegram `user_id` and `chat_id`, with explicit per-user documents for preferences, keys, rides, favorites, and history.
- Keep channel identity separate from account auth: Telegram IDs route messages, while RWGPS/Cognito handles account linking and secrets.
- Default the app-state store to durable document persistence, with file-backed local state for development and a DynamoDB adapter for AWS deployment.
- Encrypt RWGPS OAuth tokens at rest in persisted user documents (file and DynamoDB paths) using `APP_DATA_ENCRYPTION_KEY`.
- Log every incoming utterance and command with correlation identifiers; log exceptions with error messages and stack traces, and never log secrets or API keys.
- Treat security as routine work: after meaningful commits, run tests, build, and a dependency/security scan before pushing when auth, persistence, or network code changed.
- All distances in **kilometres**, all coordinates as `{ lat: number; lon: number }`
- Times as ISO 8601 strings or Unix timestamps; durations in seconds internally, formatted for display
- Test with Vitest; aim for unit tests on spatial functions and agent tool handlers
- Environment config via `.env` files (never committed); validated at startup

## Agent Tool Design

Each tool the LLM can call should:
1. Accept minimal parameters (the agent decides what to ask for)
2. Return structured data the agent can narrate naturally
3. Include relevant context (e.g. "open until 22:00" alongside a café name)
4. Fail gracefully with a helpful message if data is unavailable

## Working With This Repo

```bash
# Prepare a ride
npx domestique prepare --rwgps https://ridewithgps.com/routes/12345 --pace 25 --start "2026-04-19 08:00"

# Primary interface: Telegram bot — talk to @domestique_bot
# Also available via REST API:
curl -X POST https://<api-gw-url>/ask \
  -d '{"text": "how am I doing?", "lat": 51.5, "lon": -2.3, "ride": "club-100k"}'

# Run tests
npm test
```

## AWS Resources

- **Lambda:** Handles Telegram webhook + `/ask` REST endpoint
- **API Gateway:** HTTPS endpoint for the Lambda
- **Bedrock:** Claude model access (Haiku for cost, Sonnet for quality)
- **Cognito (future):** RWGPS OAuth federation for multi-user auth
- **S3 (optional, future):** Store prepared ride contexts
- **Profile:** `slowtarget` — all AWS CLI/SDK calls use this profile
- **Region:** eu-west-2 (London) unless there's a reason to change

## Related Repos

- **cycling/lejog2026** — Route planning and data for LEL/LEJOG 2026 audax. Domestique was born from the data work done there and will be a consumer of that data for the LEJOG ride context.

## Skills

- **gpx-rwgps** (`.github/skills/gpx-rwgps/`) — Building enriched GPX files for RideWithGPS upload: waypoint structure, Garmin proximity extensions, route sheet parsing, abbreviation expansion, distance matching, and RWGPS import quirks.
