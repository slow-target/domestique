import { describe, it, expect } from 'vitest';
import { snapToRoute } from '../snap-to-route.js';
import type { RoutePoint } from '../types.js';

/* eslint-disable @typescript-eslint/no-non-null-assertion */

/** Helper to build a simple west-to-east route along a latitude line. */
function makeRoute(
  lat: number,
  lonStart: number,
  lonEnd: number,
  steps: number,
): RoutePoint[] {
  const route: RoutePoint[] = [];
  const lonStep = (lonEnd - lonStart) / steps;
  // Rough km per degree of longitude at given latitude
  const kmPerDeg = 111.32 * Math.cos((lat * Math.PI) / 180);

  for (let i = 0; i <= steps; i++) {
    const lon = lonStart + i * lonStep;
    route.push({
      lat,
      lon,
      ele: 0,
      km: i * lonStep * kmPerDeg,
    });
  }
  return route;
}

describe('snapToRoute', () => {
  const route = makeRoute(51.0, -1.0, 1.0, 100);

  it('point exactly on route snaps to correct km', () => {
    // Mid-point of the route
    const mid = route[50]!;
    const result = snapToRoute({ lat: mid.lat, lon: mid.lon }, route);
    expect(result.km).toBeCloseTo(mid.km, 1);
    expect(result.distance).toBeCloseTo(0, 5);
  });

  it('point slightly off route snaps to nearest segment', () => {
    // 50m north of the route midpoint
    const mid = route[50]!;
    const offsetLat = mid.lat + 0.00045; // ~50m
    const result = snapToRoute({ lat: offsetLat, lon: mid.lon }, route);
    expect(result.km).toBeCloseTo(mid.km, 0);
    expect(result.distance).toBeCloseTo(0.05, 1); // ~50m = 0.05 km
  });

  it('point beyond route end snaps to last segment', () => {
    const last = route[route.length - 1]!;
    const result = snapToRoute({ lat: last.lat, lon: last.lon + 0.1 }, route);
    expect(result.segmentIndex).toBe(route.length - 2);
    expect(result.km).toBeCloseTo(last.km, 0);
  });

  it('point before route start snaps to first segment', () => {
    const first = route[0]!;
    const result = snapToRoute({ lat: first.lat, lon: first.lon - 0.1 }, route);
    expect(result.segmentIndex).toBe(0);
    expect(result.km).toBeCloseTo(0, 0);
  });

  it('single-point route', () => {
    const single: RoutePoint[] = [{ lat: 51.0, lon: 0.0, ele: 0, km: 0 }];
    const result = snapToRoute({ lat: 51.001, lon: 0.0 }, single);
    expect(result.km).toBe(0);
    expect(result.distance).toBeGreaterThan(0);
  });

  it('throws on empty route', () => {
    expect(() => snapToRoute({ lat: 51, lon: 0 }, [])).toThrow(
      'Cannot snap to an empty route',
    );
  });
});
