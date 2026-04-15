import type { Coord, RoutePoint } from './types.js';
import { haversine } from './haversine.js';

/**
 * Filter a list of points to those within a corridor of the given route.
 *
 * @param points   - Candidate points to filter.
 * @param route    - The route polyline.
 * @param radiusKm - Maximum distance from the route in km (default 5).
 * @returns Points that fall within the corridor.
 */
export function filterWithinCorridor<T extends Coord>(
  points: T[],
  route: RoutePoint[],
  radiusKm: number = 5,
): T[] {
  if (route.length === 0) return [];

  return points.filter((p) => minDistanceToRoute(p, route) <= radiusKm);
}

/**
 * Minimum distance from a point to any segment of the route.
 * Uses haversine to the nearest route vertex as a fast approximation.
 */
function minDistanceToRoute(point: Coord, route: RoutePoint[]): number {
  let min = Infinity;
  for (const rp of route) {
    const d = haversine(point, rp);
    if (d < min) min = d;
  }
  return min;
}
