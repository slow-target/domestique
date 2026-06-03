import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../../app/user-store.js';
import { mintAppSessionToken, verifyAppSessionToken } from '../session-token.js';
import {
  buildRwgpsAuthorizeUrl,
  handleRwgpsOauthCallback,
} from '../rwgps-broker.js';

describe('rwgps-broker', () => {
  it('builds RWGPS authorize URL with required query params', () => {
    const url = buildRwgpsAuthorizeUrl({
      clientId: 'client-1',
      redirectUri: 'https://example.com/callback',
      stateToken: 'state-token',
      authorizeUrl: 'https://ridewithgps.com/oauth/authorize',
    });

    const parsed = new URL(url);
    expect(parsed.searchParams.get('client_id')).toBe('client-1');
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://example.com/callback');
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('scope')).toBeNull();
    expect(parsed.searchParams.get('state')).toBe('state-token');
  });

  it('links RWGPS tokens and mints a fresh app session after callback', async () => {
    const secret = 'app-secret';
    const state = mintAppSessionToken({
      secret,
      userId: 'user-1',
      now: new Date('2026-07-01T08:00:00Z'),
      ttlSeconds: 900,
    });
    const store = new InMemoryAppStateStore();

    const result = await handleRwgpsOauthCallback({
      code: 'code-123',
      stateToken: state.token,
      config: {
        clientId: 'client-1',
        clientSecret: 'secret-1',
        redirectUri: 'https://example.com/callback',
          authorizeUrl: 'https://ridewithgps.com/oauth/authorize',
          tokenUrl: 'https://ridewithgps.com/oauth/token',
        appSessionSecret: secret,
      },
      appStateStore: store,
      fetchImpl: async (url: string | URL | Request) => {
        let urlStr: string;
        if (typeof url === 'string') {
          urlStr = url;
        } else if (url instanceof URL) {
          urlStr = url.toString();
        } else {
          urlStr = url.url;
        }
        if (urlStr.includes('/oauth/token')) {
          return new Response(
            JSON.stringify({
              access_token: 'access-1',
              refresh_token: 'refresh-1',
              user: { id: 42 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        // Profile fetch
        return new Response(
          JSON.stringify({
            user: { id: 42, display_name: 'Test Rider', metric_units: true, time_zone: 'Europe/London' },
            slim_favorites: [
              { associated_object_type: 'route', accociated_object_id: 1001 },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
      now: new Date('2026-07-01T08:01:00Z'),
    });

    expect(result.userId).toBe('user-1');
    expect(result.rwgpsAccountId).toBe('42');

    const user = store.getUser('user-1');
    expect(user?.rwgps.accessToken).toBe('access-1');
    expect(user?.rwgps.refreshToken).toBe('refresh-1');
    expect(user?.rwgps.accountId).toBe('42');
    expect(user?.rwgps.displayName).toBe('Test Rider');
    expect(user?.rwgps.metricUnits).toBe(true);
    expect(user?.rwgps.timeZone).toBe('Europe/London');
    expect(user?.rwgps.favouriteRouteIds).toEqual([1001]);

    const verified = verifyAppSessionToken(result.appSessionToken, secret, new Date('2026-07-01T08:05:00Z'));
    expect(verified?.userId).toBe('user-1');
  });

  it('rejects invalid oauth state tokens', async () => {
    const store = new InMemoryAppStateStore();

    await expect(
      handleRwgpsOauthCallback({
        code: 'code-123',
        stateToken: 'bad-state',
        config: {
          clientId: 'client-1',
          clientSecret: 'secret-1',
          redirectUri: 'https://example.com/callback',
          authorizeUrl: 'https://ridewithgps.com/oauth/authorize',
          tokenUrl: 'https://ridewithgps.com/oauth/token',
          appSessionSecret: 'app-secret',
        },
        appStateStore: store,
      }),
    ).rejects.toThrow('Invalid or expired OAuth state token');
  });
});