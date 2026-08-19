import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

interface RwgpsTrackPoint {
  x?: number;
  y?: number;
  e?: number;
}

interface RwgpsPoi {
  name?: string;
  lat?: number;
  lng?: number;
  poi_type_name?: string;
}

interface RwgpsRoutePayload {
  id?: number;
  name?: string;
  track_points?: RwgpsTrackPoint[];
  points_of_interest?: RwgpsPoi[];
}

interface RoutePoint {
  lat: number;
  lon: number;
  ele: number;
}

interface ResourcePoint {
  cumulative_km: number;
  distance_from_route_m: number;
  group: 'food-drink' | 'rider-services' | 'bike-supplies' | 'other';
  type: string;
  name: string;
  opening_hours: string;
  is_24h: boolean;
  lat: number;
  lon: number;
  phone: string;
  website: string;
  osm_id: string;
}

interface OverpassElement {
  id?: number;
  type?: string;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string | undefined>;
}

interface NormalizedElement {
  osmId: string;
  lat: number;
  lon: number;
  type: string;
  name: string;
  openingHours: string;
  phone: string;
  website: string;
}

interface CliOptions {
  rwgps: string;
  name: string;
  bufferM: number;
  chunks: number;
  throttleMs: number;
}

const OVERPASS_URLS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const RESOURCE_FILTERS: ReadonlyArray<readonly [string, string]> = [
  ['amenity', 'cafe'],
  ['amenity', 'fuel'],
  ['amenity', 'fast_food'],
  ['amenity', 'pub'],
  ['amenity', 'restaurant'],
  ['amenity', 'toilets'],
  ['amenity', 'drinking_water'],
  ['amenity', 'bicycle_repair_station'],
  ['amenity', 'pharmacy'],
  ['amenity', 'atm'],
  ['shop', 'convenience'],
  ['shop', 'supermarket'],
  ['shop', 'bakery'],
  ['shop', 'bicycle'],
  ['tourism', 'camp_site'],
];

const HOUR_MS = 3_600_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function parseRouteId(input: string): number {
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const match = /ridewithgps\.com\/routes\/(\d+)/.exec(trimmed);
  if (!match) {
    throw new TypeError(`Invalid RWGPS route value: ${input}`);
  }
  return Number.parseInt(match[1], 10);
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

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll("'", '&apos;')
    .replaceAll('"', '&quot;');
}

function csvEscape(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function fetchRwgpsRoute(routeId: number, authToken: string): Promise<RwgpsRoutePayload> {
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

function routePointsFromRwgps(route: RwgpsRoutePayload): RoutePoint[] {
  const points: RoutePoint[] = [];
  for (const p of route.track_points ?? []) {
    if (p.y === undefined || p.x === undefined) {
      continue;
    }
    points.push({ lat: p.y, lon: p.x, ele: p.e ?? 0 });
  }
  if (points.length < 2) {
    throw new Error('RWGPS route has too few track points');
  }
  return points;
}

function computeCumulativeM(routePoints: RoutePoint[]): number[] {
  const cumulative = [0];
  for (let i = 1; i < routePoints.length; i++) {
    const prev = routePoints[i - 1] as RoutePoint;
    const curr = routePoints[i] as RoutePoint;
    const previousDistance = cumulative[i - 1] ?? 0;
    cumulative.push(previousDistance + haversine(prev.lat, prev.lon, curr.lat, curr.lon));
  }
  return cumulative;
}

function chunkBboxes(points: RoutePoint[], chunks: number, padDeg: number): Array<[number, number, number, number]> {
  const chunkSize = Math.max(1, Math.floor(points.length / chunks));
  const bboxes: Array<[number, number, number, number]> = [];
  for (let start = 0; start < points.length; start += chunkSize) {
    const end = Math.min(points.length, start + chunkSize + 200);
    const segment = points.slice(start, end);
    const lats = segment.map((p) => p.lat);
    const lons = segment.map((p) => p.lon);
    bboxes.push([
      Math.min(...lats) - padDeg,
      Math.min(...lons) - padDeg,
      Math.max(...lats) + padDeg,
      Math.max(...lons) + padDeg,
    ]);
  }
  return bboxes;
}

function overpassQueryForBbox(south: number, west: number, north: number, east: number): string {
  const selectors = RESOURCE_FILTERS.map(([key, value]) => `  node["${key}"="${value}"];`).join('\n');
  return (
    `[out:json][timeout:90][bbox:${south},${west},${north},${east}];\n` +
    `(\n${selectors}\n);\n` +
    'out body tags;'
  );
}

async function queryOverpass(query: string): Promise<{ elements?: OverpassElement[] } | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    for (const endpoint of OVERPASS_URLS) {
      try {
        const body = new URLSearchParams({ data: query });
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'Domestique/1.0',
          },
          body,
        });
        if (!res.ok) {
          continue;
        }
        return (await res.json()) as { elements?: OverpassElement[] };
      } catch {
        // Try the next endpoint/retry.
      }
    }
    await sleep(attempt * 2000);
  }
  return null;
}

