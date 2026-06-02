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

RWGPS auth token is available (`RWGPS_AUTH_TOKEN` in `.env`). Future: RWGPS OAuth federated via Cognito.

**Testable:** Fetch a route from RWGPS or parse a GPX file, get a simplified polyline JSON out.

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
- [x] `src/agent/tools/pace.ts` — `pace_check` tool: snap position, calc time in hand, and flag off-route estimates when the rider is materially away from the route
- [ ] `src/agent/tools/nearby.ts` — `nearby` tool: query services by category/radius/direction
- [ ] `src/agent/tools/schedule.ts` — `schedule` tool: upcoming controls and timing
- [ ] Integration test: mock GPS position + message → verify agent response includes time in hand
- [ ] AWS profile: `slowtarget`, region: `eu-west-2`
- [ ] Add cross-turn conversation continuity in the active provider path (store and reuse per-user model context across messages, not only within one tool loop).
- [ ] Evaluate provider-level prompt caching strategy and guardrails: OpenAI reuse controls in the current path, plus Anthropic/Bedrock prompt-caching options when Bedrock is re-enabled.
- [ ] Add token-cost and latency instrumentation for cached vs non-cached prompts to verify real benefit before enabling by default.

**Testable:** Send "how am I doing?" with a lat/lon, get a sensible response.

---

## Stage 7 — Telegram Bot + AWS Deployment
**Goal:** Talk to Domestique from your Android phone via Telegram.

- [x] `src/channels/telegram.ts` — Telegram Bot API: handle text, voice, and location messages
- [x] `src/channels/webhook.ts` — Lambda handler for Telegram webhook
- [x] `src/channels/api.ts` — Lambda handler: POST `/ask` (REST API, for testing/future channels)
- [x] `src/channels/lambda-http.ts` — API Gateway/Lambda adapter routing `/ask`, Telegram webhook, and RWGPS auth endpoints
- [x] `src/channels/lambda-entrypoint.ts` — concrete deployable Lambda `handler` created from environment configuration
- [x] Lambda adapter supports both API Gateway HTTP API (v2) and REST API (v1) event shapes
- [x] Preferred Telegram webhook path is `/telegram/domestique/webhook`, with `/telegram/webhook` kept as a compatibility alias during rollout
- [x] Add `GET /health` endpoint for deployment readiness checks through the shared Lambda router, including the current app version
- [x] Add Telegram `/about` command returning app version, health status, environment, and current ride context summary
- [ ] Create Telegram bot via @BotFather, store token in `.env`
- [ ] AWS CDK or SAM template for Lambda + API Gateway
- [ ] Register Telegram webhook URL → API Gateway endpoint
- [ ] Load ride context.json at Lambda init (cold start)
- [ ] Handle voice messages → Telegram server-side transcription → agent
- [ ] Handle live location sharing → store latest position per chat
- [ ] Handle text messages → agent with latest GPS position
- [ ] Deploy to AWS (`slowtarget` profile, `eu-west-2`)

**Testable:** Message the Telegram bot, get a response. Share live location, send voice message "how am I doing?", get a paced answer.

---

## Stage 7.1 — Multi-User Foundation, Persistence, and Observability
**Goal:** make bot conversations user-aware, durable, and auditable.

- [x] Use Telegram `user_id` plus `chat_id` as the identity anchor for bot conversations.
- [ ] Use Telegram Login Widget only if a future web UI needs sign-in; it is not the auth mechanism for bot messages.
- [x] Persist per-user documents for preferences, RWGPS API keys, favorite locations, rides, and conversation history.
- [x] File-backed local document store for development, with DynamoDB adapter available behind configuration for AWS deployment.
- [x] Encrypt RWGPS OAuth tokens at rest in persisted user documents when `APP_DATA_ENCRYPTION_KEY` is configured.
- [x] Mint broker-issued app session tokens after RWGPS login.
- [x] Detect and persist preference hints from user utterances (response style and sticky instruction notes).
- [x] Keep one active ride per user for the current product shape, while allowing future expansion later.
- [x] Log every utterance and command with request and user correlation IDs.
- [x] Log exceptions with clear error messages and stack traces, while redacting secrets and API keys.
- [x] Add routine security scans plus regular refactors to keep methods small, named well, and easy to reason about.
- [x] Keep channel identity separate from account auth: Telegram IDs route messages, while RWGPS and Cognito handle account linking and secrets.

**Testable:** two Telegram users keep separate ride state and preferences; logs show distinct correlation IDs for commands and errors.

---

## Stage 8 — RWGPS OAuth + Cognito (Auth)
**Goal:** Federated auth so future users can link their own RWGPS accounts.

