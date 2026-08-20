import { parseArgs } from 'node:util';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseGpx } from '../src/prep/parse-gpx.js';
import { ingestRwgps, parseRwgpsUrl } from '../src/prep/ingest-rwgps.js';
import { simplifyRoute } from '../src/prep/simplify-route.js';
import { calcSchedule } from '../src/prep/calc-schedule.js';
import { buildContext } from '../src/prep/build-context.js';
import { fetchServices } from '../src/prep/fetch-services.js';

const { values } = parseArgs({
  options: {
    rwgps: { type: 'string', short: 'r' },
    gpx: { type: 'string', short: 'g' },
    pace: { type: 'string', short: 'p' },
    start: { type: 'string', short: 's' },
    name: { type: 'string', short: 'n' },
    tolerance: { type: 'string', short: 't' },
    help: { type: 'boolean', short: 'h' },
  },
  strict: true,
});

if (values.help) {
  console.log(`domestique prepare — Build a ride context for the companion agent.

Usage:
  npx tsx cli/prepare.ts --gpx <file> --pace <km/h> --start <iso-time> --name <ride-name>
  npx tsx cli/prepare.ts --rwgps <url> --pace <km/h> --start <iso-time> --name <ride-name>

Options:
  --rwgps, -r     RWGPS route URL (e.g. https://ridewithgps.com/routes/12345)
  --gpx, -g       Path to a GPX file
  --pace, -p      Target pace in km/h (required)
  --start, -s     Start time as ISO 8601 string (required)
  --name, -n      Ride name — used for output directory (required)
  --tolerance, -t Route simplification tolerance in km (default 0.02)
  --help, -h      Show this help message

One of --rwgps or --gpx is required. Output: rides/<name>/context.json`);
  process.exit(0);
}

async function main() {
  if (!values.name) {
    console.error('Error: --name is required');
    process.exit(1);
  }
  if (!values.pace) {
    console.error('Error: --pace is required');
    process.exit(1);
  }
  if (!values.start) {
    console.error('Error: --start is required');
    process.exit(1);
  }
  if (!values.rwgps && !values.gpx) {
    console.error('Error: one of --rwgps or --gpx is required');
    process.exit(1);
  }

  const paceKmh = Number.parseFloat(values.pace);
  if (Number.isNaN(paceKmh) || paceKmh <= 0) {
    console.error('Error: --pace must be a positive number');
    process.exit(1);
  }

  const tolerance = values.tolerance ? Number.parseFloat(values.tolerance) : 0.02;

  // 1. Ingest route
  console.log('Ingesting route...');
  let rawPoints: { lat: number; lon: number; ele: number }[];

  if (values.gpx) {
    const gpxPath = resolve(values.gpx);
    const xml = readFileSync(gpxPath, 'utf-8');
    rawPoints = parseGpx(xml);
    console.log(`  Parsed ${rawPoints.length} trackpoints from GPX`);
  } else {
    const routeId = parseRwgpsUrl(values.rwgps as string);
    const authToken = process.env['RWGPS_AUTH_TOKEN'];
    if (!authToken) {
      console.error('Error: RWGPS_AUTH_TOKEN environment variable is required');
      process.exit(1);
    }
    rawPoints = await ingestRwgps(routeId, authToken);
    console.log(`  Fetched ${rawPoints.length} trackpoints from RWGPS`);
  }

  // 2. Simplify
  console.log('Simplifying route...');
  const route = simplifyRoute(rawPoints, tolerance);
  console.log(`  Simplified to ${route.length} points`);

  // 3. Build schedule
  console.log('Building schedule...');
  const schedule = calcSchedule(route, paceKmh, values.start);
  console.log(
    `  Total: ${schedule.total_distance_km.toFixed(1)} km in ${schedule.total_time_hours.toFixed(1)} hours`,
  );
  console.log(`  Finish: ${schedule.finish_time}`);

  // 4. Fetch services along the route
  console.log('Fetching services from OSM...');
  const services = await fetchServices(route);

  // 5. Bundle context
  const context = buildContext({
    name: values.name,
    rwgpsUrl: values.rwgps,
    gpxFile: values.gpx,
    route,
    schedule,
    services,
  });

  // 6. Write output
  const outDir = resolve('rides', values.name);
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, 'context.json');
  writeFileSync(outPath, JSON.stringify(context, null, 2));
  console.log(`\nContext written to ${outPath}`);
}

await main().catch((err: unknown) => {
  console.error('Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