function normalizeElement(el: OverpassElement): NormalizedElement | null {
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat === undefined || lon === undefined) {
    return null;
  }
  const tags = el.tags ?? {};
  const type = tags.amenity ?? tags.shop ?? tags.tourism ?? 'unknown';
  const osmType = el.type ?? 'node';
  const osmId = `${osmType}/${String(el.id ?? 0)}`;

  return {
    osmId,
    lat,
    lon,
    type,
    name: tags.name ?? 'Unnamed',
    openingHours: tags.opening_hours ?? '',
    phone: tags.phone ?? tags['contact:phone'] ?? '',
    website: tags.website ?? tags['contact:website'] ?? '',
  };
}

function nearestRoutePoint(route: RoutePoint[], cumulativeM: number[], lat: number, lon: number): { km: number; distM: number } {
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestIndex = 0;

  for (let i = 0; i < route.length; i += 75) {
    const rp = route[i] as RoutePoint;
    const d = haversine(rp.lat, rp.lon, lat, lon);
    if (d < bestDistance) {
      bestDistance = d;
      bestIndex = i;
    }
  }

  const lower = Math.max(0, bestIndex - 180);
  const upper = Math.min(route.length, bestIndex + 180);
  for (let i = lower; i < upper; i++) {
    const rp = route[i] as RoutePoint;
    const d = haversine(rp.lat, rp.lon, lat, lon);
    if (d < bestDistance) {
      bestDistance = d;
      bestIndex = i;
    }
  }

  const cumulativeAtIndex = cumulativeM[bestIndex];
  if (cumulativeAtIndex === undefined) {
    throw new Error('Failed to compute cumulative distance for nearest route point');
  }
  return { km: cumulativeAtIndex / 1000, distM: bestDistance };
}

function is24h(hours: string): boolean {
  const lower = hours.toLowerCase();
  return lower.includes('24/7') || lower.includes('24h') || lower.includes('24 h');
}

function classifyGroup(type: string): ResourcePoint['group'] {
  if (['cafe', 'restaurant', 'fast_food', 'pub', 'bakery'].includes(type)) {
    return 'food-drink';
  }
  if (['fuel', 'pharmacy', 'atm', 'drinking_water', 'toilets', 'camp_site'].includes(type)) {
    return 'rider-services';
  }
  if (['bicycle', 'bicycle_repair_station', 'convenience', 'supermarket'].includes(type)) {
    return 'bike-supplies';
  }
  return 'other';
}

function dedupeResources(resources: ResourcePoint[]): ResourcePoint[] {
  const seen = new Set<string>();
  const result: ResourcePoint[] = [];
  for (const item of resources) {
    const key = [
      item.name.trim().toLowerCase(),
      item.type,
      item.lat.toFixed(5),
      item.lon.toFixed(5),
    ].join('|');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }
  return result;
}

