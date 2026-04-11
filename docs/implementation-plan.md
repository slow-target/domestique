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
**Goal:** The brain — Claude with tools that query the ride context.

- [ ] `src/agent/agent.ts` — Anthropic API client with tool-use, loads ride context
- [ ] `src/agent/system-prompt.ts` — dynamic prompt builder from context metadata
- [ ] `src/agent/tools/pace.ts` — `pace_check` tool: snap position, calc time in hand
- [ ] `src/agent/tools/nearby.ts` — `nearby` tool: query services by category/radius/direction
- [ ] `src/agent/tools/schedule.ts` — `schedule` tool: upcoming controls and timing
- [ ] Integration test: mock GPS position + message → verify agent response includes time in hand

**Testable:** Send "how am I doing?" with a lat/lon, get a sensible response.

---

## Stage 7 — Telegram Bot
**Goal:** Talk to it from your phone.

- [ ] `src/channels/telegram.ts` — Telegram Bot API webhook handler
- [ ] Handle text messages → forward to agent → reply with text
- [ ] Handle voice messages → use Telegram's transcription → forward to agent
- [ ] Handle location sharing → update rider's current position
- [ ] Handle live location → continuous position updates
- [ ] Basic session management: one active ride per chat

**Testable:** Message the Telegram bot, get a response. Share location, ask "how am I doing?", get a paced answer.

---

## Stage 8 — Voice & Siri Shortcut
**Goal:** Hands-free interaction while riding.

- [ ] REST API endpoint (`src/channels/api.ts`): POST `/ask` with `{ text, lat, lon }`
- [ ] iOS Siri Shortcut: "Hey Siri, ask Domestique" → captures voice → sends to API → reads response aloud
- [ ] Document the Shortcut setup steps
- [ ] Optional: server-side TTS (ElevenLabs or similar) for richer voice responses

**Testable:** Trigger Siri Shortcut on phone, hear an answer read aloud.

---

## Stage 9 — Weather & Web Search
**Goal:** Fill the remaining tool gaps.

- [ ] `src/agent/tools/weather.ts` — OpenWeather API (or Open-Meteo, free) for current + 3h forecast
- [ ] `src/agent/tools/search.ts` — web search (Brave Search API or SearXNG) for ad-hoc queries
- [ ] Agent can now answer: "is it going to rain?", "what time does Tesco close?"

**Testable:** Ask about weather, get current conditions. Ask an ad-hoc question, get a web-sourced answer.

---

## Stage 10 — LEJOG Integration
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
4. **Stage 4** — Schedule builder (simple flat pace) ✱
5. **Stage 5** — CLI prepare command ✱
6. **Stage 6** — Agent core ✱
7. **Stage 7** — Telegram bot ✱

That's stages 0-2 + 4-7. Stage 3 (OSM services) can be skipped for a first ride — you can add it right after, and the agent will still answer pace questions without it. Stages 8-10 are post-ride polish.

---

## Open Questions

These need answers before or during implementation:

1. **RWGPS API key** — Do you have one? Free tier is sufficient. Otherwise we start GPX-only.
2. **Anthropic API key** — Needed for Claude tool-use. Have you got one, or prefer OpenAI?
3. **Telegram Bot Token** — Create via @BotFather. What name for the bot? `@domestique_bot`?
4. **Your upcoming ride** — Do you have a RWGPS link or GPX file for it? Distance, start time, target pace?
5. **Controls** — Does the club ride have timing controls, or just a target average?
6. **Weather API** — Open-Meteo is free and keyless. OpenWeather needs a key. Preference?
7. **Hosting** — Fly.io free tier is fine for MVP. Or run locally during the ride (phone → laptop hotspot → bot)?
8. **Elevation adjustment** — For pace calculation, should we factor in climbing or keep it simple (flat pace)?
