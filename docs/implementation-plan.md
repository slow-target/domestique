# Implementation Plan

## Staged delivery, each stage produces something testable.

---

## Stage 0 — Project Skeleton
**Goal:** Buildable TypeScript project with CI basics.

- [ ] `package.json` with TypeScript, Vitest, tsx, eslint
- [ ] `tsconfig.json` (strict, ES modules, Node 22+ target)
- [ ] `.env.example` with all required keys documented
- [ ] `.gitignore` (node_modules, .env, rides/*/context.json)
- [ ] Basic npm scripts: `build`, `dev`, `test`, `lint`
- [ ] GitHub Actions: lint + test on push

**Testable:** `npm run build` succeeds, `npm test` runs (empty suite).

---

## Stage 1 — Spatial Core
**Goal:** The geometry engine that everything else depends on.

- [ ] `src/spatial/haversine.ts` — distance between two lat/lon points
- [ ] `src/spatial/snap-to-route.ts` — given a polyline and a GPS point, find nearest point on route and return cumulative km
- [ ] `src/spatial/corridor.ts` — filter a list of points to those within X km of the route
- [ ] Unit tests with known coordinates and expected distances
- [ ] Benchmark: snap-to-route < 10ms on 1000-point polyline

**Testable:** `npm test` passes with spatial unit tests.

---

## Stage 2 — Route Ingestion & Simplification
**Goal:** Turn a RWGPS URL or GPX file into a simplified, indexed polyline.

- [ ] `src/prep/ingest-rwgps.ts` — fetch route via RWGPS API (JSON track data) OR parse a `.gpx` file
- [ ] `src/prep/simplify-route.ts` — Ramer-Douglas-Peucker simplification, compute cumulative km and elevation at each point
- [ ] Integration test: ingest a real route, verify point count reduced, distances correct

**Decision needed:** RWGPS API key — do you have one, or should we start GPX-only?

**Testable:** Feed a GPX file in, get a simplified polyline JSON out.

---

## Stage 3 — Service Fetching (OSM Overpass)
**Goal:** For a given route, find all nearby amenities.

- [ ] `src/prep/fetch-services.ts` — query Overpass API for food, shops, stations, bike shops, water, toilets within route corridor
- [ ] Chunked bounding-box queries to respect Overpass rate limits
- [ ] Map OSM tags to our service categories
- [ ] Snap each service to nearest route point → assign cumulative km
- [ ] Cache raw Overpass responses to avoid re-fetching during development

**Testable:** Run against a short route, get a JSON list of services with km values.

---

## Stage 4 — Schedule Builder
**Goal:** Given distance, elevation, pace target, and start time → a timing plan.

- [ ] `src/prep/calc-schedule.ts` — build time-at-km schedule
- [ ] Flat pace model first (distance / speed)
- [ ] Elevation adjustment (optional, configurable): penalise climbs
- [ ] Control validation: if controls are specified, check that target pace meets all cutoffs
- [ ] Unit tests with known routes and expected times

**Testable:** Generate schedule for a 100 km ride at 25 km/h, verify km 50 = start + 2h.

---

## Stage 5 — Context Bundler & CLI
**Goal:** `domestique prepare` command that runs the full prep pipeline.

- [ ] `src/prep/build-context.ts` — combines route, services, schedule into `context.json`
- [ ] `cli/prepare.ts` — CLI entry point with flags: `--rwgps`, `--gpx`, `--pace`, `--start`, `--name`, `--controls`, `--corridor`
- [ ] Writes output to `rides/<name>/context.json`
- [ ] End-to-end test: prepare a ride from GPX, verify context.json is valid

**Testable:** Run CLI, get a ride context file, inspect it.

---

## Stage 6 — Agent Core (LLM + Tools)
**Goal:** The brain — Claude on Bedrock with tools that query the ride context.

- [ ] `src/agent/agent.ts` — AWS Bedrock client (`@aws-sdk/client-bedrock-runtime`) with tool-use, loads ride context
- [ ] `src/agent/system-prompt.ts` — dynamic prompt builder from context metadata
- [ ] `src/agent/tools/pace.ts` — `pace_check` tool: snap position, calc time in hand
- [ ] `src/agent/tools/nearby.ts` — `nearby` tool: query services by category/radius/direction
- [ ] `src/agent/tools/schedule.ts` — `schedule` tool: upcoming controls and timing
- [ ] Integration test: mock GPS position + message → verify agent response includes time in hand
- [ ] AWS profile: `slowtarget`, region: `eu-west-2`

**Testable:** Send "how am I doing?" with a lat/lon, get a sensible response.

---

## Stage 7 — REST API + AWS Deployment
**Goal:** Deploy the agent as an API you can call from your phone.

- [ ] `src/channels/api.ts` — Lambda handler: POST `/ask` with `{ text, lat, lon, ride }`
- [ ] AWS CDK or SAM template for Lambda + API Gateway
- [ ] Load ride context.json at Lambda init (cold start)
- [ ] Simple API key auth (prevent random internet access)
- [ ] Deploy to AWS (`slowtarget` profile, `eu-west-2`)
- [ ] Test via curl: send a question with GPS coords, get a response

**Testable:** `curl -X POST https://<url>/ask -d '{"text":"how am I doing?","lat":51.5,"lon":-2.3}'` returns a sensible answer.

---

## Stage 8 — Siri Shortcut (Hands-Free)
**Goal:** Talk to Domestique while riding, no hands.

- [ ] Build iOS Siri Shortcut:
  - Trigger: "Hey Siri, ask Domestique"
  - Dictate text → capture speech
  - Get current location (lat/lon)
  - POST to API Gateway `/ask` endpoint
  - Read response aloud via Siri TTS
- [ ] Document the Shortcut setup with screenshots
- [ ] Test on a real bike ride (walk around the block first)
- [ ] Optional: iCloud Shortcut sharing link for easy install

**Testable:** Say "Hey Siri, ask Domestique how am I doing?" on your phone, hear a paced answer.

---

## Stage 9 — Weather & Web Search
**Goal:** Fill the remaining tool gaps.

- [ ] `src/agent/tools/weather.ts` — Open-Meteo API (free, no key needed) for current + 3h forecast
- [ ] `src/agent/tools/search.ts` — web search (Brave Search API or SearXNG) for ad-hoc queries
- [ ] Agent can now answer: "is it going to rain?", "what time does Tesco close?"

**Testable:** Ask about weather, get current conditions. Ask an ad-hoc question, get a web-sourced answer.

---

## Stage 10 — Additional Channels
**Goal:** Expand beyond Siri Shortcut for riders who prefer messaging apps.

- [ ] WhatsApp Cloud API integration (Meta Business account required)
- [ ] Discord bot integration
- [ ] Channel-agnostic adapter pattern: each channel maps to `{ text, lat?, lon?, ride }` and calls the same agent
- [ ] Location fallback: if no GPS in message, use last known position or ask

**Testable:** Send a WhatsApp or Discord message, get the same quality answer as via Siri.

---

## Stage 11 — LEJOG Integration
**Goal:** Import the lejog2026 data as a first-class ride context.

- [ ] Import script: convert lejog2026 CSVs/GPX → domestique `context.json`
- [ ] Include control timing windows from control-card.csv
- [ ] Include pre-curated refreshment/station/bike-shop data (richer than OSM alone)
- [ ] Merge OSM data with curated data (prefer curated where both exist)

**Testable:** Prepare LEJOG ride, ask "where's the next control?", get correct timing info.

---

## Priority for Your Upcoming Ride (1 week out)

To have something usable for your club ride, focus on:

1. **Stage 0** — Skeleton ✱
2. **Stage 1** — Spatial core ✱
3. **Stage 2** — Route ingestion (GPX at minimum) ✱
4. **Stage 4** — Schedule builder (flat pace) ✱
5. **Stage 5** — CLI prepare command ✱
6. **Stage 6** — Agent core (Bedrock) ✱
7. **Stage 7** — REST API + AWS deploy ✱
8. **Stage 8** — Siri Shortcut ✱

That's stages 0-2 + 4-8. Stage 3 (OSM services) can be skipped for a first ride — you can add it right after, and the agent will still answer pace questions without it. Stages 9-11 are post-ride polish.

---

## Resolved Decisions

| Decision | Choice | Notes |
|----------|--------|-------|
| Hosting | AWS Lambda + API Gateway | `slowtarget` profile, `eu-west-2` |
| LLM | AWS Bedrock (Claude) | Haiku for cost, Sonnet for quality |
| Pace model | Flat speed | Elevation adjustment deferred |
| Primary channel | REST API + Siri Shortcut | No new apps to install |
| Future channels | WhatsApp, Discord | After MVP |
| Weather | Open-Meteo | Free, no API key needed |
| Package manager | npm | |

## Open Questions

These need answers before or during implementation:

1. **RWGPS API key** — You're getting one. Start GPX-only, add RWGPS when key arrives.
2. **Your upcoming ride** — RWGPS link or GPX file? Distance, start time, target pace?
3. **Controls** — Does the club ride have timing controls, or just a target average?
4. **AWS Bedrock model access** — Need to enable Claude models in `eu-west-2` via the Bedrock console. Have you done this before?
5. **Siri Shortcut** — Are you on iOS? (Siri Shortcuts are iOS/macOS only.)
