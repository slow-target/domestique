import type { RoutePoint } from '../spatial/types.js';
import type { ServicePoint } from './types.js';
import { filterWithinCorridor } from '../spatial/corridor.js';
import { snapToRoute } from '../spatial/snap-to-route.js';
import ky from 'ky';
import fs from 'fs/promises';
import path from 'path';

// Get cache directory - use RIDES_DIR from environment or default to rides/
const RIDES_DIR = process.env.RIDES_DIR || 'rides';
const CACHE_DIR = path.join(RIDES_DIR, 'overpass');
const AMENITIES_DIR = 'data/osm-amenities';

// Cache for loaded amenities (load once, reuse)
let amenitiesCache: Record<string, OsmNode[]> = {};

/**
 * Fetch services (food, water, shops, etc.) along a route from OpenStreetMap.
 *
 * ## Primary Source: Overpass API
 * Queries https://overpass-api.de/api/interpreter with exponential backoff retry (1s, 2s, 4s).
 *
 * ## Alternative OSM Data Sources
 * If Overpass API is unavailable or rate-limited:
 *
 * 1. **Nominatim (search-only)** — https://nominatim.openstreetmap.org/
 *    - Free, no auth required, generous rate limits (1 req/sec)
 *    - Limited to search, not area queries — less suitable for corridor extraction
 *
 * 2. **XAPI (Extended OSM API)** — https://overpass.osm.ch/api/ (mirror)
 *    - Alternative Overpass instance, sometimes more available
 *    - Same query syntax as primary Overpass
 *
 * 3. **Local Tile Server** — Run your own via Docker
 *    - `docker run -p 8080:80 osm-tile-server:latest`
 *    - Pre-downloaded OSM data, no network dependency
 *    - Suitable for offline/air-gapped deployments
 *
 * 4. **Geofabrik Downloads** — https://download.geofabrik.de/
 *    - Pre-processed OSM data extracts (country/region level)
 *    - Import into PostGIS or SQLite for local queries
 *    - One-time setup, then offline access
 *
 * 5. **OSM Planet File** — https://planet.osm.org/
 *    - Complete worldwide OSM data (100+ GB compressed)
 *    - Requires significant storage and local infrastructure
 *    - Best for large-scale deployments
 *
 * 6. **Google Maps / Apple Maps APIs** — Proprietary
 *    - Reliable, well-supported, but not open data
 *    - Requires API key and payment for high volume
 *
 * ## Fallback Strategy
 * In production, consider a fallback chain:
 * 1. Try Overpass with exponential backoff (current)
 * 2. Fall back to Nominatim for key nodes only
 * 3. Return empty services with warning
 * 4. Cache results in context file for offline use
 */

