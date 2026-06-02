import { describe, expect, it } from 'vitest';
import { createLambdaHttpHandler } from '../lambda-http.js';

describe('lambda-http', () => {
  it('routes ask requests from API Gateway events', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      askRideQuestion: async () => 'ready',
    });

    const response = await handler({
      rawPath: '/ask',
      body: JSON.stringify({
        ride: 'club-100k',
        text: 'how am i doing?',
        lat: 51.3,
        lon: -2.7,
      }),
      requestContext: {
        http: {
          method: 'POST',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('ready');
  });

  it('normalizes stage-prefixed paths', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      startRwgpsLinkApi: async ({ userId }) => ({
        authorizeUrl: `https://example.test/auth?userId=${userId}`,
        state: 'stage-test',
      }),
    });

    const response = await handler({
      rawPath: '/dev/rwgps/link/start',
      body: JSON.stringify({ userId: 'user-1' }),
      requestContext: {
        stage: 'dev',
        http: {
          method: 'POST',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('stage-test');
  });

  it('decodes base64 request bodies', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      askRideQuestion: async () => 'decoded',
    });

    const encodedBody = Buffer.from(
      JSON.stringify({
        ride: 'club-100k',
        text: 'status?',
        lat: 51.3,
        lon: -2.7,
      }),
      'utf8',
    ).toString('base64');

    const response = await handler({
      rawPath: '/ask',
      body: encodedBody,
      isBase64Encoded: true,
      requestContext: {
        http: {
          method: 'POST',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('decoded');
  });
});