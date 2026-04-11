# Domestique

AI-powered real-time riding companion for long-distance cycling.

Given any route (RWGPS or GPX), a pace target, and a start time — Domestique rides with you, answering questions about your pace, nearby services, and timing via voice or text.

See [docs/architecture.md](docs/architecture.md) for system design and [docs/implementation-plan.md](docs/implementation-plan.md) for the staged build plan.

## Quick Start

```bash
# Prepare a ride
npx domestique prepare --gpx route.gpx --pace 25 --start "2026-04-19 08:00" --name "club-100k"

# Start the companion bot
npx domestique serve --ride club-100k
```

## License

MIT