- [x] Implement RWGPS OAuth broker core (authorization URL builder, code exchange, callback handler, and broker-issued app session token minting).
- [x] Add API-facing handlers for starting link flow and completing OAuth callbacks.
- [x] Wire endpoint-ready HTTP routing for `/ask`, `/telegram/webhook`, `/rwgps/link/start`, and `/rwgps/callback`.
- [x] Treat RWGPS OAuth callback (`/rwgps/callback`) as the only required RWGPS inbound URL for the current product shape.
- [ ] Do not consume RWGPS event webhooks by default; add explicit ingestion only when we need background sync from RWGPS item updates.
- [ ] Create Cognito User Pool
- [ ] Register RWGPS as an OAuth identity provider in Cognito
- [ ] Token exchange: Cognito ID token → access RWGPS API on behalf of user
- [ ] Update `ingest-rwgps.ts` to use Cognito-brokered tokens (or fall back to env auth_token)
- [ ] Protect API Gateway endpoints with Cognito authorizer
- [ ] Add post-link default ride behavior: when linking succeeds, resolve the newest RWGPS route and store it as suggested active ride context.
- [ ] Add optional pre-prepare pipeline: enqueue context generation for newest/specified RWGPS rides after link completion.

**Testable:** Authenticate via RWGPS OAuth flow, fetch a private route using the brokered token.

---

## Stage 9 — Weather & Web Search
**Goal:** Fill the remaining tool gaps.

- [ ] `src/agent/tools/weather.ts` — Open-Meteo API (free, no key needed) for current + 3h forecast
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
3. **Stage 2** — Route ingestion (RWGPS + GPX) ✱
4. **Stage 4** — Schedule builder (flat pace) ✱
5. **Stage 5** — CLI prepare command ✱
6. **Stage 6** — Agent core (Bedrock) ✱
7. **Stage 7** — Telegram bot + AWS deploy ✱

That's stages 0-2 + 4-7. Stage 3 (OSM services) can be skipped for a first ride — the agent will still answer pace questions without it. Stages 8-10 are post-ride polish.

---

## Resolved Decisions

| Decision | Choice | Notes |
|----------|--------|-------|
| Hosting | AWS Lambda + API Gateway | `slowtarget` profile, `eu-west-2` |
| LLM | AWS Bedrock (Claude) | Haiku for cost, Sonnet for quality |
| Pace model | Flat speed | Elevation adjustment deferred |
| Primary channel | Telegram Bot | Android phone, voice + live location |
| Telegram bot mapping | Dev uses spoke (`@FullValueDevBot`); prod uses crank (`@FullValueBot`) | Set via `TELEGRAM_BOT_TOKEN` in GitHub environment secrets |
| Telegram bot IDs | Not hardcoded in repo; resolved from Telegram `getMe` at runtime | `/about` reports bot identity; IDs should be recorded per environment after first deploy |
| Conversation identity | Telegram `user_id` + `chat_id` | Bot flows are identity-bound; web login, if added, should use Telegram Login Widget or a separate auth provider |
| Persistence model | User/ride documents with per-user preferences, keys, favorites, rides, and history | Stored locally by default, with a DynamoDB adapter available for AWS deployment |
| Persistence runtime | File-backed document store by default, DynamoDB via env for AWS deployment | Durable local persistence today; DynamoDB adapter is available behind configuration |
| Observability | Structured command and error logging | Every utterance/command gets a correlation id; exceptions log error details and stack traces, with secrets redacted |
| Security and engineering | Scan often, refactor regularly | Run security checks after meaningful commits and keep methods small, explicit, and DRY |
| RWGPS auth | RWGPS is OAuth 2.0 only; use a thin backend OAuth broker with Cognito for app/session boundaries | Prefer standards-based auth where possible, but do not assume OIDC identity claims from RWGPS |
| RWGPS auth | Auth token (env) → Cognito + OAuth (future) | Token available now |
| RWGPS inbound integration | OAuth callback now; event webhooks later by explicit opt-in | Register `/rwgps/callback` for client OAuth and avoid RWGPS notifications webhook until an ingestion worker is built |
| Weather | Open-Meteo | Free, no API key needed |
| Package manager | npm | |

## Open Questions

These need answers before or during implementation:

1. **RWGPS OAuth broker details** — mint an app session token after RWGPS login, then keep Telegram plus the broker-issued session token as the app-facing identity boundary.
2. **Default linked-ride rule** — should "latest route" auto-activate, only suggest with confirmation, or require explicit `/ride set`?
3. **Controls** — does the club ride have timing controls, or just a target average?
4. **AWS Bedrock model access** — need to enable Claude models in `eu-west-2` via the Bedrock console. Have you done this before?
5. **Telegram bot IDs** — confirm and record the real Telegram numeric bot IDs for `dev` (spoke, `@FullValueDevBot`) and `prod` (crank, `@FullValueBot`) from `/about` after environment deployment.
