import { describe, expect, it } from 'vitest';
import type { RideContext } from '../../prep/types.js';
import { buildSystemPrompt } from '../system-prompt.js';
import { nearby } from '../tools/nearby.js';
import { paceCheck } from '../tools/pace.js';
import { upcomingControls } from '../tools/schedule.js';

const sampleContext: RideContext = {
  meta: {
    name: 'club-100k',
    target_pace_kmh: 25,
    start_time: '2026-04-19T08:00:00.000Z',
    total_distance_km: 100,
    total_elevation_m: 800,
    total_time_hours: 4,
    finish_time: '2026-04-19T12:00:00.000Z',
  },
  route: {
    points: [
      { lat: 51, lon: -2, ele: 100, km: 0 },
      { lat: 51, lon: -1, ele: 120, km: 50 },
      { lat: 51, lon: 0, ele: 110, km: 100 },
    ],
  },
  schedule: [
    { km: 0, expected_time: '2026-04-19T08:00:00.000Z', elevation_m: 100 },
    { km: 50, expected_time: '2026-04-19T10:00:00.000Z', elevation_m: 120 },
    { km: 100, expected_time: '2026-04-19T12:00:00.000Z', elevation_m: 110 },
  ],
  controls: [
    { name: 'Control A', km: 60, type: 'control', closes: '2026-04-19T11:00:00.000Z' },
    { name: 'Control B', km: 90, type: 'control', closes: '2026-04-19T12:45:00.000Z' },
  ],
  control_validations: [
    {
      control: { name: 'Control A', km: 60, type: 'control', closes: '2026-04-19T11:00:00.000Z' },
      expected_arrival: '2026-04-19T10:24:00.000Z',
      passes: true,
      margin_minutes: 36,
    },
    {
      control: { name: 'Control B', km: 90, type: 'control', closes: '2026-04-19T12:45:00.000Z' },
      expected_arrival: '2026-04-19T11:36:00.000Z',
      passes: true,
      margin_minutes: 69,
    },
  ],
  services: {
    food: [
      {
        name: 'Cafe Ahead',
        type: 'food',
        lat: 51,
        lon: -0.9,
        km: 55,
        distance_from_route_m: 200,
        opening_hours: '08:00-16:00',
      },
      {
        name: 'Cafe Behind',
        type: 'food',
        lat: 51,
        lon: -1.1,
        km: 45,
        distance_from_route_m: 150,
      },
    ],
    bike_shops: [],
    stations: [],
    water: [],
    toilets: [],
  },
};

describe('agent tools', () => {
  it('builds a concise system prompt from ride metadata', () => {
    const prompt = buildSystemPrompt(sampleContext);

    expect(prompt).toContain('Ride name: club-100k');
    expect(prompt).toContain('Target pace: 25.0 km/h');
  });

  it('reports time in hand for snapped rider position', () => {
    const result = paceCheck(
      sampleContext,
      { lat: 51, lon: -1 },
      '2026-04-19T09:50:00.000Z',
    );

    expect(result.snappedKm).toBeCloseTo(50, 2);
    expect(result.timeInHandMinutes).toBe(10);
    expect(result.isOffRoute).toBe(false);
  });

  it('flags pace estimates when the rider is materially off route', () => {
    const result = paceCheck(
      sampleContext,
      { lat: 52, lon: -1 },
      '2026-04-19T09:50:00.000Z',
    );

    expect(result.isOffRoute).toBe(true);
    expect(result.guardrailReason).toContain('pace estimate may be unreliable');
    expect(result.distanceFromRouteKm).toBeGreaterThan(2);
  });

  it('returns nearby services ahead of rider by default', () => {
    const result = nearby(sampleContext, {
      position: { lat: 51, lon: -1 },
      categories: ['food'],
      limit: 5,
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe('Cafe Ahead');
    expect(result[0]?.kmAhead).toBeCloseTo(5, 1);
  });

  it('returns upcoming controls with validation margins', () => {
    const result = upcomingControls(sampleContext, { lat: 51, lon: -1 });

    expect(result).toHaveLength(2);
    expect(result[0]?.name).toBe('Control A');
    expect(result[0]?.marginMinutes).toBe(36);
  });
});
