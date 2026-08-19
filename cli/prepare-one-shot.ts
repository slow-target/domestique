import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { parseRwgpsUrl } from '../src/prep/ingest-rwgps.js';
import type { ServicePoint } from '../src/prep/types.js';

interface RwgpsPoi {
  name?: string;
  lat?: number;
  lng?: number;
  poi_type_name?: string;
}

interface RwgpsRoutePayload {
  points_of_interest?: RwgpsPoi[];
}

interface ContextRoutePoint {
  lat: number;
  lon: number;
  km: number;
}

interface ContextControl {
  name: string;
  km: number;
  type: string;
}

interface ResourceRow {
  cumulative_km: number;
  distance_from_route_m: number;
  group: string;
  type: string;
  name: string;
  opening_hours?: string;
  is_24h?: boolean;
  lat: number;
  lon: number;
  phone?: string;
  website?: string;
  osm_id?: string;
}

interface ResourcesPayload {
  resources?: ResourceRow[];
}

interface RideContext {
  route?: { points?: ContextRoutePoint[] };
  controls?: ContextControl[];
  services?: {
    food: ServicePoint[];
    bike_shops: ServicePoint[];
    stations: ServicePoint[];
    water: ServicePoint[];
    toilets: ServicePoint[];
  };
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earthRadiusM = 6_371_000;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dphi = ((lat2 - lat1) * Math.PI) / 180;
  const dlambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dphi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dlambda / 2) ** 2;
  return earthRadiusM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function nearestRouteKm(routePoints: ContextRoutePoint[], lat: number, lon: number): number {
  let bestDist = Number.POSITIVE_INFINITY;
  let bestKm = 0;

  const coarseStep = Math.max(1, Math.floor(routePoints.length / 1000));
  let bestIndex = 0;
  for (let i = 0; i < routePoints.length; i += coarseStep) {
    const rp = routePoints[i] as ContextRoutePoint;
    const d = haversine(rp.lat, rp.lon, lat, lon);
    if (d < bestDist) {
      bestDist = d;
      bestIndex = i;
      bestKm = rp.km;
    }
  }

  const lower = Math.max(0, bestIndex - 220);
  const upper = Math.min(routePoints.length, bestIndex + 220);
  for (let i = lower; i < upper; i++) {
    const rp = routePoints[i] as ContextRoutePoint;
    const d = haversine(rp.lat, rp.lon, lat, lon);
    if (d < bestDist) {
      bestDist = d;
      bestKm = rp.km;
    }
  }

  return Number(bestKm.toFixed(1));
}

function normalizeControlType(poiTypeName: string, name: string): string {
  const poiType = poiTypeName.toLowerCase();
  const lowerName = name.toLowerCase();

  if (poiType === 'finish' || lowerName.includes('finish')) {
    return 'finish';
  }
  if (poiType === 'start' || lowerName.includes('start')) {
    return 'start';
  }
  if (lowerName.startsWith('info')) {
    return 'short';
  }
  return 'control';
}

function buildControls(routePoints: ContextRoutePoint[], routePayload: RwgpsRoutePayload): ContextControl[] {
  const controls: ContextControl[] = [];

  for (const poi of routePayload.points_of_interest ?? []) {
    if (poi.lat === undefined || poi.lng === undefined) {
      continue;
    }
    const name = poi.name ?? 'Unnamed';
    const type = normalizeControlType(poi.poi_type_name ?? '', name);
    const km = nearestRouteKm(routePoints, poi.lat, poi.lng);
    controls.push({ name, km, type });
  }

  if (!controls.some((c) => c.type === 'start')) {
    controls.push({ name: 'Start', km: 0, type: 'start' });
  }

  const deduped: ContextControl[] = [];
  const seen = new Set<string>();
  const ordered = controls.toSorted((a, b) => a.km - b.km);
  for (const c of ordered) {
    const key = `${c.type}|${c.name.trim().toLowerCase()}|${c.km.toFixed(1)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(c);
  }

  return deduped;
}

function toService(item: ResourceRow): ServicePoint {
  return {
    name: item.name,
    type: item.type,
    lat: item.lat,
    lon: item.lon,
    km: item.cumulative_km,
    distance_from_route_m: item.distance_from_route_m,
    opening_hours: item.opening_hours ?? '',
    phone: item.phone ?? '',
    website: item.website ?? '',
    notes: item.group,
  };
}

function splitServices(rows: ResourceRow[]): RideContext['services'] {
  const services: RideContext['services'] = {
    food: [],
    bike_shops: [],
    stations: [],
    water: [],
    toilets: [],
  };

  for (const row of rows) {
    const type = row.type.toLowerCase();
    const group = row.group.toLowerCase();
    const mapped = toService(row);

    if (type === 'drinking_water') {
      services.water.push(mapped);
      continue;
    }
    if (type === 'toilets') {
      services.toilets.push(mapped);
      continue;
    }
    if (type === 'bicycle' || type === 'bicycle_repair_station') {
      services.bike_shops.push(mapped);
      continue;
    }
    if (type === 'station' || type === 'train_station' || type === 'railway_station') {
      services.stations.push(mapped);
      continue;
    }
    if (group === 'food-drink' || ['cafe', 'restaurant', 'fast_food', 'pub', 'bakery'].includes(type)) {
      services.food.push(mapped);
    }
  }

  const sortByKm = (a: ServicePoint, b: ServicePoint) => a.km - b.km;
  services.food.sort(sortByKm);
  services.bike_shops.sort(sortByKm);
  services.stations.sort(sortByKm);
  services.water.sort(sortByKm);
  services.toilets.sort(sortByKm);

  return services;
}

function runStep(command: string, args: string[]): void {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}`);
  }
}