interface OsmNode {
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

/**
 * Cache index entry for a single tile query.
 */
interface CacheEntry {
  type: string; // food, bike_shops, stations, water, toilets
  bbox: string; // south,west,north,east
  file: string; // e.g., "restaurants_001.json"
  timestamp: string; // ISO 8601
  count: number; // number of results
}

interface CacheIndex {
  version: 1;
  entries: CacheEntry[];
}

/**
 * Load the cache index from rides/overpass/index.json.
 */
async function loadCacheIndex(): Promise<CacheIndex> {
  try {
    const indexPath = path.join(CACHE_DIR, 'index.json');
    const content = await fs.readFile(indexPath, 'utf8');
    return JSON.parse(content) as CacheIndex;
  } catch {
    // File doesn't exist or is invalid, return empty index
    return { version: 1, entries: [] };
  }
}

/**
 * Save the cache index.
 */
async function saveCacheIndex(index: CacheIndex): Promise<void> {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const indexPath = path.join(CACHE_DIR, 'index.json');
    await fs.writeFile(indexPath, JSON.stringify(index, null, 2), 'utf8');
  } catch (err) {
    console.warn(`  Failed to save cache index: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Generate cache key from tile bbox and type.
 * Format: "type_N.json" where N is auto-incremented
 */
async function getCacheFile(type: string, bbox: string): Promise<string | null> {
  const index = await loadCacheIndex();
  const existing = index.entries.find((e) => e.type === type && e.bbox === bbox);
  if (existing) {
    return existing.file;
  }
  return null;
}

/**
 * Try to load cached results for a tile/type combination.
 */
async function loadFromCache(type: string, bbox: string): Promise<OsmNode[] | null> {
  const file = await getCacheFile(type, bbox);
  if (!file) {
    return null;
  }

  try {
    const filePath = path.join(CACHE_DIR, file);
    const content = await fs.readFile(filePath, 'utf8');
    console.log(`    (cached) ${file}`);
    return JSON.parse(content) as OsmNode[];
  } catch {
    return null; // Cache file missing or invalid
  }
}

/**
 * Save query results to cache.
 */
async function saveToCache(type: string, bbox: string, results: OsmNode[]): Promise<void> {
  try {
    // Find next available filename
    const index = await loadCacheIndex();
    let fileNum = 1;
    while (index.entries.some((e) => e.type === type && e.file === `${type}_${String(fileNum).padStart(3, '0')}.json`)) {
      fileNum++;
    }

    const file = `${type}_${String(fileNum).padStart(3, '0')}.json`;
    const entry: CacheEntry = {
      type,
      bbox,
      file,
      timestamp: new Date().toISOString(),
      count: results.length,
    };

    // Write data file
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const filePath = path.join(CACHE_DIR, file);
    await fs.writeFile(filePath, JSON.stringify(results, null, 2), 'utf8');

    // Update index
    index.entries.push(entry);
    await saveCacheIndex(index);
  } catch (err) {
    console.warn(`  Failed to save cache: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Load amenities from local JSON files (data/osm-amenities/).
 * Caches in memory to avoid re-loading.
 */
async function loadAmenities(type: string): Promise<OsmNode[]> {
  if (amenitiesCache[type]) {
    return amenitiesCache[type];
  }

  try {
    const filePath = path.join(AMENITIES_DIR, `${type}.json`);
    const content = await fs.readFile(filePath, 'utf8');
    const nodes = JSON.parse(content) as OsmNode[];
    amenitiesCache[type] = nodes;
    console.log(`    Loaded ${nodes.length} ${type} from local cache`);
    return nodes;
  } catch {
    console.warn(`    Failed to load local amenities for ${type}`);
    return [];
  }
}

/**
 * Filter amenities by bounding box.
 */
function filterAmenitiesByBbox(
  amenities: OsmNode[],
  south: number,
  north: number,
  west: number,
  east: number,
): OsmNode[] {
  return amenities.filter(
    (node) => node.lat >= south && node.lat <= north && node.lon >= west && node.lon <= east,
  );
}

/**
 * Query OSM Overpass API for services along a route corridor.
 *
 * Fetches food (cafes, restaurants), bike shops, stations, water, and toilets
 * within a 5 km corridor of the route.
 *
 * @param route       - The simplified route polyline.
 * @param corridorKm  - Radius to search around route (default 5 km).
 * @returns Object with arrays of ServicePoint for each category.
 */
export async function fetchServices(
  route: RoutePoint[],
  corridorKm: number = 5,
): Promise<{
  food: ServicePoint[];
  bike_shops: ServicePoint[];
  stations: ServicePoint[];
  water: ServicePoint[];
  toilets: ServicePoint[];
}> {
  if (route.length === 0) {
    return {
      food: [],
      bike_shops: [],
      stations: [],
      water: [],
      toilets: [],
    };
  }

  // Compute bounding box with buffer
  const bbox = computeBoundingBox(route, corridorKm);
  console.log(`  OSM query bbox: ${bbox.south.toFixed(4)},${bbox.west.toFixed(4)},${bbox.north.toFixed(4)},${bbox.east.toFixed(4)}`);

  // Compute tiles once and write KML
  const tiles = tileBoundingBox(bbox);
  const usefulTiles = filterUsefulTiles(tiles, route, corridorKm);
  console.log(`  Tile filter: ${usefulTiles.length} / ${tiles.length} tiles within route corridor`);
  await writeTilesKML(usefulTiles, route);

  const [food, bikeShops, stations, water, toilets] = await Promise.all([
    queryOverpass(usefulTiles, FOOD_QUERY, 'food'),
    queryOverpass(usefulTiles, BIKE_SHOPS_QUERY, 'bike_shops'),
    queryOverpass(usefulTiles, STATIONS_QUERY, 'stations'),
    queryOverpass(usefulTiles, WATER_QUERY, 'water'),
    queryOverpass(usefulTiles, TOILETS_QUERY, 'toilets'),
  ]);

  console.log(
    `  Fetched: ${food.length} food, ${bikeShops.length} bike shops, ${stations.length} stations, ${water.length} water, ${toilets.length} toilets`,
  );

  // Filter to corridor and snap to route
  const foodInCorridor = filterWithinCorridor(food, route, corridorKm);
  const bikeShopsInCorridor = filterWithinCorridor(bikeShops, route, corridorKm);
  const stationsInCorridor = filterWithinCorridor(stations, route, corridorKm);
  const waterInCorridor = filterWithinCorridor(water, route, corridorKm);
  const toiletsInCorridor = filterWithinCorridor(toilets, route, corridorKm);

  console.log(
    `  In corridor: ${foodInCorridor.length} food, ${bikeShopsInCorridor.length} bike shops, ${stationsInCorridor.length} stations, ${waterInCorridor.length} water, ${toiletsInCorridor.length} toilets`,
  );

  return {
    food: osmNodesToServices(foodInCorridor, route, 'food'),
    bike_shops: osmNodesToServices(bikeShopsInCorridor, route, 'bike_shop'),
    stations: osmNodesToServices(stationsInCorridor, route, 'station'),
    water: osmNodesToServices(waterInCorridor, route, 'water'),
    toilets: osmNodesToServices(toiletsInCorridor, route, 'toilets'),
  };
}

/**
 * Convert OSM nodes to ServicePoints by snapping to route.
 */
function osmNodesToServices(
  nodes: OsmNode[],
  route: RoutePoint[],
  type: string,
): ServicePoint[] {
  return nodes
    .map((node) => {
      const snap = snapToRoute(node, route);
      return {
        name: node.tags?.name || `${type}@${node.lat.toFixed(4)},${node.lon.toFixed(4)}`,
        type,
        lat: node.lat,
        lon: node.lon,
        km: snap.km,
        distance_from_route_m: Math.round(snap.distance * 1000),
        opening_hours: node.tags?.opening_hours,
        phone: node.tags?.phone,
        website: node.tags?.website,
        notes: node.tags?.description,
      };
    })
    .sort((a, b) => a.km - b.km);
}

/**
 * Compute a bounding box around the route with a buffer.
 */
function computeBoundingBox(
  route: RoutePoint[],
  bufferKm: number,
): { north: number; south: number; east: number; west: number } {
  const first = route[0];
  if (!first) {
    return { north: 0, south: 0, east: 0, west: 0 };
  }

  let minLat = first.lat;
  let maxLat = first.lat;
  let minLon = first.lon;
  let maxLon = first.lon;

  for (const pt of route) {
    minLat = Math.min(minLat, pt.lat);
    maxLat = Math.max(maxLat, pt.lat);
    minLon = Math.min(minLon, pt.lon);
    maxLon = Math.max(maxLon, pt.lon);
  }

  // Buffer: approximately 1 degree ≈ 111 km at equator
  const latBuffer = (bufferKm / 111) * 1.5; // Extra margin for safety
  const lonBuffer = (bufferKm / (111 * Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180))) * 1.5;

  return {
    north: Math.min(90, maxLat + latBuffer),
    south: Math.max(-90, minLat - latBuffer),
    east: Math.min(180, maxLon + lonBuffer),
    west: Math.max(-180, minLon - lonBuffer),
  };
}

/**
 * Convert tiles to KML format for visualization in Google Earth/Maps.
 */
function tilesToKML(
  tiles: Array<{ north: number; south: number; east: number; west: number }>,
  route: RoutePoint[],
): string {
  const placemarks = tiles
    .map(
      (tile, idx) => `
    <Placemark>
      <name>Tile ${idx + 1}</name>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>
              ${tile.west},${tile.south},0
              ${tile.east},${tile.south},0
              ${tile.east},${tile.north},0
              ${tile.west},${tile.north},0
              ${tile.west},${tile.south},0
            </coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>`,
    )
    .join('\n');

  const routeCoordinates = route.map((pt) => `${pt.lon},${pt.lat},0`).join('\n              ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Overpass Tiles</name>
    <Style id="routeStyle">
      <LineStyle>
        <color>ff0000ff</color>
        <width>2</width>
      </LineStyle>
    </Style>
    <Placemark>
      <name>Route</name>
      <styleUrl>#routeStyle</styleUrl>
      <LineString>
        <coordinates>
          ${routeCoordinates}
        </coordinates>
      </LineString>
    </Placemark>${placemarks}
  </Document>
</kml>`;
}

/**
 * Filter tiles to keep only those within the route's corridor.
 * Expand each tile by the corridor size, then check if route passes through.
 */
function filterUsefulTiles(
  tiles: Array<{ north: number; south: number; east: number; west: number }>,
  route: RoutePoint[],
  corridorKm: number,
): Array<{ north: number; south: number; east: number; west: number }> {
  // Convert corridor to degrees (roughly 0.01° per km)
  const corridorDegrees = corridorKm / 111.0; // 1 degree ≈ 111 km

  const useful = [];
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];

    // Expand tile by corridor amount on all sides
    const expandedTile = {
      south: tile.south - corridorDegrees,
      north: tile.north + corridorDegrees,
      west: tile.west - corridorDegrees,
      east: tile.east + corridorDegrees,
    };

    // Check if any route point falls within the expanded tile's bounds
    const routePassesThroughTile = route.some(
      (p) =>
        p.lat >= expandedTile.south &&
        p.lat <= expandedTile.north &&
        p.lon >= expandedTile.west &&
        p.lon <= expandedTile.east,
    );

    if (routePassesThroughTile) {
      useful.push(tile);
    }
  }

  return useful;
}

/**
 * Write tiles to KML file for visualization.
 */
async function writeTilesKML(
  usefulTiles: Array<{ north: number; south: number; east: number; west: number }>,
  route: RoutePoint[],
): Promise<void> {
  if (usefulTiles.length === 0) return;

  const kml = tilesToKML(usefulTiles, route);
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const ridesDir = join(process.cwd(), 'rides', 'borders-and-flatlands');
  try {
    writeFileSync(join(ridesDir, 'tiles.kml'), kml);
    console.log(`  Wrote tiles.kml (${usefulTiles.length} tiles)`);
  } catch {
    // Silently fail if we can't write KML
  }
}

/**
 * Query the Overpass API for nodes matching a query within tiles.
 * Uses node(...) syntax which is more reliable across different Overpass instances.
 *
 * The query should use {{bbox}} placeholder which will be replaced with (south,west,north,east).
 */
async function queryOverpass(
  usefulTiles: Array<{ north: number; south: number; east: number; west: number }>,
  _query: string,
  type: string, // e.g., 'food', 'bike_shops'
): Promise<OsmNode[]> {
  const allNodes: OsmNode[] = [];
  const seenIds = new Set<number>();

  // Load amenities from local JSON once
  const allAmenities = await loadAmenities(type);

  for (let i = 0; i < usefulTiles.length; i++) {
    const tile = usefulTiles[i];
    const bboxStr = `${tile.south},${tile.west},${tile.north},${tile.east}`;

    // Try to load from cache first
    const cached = await loadFromCache(type, bboxStr);
    if (cached) {
      for (const node of cached) {
        if (!seenIds.has(node.id)) {
          seenIds.add(node.id);
          allNodes.push(node);
        }
      }
      // Show progress
      process.stdout.write(`\r    ${type}: ${i + 1}/${usefulTiles.length}`);
      continue;
    }

    // Filter amenities by tile bbox
    const tileResults = filterAmenitiesByBbox(allAmenities, tile.south, tile.north, tile.west, tile.east);

    // Save to cache if we got results
    if (tileResults.length > 0) {
      await saveToCache(type, bboxStr, tileResults);
    }

    // Deduplicate by ID and add new nodes
    for (const node of tileResults) {
      if (!seenIds.has(node.id)) {
        seenIds.add(node.id);
        allNodes.push(node);
      }
    }

    // Show progress
    process.stdout.write(`\r    ${type}: ${i + 1}/${usefulTiles.length}`);
  }

  console.log(); // Newline after progress indicator

  return allNodes;
}

/**
 * Split a large bounding box into smaller tiles (max 2° × 2°).
 * At UK latitude, 2° ≈ 220 km × 130 km which is reasonable for Overpass.
 */
function tileBoundingBox(
  bbox: { north: number; south: number; east: number; west: number },
): Array<{ north: number; south: number; east: number; west: number }> {
  const maxDegreesPerTile = 0.1; // ~10 km × 10 km at UK latitude
  const latSpan = bbox.north - bbox.south;
  const lonSpan = bbox.east - bbox.west;

  // Calculate how many tiles we need
  const tilesLat = Math.ceil(latSpan / maxDegreesPerTile);
  const tilesLon = Math.ceil(lonSpan / maxDegreesPerTile);

  if (tilesLat === 1 && tilesLon === 1) {
    // Small bbox, no need to tile
    return [bbox];
  }

  console.log(`  Tiling ${latSpan.toFixed(2)}° × ${lonSpan.toFixed(2)}° into ${tilesLat} × ${tilesLon} tiles (~10 km × 10 km each)`);

  const tiles = [];
  const latStep = latSpan / tilesLat;
  const lonStep = lonSpan / tilesLon;

  for (let lat = 0; lat < tilesLat; lat++) {
    for (let lon = 0; lon < tilesLon; lon++) {
      tiles.push({
        south: bbox.south + lat * latStep,
        north: bbox.south + (lat + 1) * latStep,
        west: bbox.west + lon * lonStep,
        east: bbox.west + (lon + 1) * lonStep,
      });
    }
  }

  return tiles;
}

/**
 * Query a single Overpass instance with exponential backoff retry via ky.
 * On timeout (408, 504), silently retries with exponential backoff.
 */
async function queryOverpassInstance(instanceUrl: string, query: string): Promise<OsmNode[]> {
  try {
    const response = await ky.post(instanceUrl, {
      body: query,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Domestique/0.5.0)',
      },
      retry: {
        limit: 3, // Retry up to 3 times (4 total attempts)
        methods: ['post'],
        statusCodes: [408, 429, 500, 502, 503, 504], // Retry on timeouts and server errors
        delay: (attemptCount) => Math.pow(2, attemptCount) * 1000, // 1s, 2s, 4s, 8s
      },
      timeout: 60000, // 60 second timeout per request
    });

    // Check if response is HTML error (not JSON)
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      // Server returned HTML error page (e.g., "too busy")
      const htmlBody = await response.text();
      if (htmlBody.includes('timeout') || htmlBody.includes('too busy') || htmlBody.includes('runtime error')) {
        // Throw an error that will trigger retry
        throw new Error(`Overpass server too busy (HTML error response)`);
      }
      // If it's HTML but not an error we recognize, log and return empty
      console.warn(`  ${instanceUrl.split('/').slice(-3).join('/')}: received HTML response (not a JSON error we expected)`);
      return [];
    }

    const data = (await response.json()) as {
      elements?: Array<{ id: number; lat?: number; lon?: number; tags?: Record<string, string> }>;
    };
    const elements = data.elements ?? [];
    return elements
      .filter((el) => el.lat !== undefined && el.lon !== undefined)
      .map((el) => ({
        id: el.id,
        lat: el.lat as number,
        lon: el.lon as number,
        tags: el.tags,
      }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);

    // Try to extract more info from the error
    let fullMsg = msg;
    if (err instanceof Error && 'response' in err) {
      const httpErr = err as Error & { response?: { status?: number; statusText?: string; body?: string } };
      if (httpErr.response?.status === 400) {
        // For 400 errors, try to get response body for debugging
        fullMsg = `HTTP 400: ${httpErr.response.statusText || 'Bad Request'}`;
      }
    }

    // Silent fail - let the caller try the next instance
    // Only log if it's not a timeout (those are expected to retry silently)
    if (!msg.includes('timeout') && !msg.includes('408') && !msg.includes('504') && !msg.includes('too busy')) {
      console.warn(`  ${instanceUrl.split('/').slice(-3).join('/')}: query failed (${fullMsg.substring(0, 80)})`);
      // Debug: log first line of query to help diagnose parse errors
      const firstLine = query.split('\n')[0];
      if (firstLine.length > 0) {
        console.warn(`    Query starts with: ${firstLine.substring(0, 100)}`);
      }
    }
    return [];
  }
}

// Overpass QL queries with {{bbox}} placeholder (south,west,north,east)
// Using node(...) syntax which works better with most Overpass instances

const FOOD_QUERY = `[out:json];
(
  nwr["amenity"="restaurant"]({{bbox}});
  nwr["amenity"="cafe"]({{bbox}});
  nwr["amenity"="fast_food"]({{bbox}});
  nwr["amenity"="bakery"]({{bbox}});
  nwr["amenity"="pub"]({{bbox}});
  nwr["amenity"="bar"]({{bbox}});
);
out body center;`;

const BIKE_SHOPS_QUERY = `[out:json];
(
  nwr["shop"="bicycle"]({{bbox}});
);
out body center;`;

const STATIONS_QUERY = `[out:json];
(
  nwr["railway"="station"]({{bbox}});
  nwr["railway"="halt"]({{bbox}});
);
out body center;`;

const WATER_QUERY = `[out:json];
(
  nwr["amenity"="drinking_water"]({{bbox}});
  nwr["man_made"="water_tap"]({{bbox}});
);
out body center;`;

const TOILETS_QUERY = `[out:json];
(
  nwr["amenity"="toilets"]({{bbox}});
);
out body center;`;
