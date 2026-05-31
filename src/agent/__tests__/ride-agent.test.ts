import { describe, expect, it } from 'vitest';
import type { RideContext } from '../../prep/types.js';
import type { LlmClient } from '../types.js';
import { answerRideQuestionWithClient } from '../ride-agent.js';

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
  ],
  control_validations: [
    {
      control: { name: 'Control A', km: 60, type: 'control', closes: '2026-04-19T11:00:00.000Z' },
      expected_arrival: '2026-04-19T10:24:00.000Z',
      passes: true,
      margin_minutes: 36,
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
      },
    ],
    bike_shops: [],
    stations: [],
    water: [],
    toilets: [],
  },
};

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

describe('answerRideQuestionWithClient', () => {
  it('injects pace and nearby tool context into system prompt', async () => {
    const client = new FakeClient();

    const response = await answerRideQuestionWithClient(client, {
      text: 'How am I doing and where is the next cafe?',
      context: sampleContext,
      position: { lat: 51, lon: -1 },
      nowIso: '2026-04-19T09:50:00.000Z',
    });

    expect(response.text).toBe('ok');
    expect(client.lastRequest?.systemPrompt).toContain('Tool context');
    expect(client.lastRequest?.systemPrompt).toContain('"pace"');
    expect(client.lastRequest?.systemPrompt).toContain('"nearby"');
  });

  it('adds upcoming control context when question asks schedule-style intent', async () => {
    const client = new FakeClient();

    await answerRideQuestionWithClient(client, {
      text: 'What are my next control timings?',
      context: sampleContext,
      position: { lat: 51, lon: -1 },
      nowIso: '2026-04-19T09:50:00.000Z',
    });

    expect(client.lastRequest?.systemPrompt).toContain('"upcoming_controls"');
  });
});
