import { describe, it, expect } from 'vitest';
import { buildContext } from '../build-context.js';
import { calcSchedule } from '../calc-schedule.js';
import type { RoutePoint } from '../../spatial/types.js';

function makeRoute(totalKm: number, steps: number): RoutePoint[] {
  const points: RoutePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    points.push({
      lat: 51.0,
      lon: -1.0 + (i / steps) * 2,
      ele: i * 2, // gentle uphill
      km: (i / steps) * totalKm,
    });
  }
  return points;
}

describe('buildContext', () => {
  const route = makeRoute(100, 50);
  const schedule = calcSchedule(route, 25, '2026-04-19T08:00:00Z');

  it('produces valid RideContext shape', () => {
    const ctx = buildContext({ name: 'test-ride', route, schedule });

    expect(ctx.meta.name).toBe('test-ride');
    expect(ctx.meta.target_pace_kmh).toBe(25);
    expect(ctx.meta.total_distance_km).toBe(100);
    expect(ctx.meta.total_time_hours).toBe(4);
    expect(ctx.route.points).toHaveLength(51);
    expect(ctx.schedule).toHaveLength(51);
    expect(ctx.controls).toEqual([]);
    expect(ctx.control_validations).toEqual([]);
  });

  it('includes meta with name, pace, start_time, distances', () => {
    const ctx = buildContext({
      name: 'vor200',
      rwgpsUrl: 'https://ridewithgps.com/routes/54614936',
      route,
      schedule,
    });

    expect(ctx.meta.rwgps_url).toBe(
      'https://ridewithgps.com/routes/54614936',
    );
    expect(ctx.meta.start_time).toBe('2026-04-19T08:00:00.000Z');
    expect(ctx.meta.finish_time).toBe('2026-04-19T12:00:00.000Z');
    expect(ctx.meta.total_elevation_m).toBeGreaterThan(0);
  });

  it('services are empty when none provided', () => {
    const ctx = buildContext({ name: 'test', route, schedule });

    expect(ctx.services.food).toEqual([]);
    expect(ctx.services.bike_shops).toEqual([]);
    expect(ctx.services.stations).toEqual([]);
    expect(ctx.services.water).toEqual([]);
    expect(ctx.services.toilets).toEqual([]);
  });
});
