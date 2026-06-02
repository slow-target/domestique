import { describe, expect, it } from 'vitest';
import { handleAskApi } from '../api.js';

describe('handleAskApi', () => {
  it('validates and forwards ask requests', async () => {
    const response = await handleAskApi(
      {
        ride: 'club-100k',
        text: 'how am i doing?',
        lat: 51.3,
        lon: -2.7,
      },
      async (input) => `ok:${input.rideName}`,
    );

    expect(response.answer).toBe('ok:club-100k');
  });

  it('throws for invalid location payload', async () => {
    await expect(
      handleAskApi(
        {
          ride: 'club-100k',
          text: 'test',
          lat: Number.NaN,
          lon: -2.7,
        },
        async () => 'x',
      ),
    ).rejects.toThrow('lat and lon must be finite numbers');
  });

  it('includes requestId in log context when provided', async () => {
    let receivedRequestId: string | undefined;

    await handleAskApi(
      {
        ride: 'club-100k',
        text: 'trace me',
        lat: 51.3,
        lon: -2.7,
      },
      async () => 'ok',
      {
        requestId: 'req-123',
        logger: {
          info: (_event, fields) => {
            receivedRequestId = fields?.requestId as string | undefined;
          },
          error: () => {
            // no-op for test logger
          },
        },
      },
    );

    expect(receivedRequestId).toBe('req-123');
  });
});
