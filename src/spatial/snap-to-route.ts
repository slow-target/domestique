import type { Coord, RoutePoint, SnapResult } from './types.js';
import { haversine } from './haversine.js';

/**
 * Project a point onto the segment A→B and return the fractional position
 * along the segment (0 = at A, 1 = at B, clamped to [0,1]).
 *
 * Uses a flat-earth approximation which is accurate enough for nearby points.
 */
function projectOntoSegment(
  p: Coord,
  a: Coord,
  b: Coord,
): { t: number; projected: Coord } {
  const cosLat = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);

  const ax = a.lon * cosLat;
  const ay = a.lat;
  const bx = b.lon * cosLat;
  const by = b.lat;
  const px = p.lon * cosLat;
  const py = p.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  let t: number;
  if (lenSq === 0) {
    t = 0;
  } else {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }

  const projected: Coord = {
    lat: a.lat + t * (b.lat - a.lat),
    lon: a.lon + t * (b.lon - a.lon),
  };

  return { t, projected };
}

/**
 * Snap a GPS coordinate to the nearest point on a route polyline.
 *
 * The route must have pre-computed cumulative `km` values on each point.
 * Returns the snapped position, cumulative km, distance from route, and segment index.
 */
export function snapToRoute(point: Coord, route: RoutePoint[]): SnapResult {
  if (route.length === 0) {
    throw new Error('Cannot snap to an empty route');
  }

  if (route.length === 1) {
    const only = route[0] as RoutePoint;
    const dist = haversine(point, only);
    return {
      point: { lat: only.lat, lon: only.lon },
      km: only.km,
      distance: dist,
      segmentIndex: 0,
    };
  }

  let bestDist = Infinity;
  let bestResult: SnapResult | null = null;

  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i] as RoutePoint;
    const b = route[i + 1] as RoutePoint;

    const { t, projected } = projectOntoSegment(point, a, b);
    const dist = haversine(point, projected);

    if (dist < bestDist) {
      bestDist = dist;
      const segmentKm = b.km - a.km;
      bestResult = {
        point: projected,
        km: a.km + t * segmentKm,
        distance: dist,
        segmentIndex: i,
      };
    }
  }

  return bestResult as SnapResult;
}