function writeJson(path: string, payload: unknown): void {
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`);
}

function writeCsv(path: string, resources: ResourcePoint[]): void {
  const header = [
    'cumulative_km',
    'distance_from_route_m',
    'group',
    'type',
    'name',
    'opening_hours',
    'is_24h',
    'lat',
    'lon',
    'phone',
    'website',
    'osm_id',
  ].join(',');

  const lines = [header];
  for (const item of resources) {
    lines.push([
      item.cumulative_km.toFixed(1),
      String(item.distance_from_route_m),
      item.group,
      item.type,
      csvEscape(item.name),
      csvEscape(item.opening_hours),
      String(item.is_24h),
      item.lat.toFixed(6),
      item.lon.toFixed(6),
      csvEscape(item.phone),
      csvEscape(item.website),
      csvEscape(item.osm_id),
    ].join(','));
  }
  writeFileSync(path, `${lines.join('\n')}\n`);
}

function writeWaypointsGpx(path: string, resources: ResourcePoint[]): void {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="domestique">',
  ];
  for (const item of resources) {
    const desc = [
      `${item.type} | ${item.group}`,
      `${item.cumulative_km.toFixed(1)} km`,
      `${item.distance_from_route_m} m from route`,
      item.opening_hours ? `hours: ${item.opening_hours}` : '',
    ].filter(Boolean).join(' | ');

    lines.push(
      `  <wpt lat="${item.lat}" lon="${item.lon}">`,
      `    <name>${xmlEscape(item.name)}</name>`,
      `    <desc>${xmlEscape(desc)}</desc>`,
      '  </wpt>',
    );
  }
  lines.push('</gpx>');
  writeFileSync(path, `${lines.join('\n')}\n`);
}

function buildPlacemarkLines(item: ResourcePoint): string[] {
  const details = [
    `Type: ${item.type}`,
    `Group: ${item.group}`,
    `Route km: ${item.cumulative_km.toFixed(1)}`,
    `Distance from route: ${item.distance_from_route_m} m`,
  ];
  if (item.opening_hours) {
    details.push(`Opening hours: ${item.opening_hours}`);
  }
  if (item.is_24h) {
    details.push('Open 24h');
  }
  if (item.phone) {
    details.push(`Phone: ${item.phone}`);
  }
  if (item.website) {
    details.push(`Website: ${item.website}`);
  }

  return [
    '<Placemark>',
    `<name>${xmlEscape(item.name)}</name>`,
    `<description>${xmlEscape(details.join(' | '))}</description>`,
    `<Point><coordinates>${item.lon.toFixed(6)},${item.lat.toFixed(6)},0</coordinates></Point>`,
    '</Placemark>',
  ];
}

function writeKml(
  path: string,
  title: string,
  resources: ResourcePoint[],
  groups: ReadonlyArray<ResourcePoint['group']>,
): number {
  const filtered = resources.filter((item) => groups.includes(item.group));
  const byType = new Map<string, ResourcePoint[]>();

  for (const item of filtered) {
    const curr = byType.get(item.type) ?? [];
    curr.push(item);
    byType.set(item.type, curr);
  }

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '<Document>',
    `<name>${xmlEscape(title)}</name>`,
  ];

  for (const [type, items] of [...byType.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sortedItems = [...items].sort((a, b) => a.cumulative_km - b.cumulative_km);
    lines.push('<Folder>', `<name>${xmlEscape(type)} (${sortedItems.length})</name>`);
    for (const item of sortedItems) {
      lines.push(...buildPlacemarkLines(item));
    }
    lines.push('</Folder>');
  }

  lines.push('</Document>', '</kml>');
  writeFileSync(path, `${lines.join('\n')}\n`);
  return filtered.length;
}

function parsePositiveInt(raw: string, label: string): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new TypeError(`Invalid ${label} value`);
  }
  return parsed;
}

function parseNonNegativeMsFromSeconds(raw: string, label: string): number {
  const parsed = Number.parseFloat(raw);
  const ms = Math.round((parsed * HOUR_MS) / 3600);
  if (!Number.isFinite(ms) || ms < 0) {
    throw new TypeError(`Invalid ${label} value`);
  }
  return ms;
}

function parseCli(): CliOptions {
  const { values } = parseArgs({
    options: {
      rwgps: { type: 'string', short: 'r' },
      name: { type: 'string', short: 'n' },
      'buffer-m': { type: 'string', default: '3000' },
      chunks: { type: 'string', default: '28' },
      'throttle-seconds': { type: 'string', default: '1.5' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });

  if (values.help) {
    console.log(`domestique resources — Build OSM resource outputs for an RWGPS route.

Usage:
  npx tsx cli/resources.ts --rwgps <url-or-id> --name <ride-name>

Options:
  --rwgps, -r            RWGPS route URL or numeric route ID (required)
  --name, -n             Ride name under rides/<name>/resources (required)
  --buffer-m             Keep points within this distance from route (default 3000)
  --chunks               Number of regional Overpass bbox chunks (default 28)
  --throttle-seconds     Delay between Overpass queries (default 1.5)
  --help, -h             Show help

Requires RWGPS_AUTH_TOKEN in environment.`);
    process.exit(0);
  }

  if (!values.rwgps) {
    throw new TypeError('Missing --rwgps');
  }
  if (!values.name) {
    throw new TypeError('Missing --name');
  }

  return {
    rwgps: values.rwgps,
    name: values.name,
    bufferM: parsePositiveInt(values['buffer-m'] ?? '3000', '--buffer-m'),
    chunks: parsePositiveInt(values.chunks ?? '28', '--chunks'),
    throttleMs: parseNonNegativeMsFromSeconds(values['throttle-seconds'] ?? '1.5', '--throttle-seconds'),
  };
}

async function fetchOverpassResources(
  bboxes: Array<[number, number, number, number]>,
  throttleMs: number,
): Promise<Map<string, NormalizedElement>> {
  const byId = new Map<string, NormalizedElement>();

  for (let i = 0; i < bboxes.length; i++) {
    const [south, west, north, east] = bboxes[i] as [number, number, number, number];
    const query = overpassQueryForBbox(south, west, north, east);
    console.log(`  Query ${i + 1}/${bboxes.length}...`);
    const result = await queryOverpass(query);
    if (!result) {
      console.log('    skipped: all Overpass endpoints failed for this chunk');
      continue;
    }

    let usable = 0;
    for (const el of result.elements ?? []) {
      const normalized = normalizeElement(el);
      if (!normalized) {
        continue;
      }
      byId.set(normalized.osmId, normalized);
      usable++;
    }
    console.log(`    usable: ${usable} | unique total: ${byId.size}`);
    if (throttleMs > 0) {
      await sleep(throttleMs);
    }
  }

  return byId;
}

function filterResourcePoints(
  byId: Map<string, NormalizedElement>,
  routePoints: RoutePoint[],
  cumulativeM: number[],
  bufferM: number,
): ResourcePoint[] {
  const filtered: ResourcePoint[] = [];
  for (const item of byId.values()) {
    const nearest = nearestRoutePoint(routePoints, cumulativeM, item.lat, item.lon);
    if (nearest.distM > bufferM) {
      continue;
    }
    filtered.push({
      cumulative_km: Number(nearest.km.toFixed(1)),
      distance_from_route_m: Math.round(nearest.distM),
      group: classifyGroup(item.type),
      type: item.type,
      name: item.name,
      opening_hours: item.openingHours,
      is_24h: is24h(item.openingHours),
      lat: item.lat,
      lon: item.lon,
      phone: item.phone,
      website: item.website,
      osm_id: item.osmId,
    });
  }
  return dedupeResources(filtered).sort((a, b) => a.cumulative_km - b.cumulative_km);
}

function writeResourceOutputs(
  rideName: string,
  routeId: number,
  routeName: string,
  bufferM: number,
  byId: Map<string, NormalizedElement>,
  deduped: ResourcePoint[],
): void {
  const outRoot = resolve('rides', rideName, 'resources');
  const mapsDir = resolve(outRoot, 'maps');
  const dataDir = resolve(outRoot, 'data');
  const gpxDir = resolve(outRoot, 'gpx');
  mkdirSync(mapsDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(gpxDir, { recursive: true });

  const rawJsonPath = resolve(dataDir, 'osm-resources-raw.json');
  const resourcesJsonPath = resolve(dataDir, 'route-resources.json');
  const resourcesCsvPath = resolve(dataDir, 'route-resources.csv');
  const resourcesGpxPath = resolve(gpxDir, 'route-resources-waypoints.gpx');
  const kmlAll = resolve(mapsDir, 'resources-all.kml');
  const kmlFood = resolve(mapsDir, 'resources-food-drink.kml');
  const kmlServices = resolve(mapsDir, 'resources-rider-services.kml');
  const kmlBike = resolve(mapsDir, 'resources-bike-supplies.kml');

  writeJson(rawJsonPath, [...byId.values()]);
  writeJson(resourcesJsonPath, {
    route_id: routeId,
    route_name: routeName,
    total: deduped.length,
    buffer_m: bufferM,
    resources: deduped,
  });
  writeCsv(resourcesCsvPath, deduped);
  writeWaypointsGpx(resourcesGpxPath, deduped);

  const totalAll = writeKml(kmlAll, `${rideName} - All Resources`, deduped, [
    'food-drink',
    'rider-services',
    'bike-supplies',
    'other',
  ]);
  const totalFood = writeKml(kmlFood, `${rideName} - Food and Drink`, deduped, ['food-drink']);
  const totalServices = writeKml(kmlServices, `${rideName} - Rider Services`, deduped, ['rider-services']);
  const totalBike = writeKml(kmlBike, `${rideName} - Bike and Supplies`, deduped, ['bike-supplies']);

  console.log(`\nResources in corridor: ${deduped.length}`);
  console.log(`Wrote: ${resourcesJsonPath}`);
  console.log(`Wrote: ${resourcesCsvPath}`);
  console.log(`Wrote: ${resourcesGpxPath}`);
  console.log(`Wrote: ${kmlAll} (${totalAll} placemarks)`);
  console.log(`Wrote: ${kmlFood} (${totalFood} placemarks)`);
  console.log(`Wrote: ${kmlServices} (${totalServices} placemarks)`);
  console.log(`Wrote: ${kmlBike} (${totalBike} placemarks)`);
}

async function main(): Promise<void> {
  const options = parseCli();

  const authToken = process.env['RWGPS_AUTH_TOKEN'];
  if (!authToken) {
    throw new Error('RWGPS_AUTH_TOKEN environment variable is required');
  }

  const routeId = parseRouteId(options.rwgps);
  console.log(`Fetching RWGPS route ${routeId}...`);
  const routePayload = await fetchRwgpsRoute(routeId, authToken);
  const routePoints = routePointsFromRwgps(routePayload);
  const cumulativeM = computeCumulativeM(routePoints);
  const totalDistanceM = cumulativeM.at(-1);
  if (totalDistanceM === undefined) {
    throw new Error('Failed to compute route distance');
  }
  console.log(`  Track points: ${routePoints.length}`);
  console.log(`  Route distance: ${(totalDistanceM / 1000).toFixed(1)} km`);

  const padDeg = Math.max(0.015, options.bufferM / 120_000);
  const bboxes = chunkBboxes(routePoints, options.chunks, padDeg);
  console.log(`  Overpass chunks: ${bboxes.length}`);

  const byId = await fetchOverpassResources(bboxes, options.throttleMs);
  const deduped = filterResourcePoints(byId, routePoints, cumulativeM, options.bufferM);

  writeResourceOutputs(
    options.name,
    routeId,
    routePayload.name ?? `route-${routeId}`,
    options.bufferM,
    byId,
    deduped,
  );
}

try {
  await main();
} catch (err: unknown) {
  console.error('Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
}
