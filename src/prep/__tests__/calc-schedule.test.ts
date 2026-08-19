import { describe, it, expect } from 'vitest';
import { calcSchedule } from '../calc-schedule.js';
import type { RoutePoint } from '../../spatial/types.js';
import type { Control } from '../calc-schedule.js';

/* eslint-disable @typescript-eslint/no-non-null-assertion */

/** Build a simple route with evenly spaced km values. */
function makeRoute(totalKm: number, steps: number): RoutePoint[] {
  const points: RoutePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    points.push({
      lat: 51.0,
      lon: -1.0 + (i / steps) * 2,
      ele: 0,
      km: (i / steps) * totalKm,
    });
  }
  return points;
}

describe('calcSchedule', () => {
  const route100 = makeRoute(100, 100);
  const startTime = '2026-04-19T08:00:00Z';

  it('100 km at 25 km/h: km 50 at 10:00, km 100 at 12:00', () => {
    const result = calcSchedule(route100, 25, startTime);

    // km 50 → 2h from start → 10:00
    const at50 = result.entries.find((e) => e.km === 50);
    expect(at50?.expected_time).toBe('2026-04-19T10:00:00.000Z');

    // km 100 → 4h from start → 12:00
    const at100 = result.entries.find((e) => e.km === 100);
    expect(at100?.expected_time).toBe('2026-04-19T12:00:00.000Z');
  });

  it('every entry has km, expected_time (ISO 8601), elevation', () => {
    const result = calcSchedule(route100, 25, startTime);
    for (const entry of result.entries) {
      expect(typeof entry.km).toBe('number');
      expect(entry.expected_time).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/,
      );
      expect(typeof entry.elevation_m).toBe('number');
    }
  });

  it('timestamps are monotonically increasing', () => {
    const result = calcSchedule(route100, 25, startTime);
    for (let i = 1; i < result.entries.length; i++) {
      const prev = new Date(result.entries[i - 1]!.expected_time).getTime();
      const curr = new Date(result.entries[i]!.expected_time).getTime();
      expect(curr).toBeGreaterThanOrEqual(prev);
    }
  });

  it('first entry is km=0 at start time, last is total distance', () => {
    const result = calcSchedule(route100, 25, startTime);
    expect(result.entries[0]?.km).toBe(0);
    expect(result.entries[0]?.expected_time).toBe('2026-04-19T08:00:00.000Z');
    expect(result.total_distance_km).toBe(100);
    expect(result.finish_time).toBe('2026-04-19T12:00:00.000Z');
  });

  it('accepts shorthand UTC offset +0 in start time', () => {
    const result = calcSchedule(route100, 25, '2026-04-19T08:00:00+0');
    expect(result.entries[0]?.expected_time).toBe('2026-04-19T08:00:00.000Z');
  });

  it('control passes when pace meets cutoff', () => {
    const controls: Control[] = [
      {
        name: 'Checkpoint A',
        km: 50,
        closes: '2026-04-19T11:00:00Z', // closes at 11:00, we arrive at 10:00
        type: 'control',
      },
    ];
    const result = calcSchedule(route100, 25, startTime, controls);
    expect(result.control_validations).toHaveLength(1);
    expect(result.control_validations[0]?.passes).toBe(true);
    expect(result.control_validations[0]?.margin_minutes).toBe(60);
  });

  it('control fails when pace misses cutoff', () => {
    const controls: Control[] = [
      {
        name: 'Checkpoint B',
        km: 50,
        closes: '2026-04-19T09:30:00Z', // closes at 09:30, we arrive at 10:00
        type: 'control',
      },
    ];
    const result = calcSchedule(route100, 25, startTime, controls);
    expect(result.control_validations[0]?.passes).toBe(false);
    expect(result.control_validations[0]?.margin_minutes).toBe(-30);
  });

  it('throws on empty route', () => {
    expect(() => calcSchedule([], 25, startTime)).toThrow('empty route');
  });

  it('throws on invalid pace', () => {
    expect(() => calcSchedule(route100, 0, startTime)).toThrow('positive');
  });
});
