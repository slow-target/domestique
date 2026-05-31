import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { answerRideQuestionForRideWithClient } from '../ride-agent.js';
import type { LlmClient } from '../types.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

class FakeClient implements LlmClient {
  public readonly provider = 'openai' as const;
  public readonly model = 'fake';
  public lastRequest: { userText: string; systemPrompt?: string } | null = null;

  public async chat(request: { userText: string; systemPrompt?: string }) {
    this.lastRequest = request;
    return {
      provider: this.provider,
      model: this.model,
      text: 'ok',
    };
  }
}

describe('answerRideQuestionForRideWithClient', () => {
  it('loads context by ride name and answers via client', async () => {
    const base = await mkdtemp(join(tmpdir(), 'domestique-lookup-'));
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
          points: [
            { lat: 51, lon: -2, ele: 100, km: 0 },
            { lat: 51, lon: -1, ele: 120, km: 50 },
          ],
        },
        schedule: [
          { km: 0, expected_time: '2026-04-19T08:00:00.000Z', elevation_m: 100 },
          { km: 50, expected_time: '2026-04-19T10:00:00.000Z', elevation_m: 120 },
        ],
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

    const client = new FakeClient();

    const response = await answerRideQuestionForRideWithClient(client, {
      text: 'how am i doing?',
      rideName: 'club-100k',
      ridesDir: base,
      position: { lat: 51, lon: -1 },
      nowIso: '2026-04-19T09:50:00.000Z',
    });

    expect(response.text).toBe('ok');
    expect(client.lastRequest?.systemPrompt).toContain('Ride name: club-100k');
  });
});
