import type { RoutePoint } from '../spatial/types.js';
import { haversine } from '../spatial/haversine.js';

interface Trackpoint {
  lat: number;
  lon: number;
  ele: number;
}

/**
 * Simplify a trackpoint array using the Ramer-Douglas-Peucker algorithm,
 * then compute cumulative km for each retained point.
 *
 * @param points    - Raw trackpoints from GPX or RWGPS.
 * @param tolerance - Maximum perpendicular distance in km to discard a point (default 0.02 = 20m).
 * @returns Simplified route with cumulative km and elevation.
 */
export function simplifyRoute(
  points: Trackpoint[],
  tolerance: number = 0.02,
): RoutePoint[] {
  if (points.length <= 2) {
    return addCumulativeKm(points);
  }

  const kept = rdpIndices(points, 0, points.length - 1, tolerance);
  kept.sort((a, b) => a - b);

  const simplified = kept.map((i) => points[i] as Trackpoint);
  return addCumulativeKm(simplified);
}

/**
 * Ramer-Douglas-Peucker: returns indices of points to keep.
 */
function rdpIndices(
  points: Trackpoint[],
  start: number,
  end: number,
  tolerance: number,
): number[] {
  if (end <= start + 1) {
    return [start, end];
  }

  let maxDist = 0;
  let maxIndex = start;

  const a = points[start] as Trackpoint;
  const b = points[end] as Trackpoint;

  for (let i = start + 1; i < end; i++) {
    const d = perpendicularDistance(points[i] as Trackpoint, a, b);
    if (d > maxDist) {
      maxDist = d;
      maxIndex = i;
    }
  }

  if (maxDist <= tolerance) {
    return [start, end];
  }

  const left = rdpIndices(points, start, maxIndex, tolerance);
  const right = rdpIndices(points, maxIndex, end, tolerance);

  // Remove duplicate of maxIndex
  return [...left, ...right.slice(1)];
}

/**
 * Approximate perpendicular distance from point P to line AB, in km.
 * Uses cross-product on a flat-earth projection.
 */
function perpendicularDistance(
  p: Trackpoint,
  a: Trackpoint,
  b: Trackpoint,
): number {
  const cosLat = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * cosLat;

  const ax = a.lon * kmPerDegLon;
  const ay = a.lat * kmPerDegLat;
  const bx = b.lon * kmPerDegLon;
  const by = b.lat * kmPerDegLat;
  const px = p.lon * kmPerDegLon;
  const py = p.lat * kmPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.sqrt((px - ax) ** 2 + (py - ay) ** 2);
  }

  const cross = Math.abs((px - ax) * dy - (py - ay) * dx);
  return cross / Math.sqrt(lenSq);
}

/**
 * Add cumulative km to a list of trackpoints using haversine distances.
 */
function addCumulativeKm(points: Trackpoint[]): RoutePoint[] {
  let cumKm = 0;
  const result: RoutePoint[] = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i] as Trackpoint;
    if (i > 0) {
      cumKm += haversine(points[i - 1] as Trackpoint, pt);
    }
    result.push({
      lat: pt.lat,
      lon: pt.lon,
      ele: pt.ele,
      km: cumKm,
    });
  }

  return result;
}
