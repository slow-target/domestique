# Domestique

AI-powered real-time riding companion for long-distance cycling.

Given any route (RWGPS or GPX), a pace target, and a start time — Domestique rides with you, answering questions about your pace, nearby services, and timing via voice or text.

See [docs/architecture.html](docs/architecture.html) for system design and [docs/implementation-plan.html](docs/implementation-plan.html) for the staged build plan.

## Quick Start

```bash
# Prepare a ride
npx domestique prepare --gpx route.gpx --pace 25 --start "2026-04-19 08:00" --name "club-100k"

# Start the companion bot
npx domestique serve --ride club-100k
```

## Environment Setup

Copy `.env.example` to `.env` and set the active LLM provider values.

```bash
cp .env.example .env
```

For the current Stage 6 path, set:

```dotenv
LLM_PROVIDER=openai
OPENAI_API_KEY=<your-openai-api-key>
OPENAI_MODEL=gpt-4.1-mini
```

`BEDROCK_MODEL_ID` can stay set in `.env` as a fallback for the future Bedrock path.

## Lambda Entrypoint

For API Gateway HTTP API integration, use the concrete handler export in:

- `src/channels/lambda-entrypoint.ts`

It exports `handler`, which is created from environment configuration and routes:

- `GET /about`
- `POST /ask`
- `POST /telegram/webhook`
- `POST /rwgps/link/start`
- `GET /rwgps/callback`

Required env for startup:

- `TELEGRAM_BOT_TOKEN`

## Telegram Bot IaC

Deploy now configures Telegram bot integration automatically per environment:

- Sets webhook URL to `<HEALTHCHECK_URL without /health>/telegram/domestique/webhook`
- Applies command definitions from `docs/telegram/commands.json`

This runs in the deploy workflow via:

- `scripts/configure-telegram-bot.mjs`

## OpenAPI + Zod Contracts

HTTP contracts are defined in `docs/openapi.yaml` and generated into Zod schemas at:

- `src/generated/domestique-zod.ts`
- `src/generated/domestique-types.ts` (TypeScript types inferred from generated Zod schemas)

Local regenerate flow after changing the OpenAPI spec or generator inputs:

```bash
npm run openapi:generate
```

That command updates the checked-in generated files under `src/generated/`.

When you change `docs/openapi.yaml`, also commit the resulting updates to:

- `src/generated/domestique-zod.ts`
- `src/generated/domestique-types.ts`

Recommended local check before committing spec changes:

```bash
npm run openapi:check
```

Runtime request/response validation in the HTTP router uses these generated Zod schemas so handlers are checked at runtime and types stay aligned with the spec.

Current Zod docs (v4):

- https://zod.dev/
- https://zod.dev/api

## Route Import (RWGPS)

Import a GPX route with controls and cue sheet into RideWithGPS in one step:

```bash
# Full pipeline: parse route sheet → build enriched GPX → upload to RWGPS → add cue sheet
python3 scripts/import-route.py

# Dry run: parse + build GPX only, no upload
python3 scripts/import-route.py --dry-run

# Add cue sheet to an existing RWGPS route
python3 scripts/import-route.py --route=54613793

# Clone geometry from a different reference RWGPS route before uploading cues
python3 scripts/import-route.py --ref-route=54613793
```

Requires `RWGPS_API_KEY` and `RWGPS_AUTH_TOKEN` in `.env` (see `.env` for format).

The script:
1. Parses the organiser's GPX (track + control waypoints) and text route sheet
2. Expands route sheet abbreviations (L → Left, SO → Straight on, etc.)
3. Matches cues to track positions via distance scaling
4. Builds an enriched GPX with checkpoint waypoints + Garmin proximity alerts
5. Clones track geometry from a reference RWGPS route, then uploads the cue sheet via API

Input files live in `rides/<event>/` — see `rides/vor200/` for an example.

## License

MIT
