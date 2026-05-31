import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRideContext } from '../context-store.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe('loadRideContext', () => {
  it('loads a valid context JSON file', async () => {
    const base = await mkdtemp(join(tmpdir(), 'domestique-ctx-'));
    tempDirs.push(base);

    const rideDir = join(base, 'club-100k');
    await mkdir(rideDir, { recursive: true });

    await writeFile(
      join(rideDir, 'context.json'),
      JSON.stringify({
        meta: {
          name: 'club-100k',
          target_pace_kmh: 25,
          start_time: '2026-04-19T08:00:00.000Z',
          total_distance_km: 100,
          total_elevation_m: 900,
          total_time_hours: 4,
          finish_time: '2026-04-19T12:00:00.000Z',
        },
        route: {
          points: [{ lat: 51, lon: -1, ele: 100, km: 0 }],
        },
        schedule: [],
        controls: [],
        control_validations: [],
        services: {
          food: [],
          bike_shops: [],
          stations: [],
          water: [],
          toilets: [],
        },
      }),
      'utf8',
    );

    const context = await loadRideContext('club-100k', { ridesDir: base });

    expect(context.meta.name).toBe('club-100k');
    expect(context.route.points).toHaveLength(1);
  });

  it('throws when context file does not exist', async () => {
    const base = await mkdtemp(join(tmpdir(), 'domestique-ctx-'));
    tempDirs.push(base);

    await expect(loadRideContext('missing-ride', { ridesDir: base })).rejects.toThrow(
      'Unable to read ride context',
    );
  });

  it('throws when required fields are missing', async () => {
    const base = await mkdtemp(join(tmpdir(), 'domestique-ctx-'));
    tempDirs.push(base);

    const rideDir = join(base, 'bad-ride');
    await mkdir(rideDir, { recursive: true });
    await writeFile(join(rideDir, 'context.json'), JSON.stringify({ meta: {} }), 'utf8');

    await expect(loadRideContext('bad-ride', { ridesDir: base })).rejects.toThrow(
      'missing required top-level fields',
    );
  });
});