async function fetchRwgpsPois(rwgps: string, authToken: string): Promise<RwgpsRoutePayload> {
  const routeId = parseRwgpsUrl(rwgps);
  const url = `https://ridewithgps.com/routes/${routeId}.json`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  if (!res.ok) {
    throw new Error(`RWGPS API error: ${res.status} ${res.statusText}`);
  }
  const payload = (await res.json()) as RwgpsRoutePayload & { route?: RwgpsRoutePayload };
  return payload.route ?? payload;
}

const { values } = parseArgs({
  options: {
    rwgps: { type: 'string', short: 'r' },
    name: { type: 'string', short: 'n' },
    pace: { type: 'string', short: 'p' },
    start: { type: 'string', short: 's' },
    tolerance: { type: 'string', short: 't' },
    'buffer-m': { type: 'string', default: '3000' },
    chunks: { type: 'string', default: '28' },
    'throttle-seconds': { type: 'string', default: '1.5' },
    help: { type: 'boolean', short: 'h' },
  },
  strict: true,
});

if (values.help) {
  console.log(`domestique one-shot — Prepare context, fetch resources, and enrich context in one run.

Usage:
  npx tsx cli/prepare-one-shot.ts --rwgps <url-or-id> --name <ride-name> --pace <km/h> --start <iso-time>

Options:
  --rwgps, -r            RWGPS route URL or route ID (required)
  --name, -n             Ride name (required)
  --pace, -p             Target pace km/h (required)
  --start, -s            Start time ISO 8601 (required)
  --tolerance, -t        Simplify tolerance for context prep (optional)
  --buffer-m             Resource corridor distance in meters (default 3000)
  --chunks               Overpass bbox chunks (default 28)
  --throttle-seconds     Delay between Overpass calls (default 1.5)
  --help, -h             Show help

Requires RWGPS_AUTH_TOKEN in environment.`);
  process.exit(0);
}

async function main(): Promise<void> {
  if (!values.rwgps || !values.name || !values.pace || !values.start) {
    throw new TypeError('Missing required args: --rwgps, --name, --pace, --start');
  }

  const authToken = process.env['RWGPS_AUTH_TOKEN'];
  if (!authToken) {
    throw new Error('RWGPS_AUTH_TOKEN environment variable is required');
  }

  const rideName = values.name;

  const prepareArgs = [
    'tsx',
    'cli/prepare.ts',
    '--rwgps',
    values.rwgps,
    '--pace',
    values.pace,
    '--start',
    values.start,
    '--name',
    rideName,
  ];
  if (values.tolerance) {
    prepareArgs.push('--tolerance', values.tolerance);
  }

  console.log('\n[1/3] Preparing context...');
  runStep('npx', prepareArgs);

  console.log('\n[2/3] Building route resources...');
  runStep('npx', [
    'tsx',
    'cli/resources.ts',
    '--rwgps',
    values.rwgps,
    '--name',
    rideName,
    '--buffer-m',
    values['buffer-m'] ?? '3000',
    '--chunks',
    values.chunks ?? '28',
    '--throttle-seconds',
    values['throttle-seconds'] ?? '1.5',
  ]);

  console.log('\n[3/3] Enriching context with controls and services...');
  const contextPath = resolve('rides', rideName, 'context.json');
  const resourcesPath = resolve('rides', rideName, 'resources', 'data', 'route-resources.json');

  const context = JSON.parse(readFileSync(contextPath, 'utf-8')) as RideContext;
  const resourcesPayload = JSON.parse(readFileSync(resourcesPath, 'utf-8')) as ResourcesPayload;
  const routePayload = await fetchRwgpsPois(values.rwgps, authToken);

  const routePoints = context.route?.points;
  if (!routePoints || routePoints.length === 0) {
    throw new Error('Context route points missing after prepare step');
  }

  context.controls = buildControls(routePoints, routePayload);
  context.services = splitServices(resourcesPayload.resources ?? []);

  writeFileSync(contextPath, `${JSON.stringify(context, null, 2)}\n`);

  const services = context.services ?? {
    food: [],
    bike_shops: [],
    stations: [],
    water: [],
    toilets: [],
  };
  console.log(`Controls: ${context.controls.length}`);
  console.log(
    `Services: food=${services.food.length}, bike_shops=${services.bike_shops.length}, stations=${services.stations.length}, water=${services.water.length}, toilets=${services.toilets.length}`,
  );
  console.log(`Updated: ${contextPath}`);
}

try {
  await main();
} catch (err: unknown) {
  console.error('Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
}
