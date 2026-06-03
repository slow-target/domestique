import { describe, expect, it } from 'vitest';
import { handleHttpRouter } from '../http-router.js';
import { getAppStatus } from '../../app/app-info.js';
import { mintAppSessionToken } from '../../auth/session-token.js';

const SESSION_SECRET = 'test-session-secret';
const validToken = mintAppSessionToken({ secret: SESSION_SECRET, userId: 'user-1' }).token;
const validAuthHeader = `Bearer ${validToken}`;

function withAuth(headers?: Record<string, string | undefined>): Record<string, string | undefined> {
  return { authorization: validAuthHeader, ...headers };
}

describe('http-router', () => {
  describe('telegram webhook secret verification', () => {
    it('rejects webhook request when secret is configured but header is missing', async () => {
      const response = await handleHttpRouter(
        {
          method: 'POST',
          path: '/telegram/webhook',
          body: { update_id: 1, message: { date: 1, chat: { id: 1 }, text: 'hi' } },
        },
        {
          botToken: 'token',
          webhookSecret: 'correct-secret',
        },
      );

      expect(response.statusCode).toBe(401);
      expect(response.body).toContain('unauthorized');
    });

    it('rejects webhook request when secret header does not match', async () => {
      const response = await handleHttpRouter(
        {
          method: 'POST',
          path: '/telegram/domestique/webhook',
          headers: { 'x-telegram-bot-api-secret-token': 'wrong-secret' },
          body: { update_id: 1, message: { date: 1, chat: { id: 1 }, text: 'hi' } },
        },
        {
          botToken: 'token',
          webhookSecret: 'correct-secret',
        },
      );

      expect(response.statusCode).toBe(401);
      expect(response.body).toContain('unauthorized');
    });

    it('allows webhook request when secret header matches', async () => {
      const sent: Array<{ chatId: string; text: string }> = [];

      const response = await handleHttpRouter(
        {
          method: 'POST',
          path: '/telegram/webhook',
          headers: { 'x-telegram-bot-api-secret-token': 'correct-secret' },
          body: {
            update_id: 1,
            message: { date: 1_717_000_000, chat: { id: 123 }, text: '/ride clear' },
          },
        },
        {
          botToken: 'token',
          webhookSecret: 'correct-secret',
          sendMessage: async (_token, request) => {
            sent.push(request);
          },
        },
      );

      expect(response.statusCode).toBe(200);
    });

    it('allows webhook request when no secret is configured (backwards compatible)', async () => {
      const sent: Array<{ chatId: string; text: string }> = [];

      const response = await handleHttpRouter(
        {
          method: 'POST',
          path: '/telegram/webhook',
          body: {
            update_id: 1,
            message: { date: 1_717_000_000, chat: { id: 123 }, text: '/ride clear' },
          },
        },
        {
          botToken: 'token',
          sendMessage: async (_token, request) => {
            sent.push(request);
          },
        },
      );

      expect(response.statusCode).toBe(200);
    });
  });

  it('returns health payload', async () => {
    process.env.DOMESTIQUE_ENV = 'test';

    const response = await handleHttpRouter(
      {
        method: 'GET',
        path: '/health',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('"ok":true');
    expect(response.body).toContain('domestique');
    const appStatus = getAppStatus();
    expect(response.body).toContain(`"version":"${appStatus.version}"`);
    expect(response.body).toContain('"environment":"test"');
  });

  it('supports head health checks', async () => {
    const response = await handleHttpRouter(
      {
        method: 'HEAD',
        path: '/health',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('');
  });

  it('returns about payload', async () => {
    process.env.DOMESTIQUE_ENV = 'test';

    const response = await handleHttpRouter(
      {
        method: 'GET',
        path: '/about',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('"ok":true');
    const appStatus = getAppStatus();
    expect(response.body).toContain(`"version":"${appStatus.version}"`);
    expect(response.body).toContain('"environment":"test"');
  });

  it('routes /ask requests with valid auth', async () => {
    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/ask',
        headers: withAuth(),
        body: {
          ride: 'club-100k',
          text: 'how am i doing?',
          lat: 51.3,
          lon: -2.7,
        },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
        askRideQuestion: async () => 'ok',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('ok');
  });

  it('rejects /ask without auth header', async () => {
    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/ask',
        body: {
          ride: 'club-100k',
          text: 'how am i doing?',
          lat: 51.3,
          lon: -2.7,
        },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
      },
    );

    expect(response.statusCode).toBe(401);
    expect(response.body).toContain('missing authorization');
  });

  it('rejects /ask with invalid token', async () => {
    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/ask',
        headers: { authorization: 'Bearer invalid-garbage' },
        body: {
          ride: 'club-100k',
          text: 'how am i doing?',
          lat: 51.3,
          lon: -2.7,
        },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
      },
    );

    expect(response.statusCode).toBe(401);
    expect(response.body).toContain('invalid or expired token');
  });

  it('returns clear 400 for invalid json body', async () => {
    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/ask',
        headers: withAuth(),
        body: '{not-json',
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
      },
    );

    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('invalid json body');
  });

  it('routes telegram webhook requests', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];

    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/telegram/webhook',
        body: {
          update_id: 1,
          message: {
            date: 1_717_000_000,
            chat: { id: 123 },
            text: '/about',
          },
        },
      },
      {
        botToken: 'token',
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(response.statusCode).toBe(200);
    expect(sent[0]?.text).toContain('domestique');
  });

  it('routes namespaced telegram webhook requests', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];

    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/telegram/domestique/webhook',
        body: {
          update_id: 2,
          message: {
            date: 1_717_000_001,
            chat: { id: 456 },
            text: '/about',
          },
        },
      },
      {
        botToken: 'token',
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(response.statusCode).toBe(200);
    expect(sent[0]?.text).toContain('domestique');
  });

  it('routes RWGPS start and callback endpoints', async () => {
    const start = await handleHttpRouter(
      {
        method: 'POST',
        path: '/rwgps/link/start',
        headers: withAuth(),
        body: { userId: 'user-1' },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
        startRwgpsLinkApi: async ({ userId }) => ({
          authorizeUrl: `https://example.test/auth?userId=${userId}`,
          state: 'state-1',
        }),
      },
    );

    expect(start.statusCode).toBe(200);
    expect(start.body).toContain('authorizeUrl');

    const callback = await handleHttpRouter(
      {
        method: 'GET',
        path: '/rwgps/callback',
        query: {
          code: '',
          state: '',
        },
      },
      {
        botToken: 'token',
        completeRwgpsCallbackApi: async () => ({
          userId: 'user-1',
          rwgpsAccountId: '42',
          appSessionToken: 'dst.test.token',
        }),
      },
    );

    expect(callback.statusCode).toBe(200);
    expect(callback.body).toContain('dst.test.token');
  });

  it('returns not found for unknown paths', async () => {
    const response = await handleHttpRouter(
      {
        method: 'GET',
        path: '/unknown',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(404);
    expect(response.headers?.['access-control-allow-origin']).toBe('*');
  });

  it('handles options preflight requests', async () => {
    const response = await handleHttpRouter(
      {
        method: 'OPTIONS',
        path: '/ask',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(response.headers?.['access-control-allow-methods']).toContain('OPTIONS');
    expect(response.headers?.['access-control-allow-headers']).toContain('x-request-id');
  });

  it('echoes x-correlation-id as x-request-id response header', async () => {
    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/ask',
        headers: withAuth({ 'x-correlation-id': 'corr-123' }),
        body: {
          ride: 'club-100k',
          text: 'how am i doing?',
          lat: 51.3,
          lon: -2.7,
        },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
        askRideQuestion: async () => 'ok',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['x-request-id']).toBe('corr-123');
  });

  it('forwards mixed-case request-id headers to downstream handlers', async () => {
    let observedRequestId: string | undefined;

    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/rwgps/link/start',
        headers: withAuth({ 'X-Request-Id': 'req-456' }),
        body: {
          userId: 'user-1',
        },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
        startRwgpsLinkApi: async (_body, options) => {
          observedRequestId = options?.requestId;
          return {
            authorizeUrl: 'https://example.test/auth',
            state: 'state-1',
          };
        },
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['x-request-id']).toBe('req-456');
    expect(observedRequestId).toBe('req-456');
  });

  it('returns 405 with allow header for known route with wrong method', async () => {
    const response = await handleHttpRouter(
      {
        method: 'GET',
        path: '/ask',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(405);
    expect(response.headers?.allow).toBe('POST,OPTIONS');
    expect(response.body).toContain('method not allowed');
  });

  it('returns 405 for namespaced telegram webhook with wrong method', async () => {
    const response = await handleHttpRouter(
      {
        method: 'GET',
        path: '/telegram/domestique/webhook',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(405);
    expect(response.headers?.allow).toBe('POST,OPTIONS');
  });

  it('returns 405 with health allow header when method is invalid', async () => {
    const response = await handleHttpRouter(
      {
        method: 'POST',
        path: '/health',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(405);
    expect(response.headers?.allow).toBe('GET,HEAD,OPTIONS');
  });

  it('returns 405 with about allow header when method is invalid', async () => {
    const response = await handleHttpRouter(
      {
        method: 'HEAD',
        path: '/about',
      },
      {
        botToken: 'token',
      },
    );

    expect(response.statusCode).toBe(405);
    expect(response.headers?.allow).toBe('GET,OPTIONS');
  });

  it('normalizes lowercase request methods', async () => {
    const response = await handleHttpRouter(
      {
        method: 'post',
        path: '/ask',
        headers: withAuth(),
        body: {
          ride: 'club-100k',
          text: 'how am i doing?',
          lat: 51.3,
          lon: -2.7,
        },
      },
      {
        botToken: 'token',
        sessionSecret: SESSION_SECRET,
        askRideQuestion: async () => 'ok',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('ok');
  });
});