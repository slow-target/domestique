import { describe, expect, it } from 'vitest';
import {
  completeRwgpsLink,
  loadRwgpsBrokerConfigFromEnv,
  startRwgpsLink,
} from '../rwgps-auth.js';

describe('rwgps-auth channel flow', () => {
  it('builds an authorize URL for the current user', async () => {
    const result = await startRwgpsLink({
      userId: 'user-1',
      now: new Date('2026-07-01T08:00:00Z'),
      env: {
        RWGPS_CLIENT_ID: 'client-1',
        RWGPS_CLIENT_SECRET: 'secret-1',
        RWGPS_REDIRECT_URI: 'https://example.com/callback',
        RWGPS_AUTHORIZE_URL: 'https://ridewithgps.com/oauth/authorize',
        RWGPS_TOKEN_URL: 'https://ridewithgps.com/oauth/token',
        APP_SESSION_SECRET: 'app-secret',
      },
    });

    const url = new URL(result.authorizeUrl);
    expect(url.searchParams.get('client_id')).toBe('client-1');
    expect(url.searchParams.get('redirect_uri')).toBe('https://example.com/callback');
    expect(url.searchParams.get('state')).toBe(result.stateToken);
  });

  it('completes callback and returns an app session token', async () => {
    const env = {
      RWGPS_CLIENT_ID: 'client-1',
      RWGPS_CLIENT_SECRET: 'secret-1',
      RWGPS_REDIRECT_URI: 'https://example.com/callback',
      RWGPS_AUTHORIZE_URL: 'https://ridewithgps.com/oauth/authorize',
      RWGPS_TOKEN_URL: 'https://ridewithgps.com/oauth/token',
      APP_SESSION_SECRET: 'app-secret',
      NODE_ENV: 'test',
    };

    const start = await startRwgpsLink({
      userId: 'user-1',
      now: new Date('2026-07-01T08:00:00Z'),
      env,
    });

    const linked = await completeRwgpsLink(
      {
        code: 'code-123',
        stateToken: start.stateToken,
        now: new Date('2026-07-01T08:01:00Z'),
        env,
      },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              access_token: 'access-1',
              refresh_token: 'refresh-1',
              user: { id: 42 },
            }),
            {
              status: 200,
              headers: {
                'content-type': 'application/json',
              },
            },
          ),
      },
    );

    expect(linked.userId).toBe('user-1');
    expect(linked.rwgpsAccountId).toBe('42');
    expect(linked.appSessionToken.startsWith('dst.')).toBe(true);
  });

  it('validates required broker env vars', () => {
    expect(() => loadRwgpsBrokerConfigFromEnv({})).toThrow('RWGPS broker config missing required env vars');
  });
});