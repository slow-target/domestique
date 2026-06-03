import { describe, expect, it } from 'vitest';
import { createLambdaHttpHandler, createLambdaHttpHandlerFromEnv } from '../lambda-http.js';
import { mintAppSessionToken } from '../../auth/session-token.js';

const SESSION_SECRET = 'test-session-secret';
const validToken = mintAppSessionToken({ secret: SESSION_SECRET, userId: 'user-1' }).token;
const AUTH_HEADERS = { authorization: `Bearer ${validToken}` };

describe('lambda-http', () => {
  it('routes health requests from API Gateway events', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
    });

    const response = await handler({
      rawPath: '/health',
      requestContext: {
        http: {
          method: 'GET',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('"ok":true');
  });

  it('routes HEAD health requests from API Gateway events', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
    });

    const response = await handler({
      rawPath: '/health',
      requestContext: {
        http: {
          method: 'HEAD',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('');
  });

  it('routes ask requests from API Gateway events', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      askRideQuestion: async () => 'ready',
    });

    const response = await handler({
      rawPath: '/ask',
      headers: AUTH_HEADERS,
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
      sessionSecret: SESSION_SECRET,
      startRwgpsLinkApi: async ({ userId }) => ({
        authorizeUrl: `https://example.test/auth?userId=${userId}&stage=stage-test`,
      }),
    });

    const response = await handler({
      rawPath: '/dev/rwgps/link/start',
      headers: AUTH_HEADERS,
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
    expect(response.body).toContain('user-1');
  });

  it('decodes base64 request bodies', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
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
      headers: AUTH_HEADERS,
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

  it('throws when creating from env without TELEGRAM_BOT_TOKEN', () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;

    try {
      expect(() => createLambdaHttpHandlerFromEnv()).toThrow(
        'TELEGRAM_BOT_TOKEN is required',
      );
    } finally {
      if (previous === undefined) {
        delete process.env.TELEGRAM_BOT_TOKEN;
      } else {
        process.env.TELEGRAM_BOT_TOKEN = previous;
      }
    }
  });

  it('creates from env and routes requests', async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = 'env-token';

    try {
      const handler = createLambdaHttpHandlerFromEnv({
        sessionSecret: SESSION_SECRET,
        askRideQuestion: async () => 'env-ok',
      });

      const response = await handler({
        rawPath: '/ask',
        headers: AUTH_HEADERS,
        body: JSON.stringify({
          ride: 'club-100k',
          text: 'env test',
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
      expect(response.body).toContain('env-ok');
    } finally {
      if (previous === undefined) {
        delete process.env.TELEGRAM_BOT_TOKEN;
      } else {
        process.env.TELEGRAM_BOT_TOKEN = previous;
      }
    }
  });

  it('injects userId from JWT authorizer claims for ask route', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      askRideQuestion: async ({ userId }) => `user:${userId ?? 'none'}`,
    });

    const response = await handler({
      rawPath: '/ask',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        ride: 'club-100k',
        text: 'who am i?',
        lat: 51.3,
        lon: -2.7,
      }),
      requestContext: {
        authorizer: {
          jwt: {
            claims: {
              sub: 'user-claims-1',
            },
          },
        },
        http: {
          method: 'POST',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('user:user-claims-1');
  });

  it('injects userId from authorizer claims for RWGPS link start route', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      startRwgpsLinkApi: async ({ userId }) => ({
        authorizeUrl: `https://example.test/auth?state=state-for-${userId}`,
      }),
    });

    const response = await handler({
      rawPath: '/rwgps/link/start',
      headers: AUTH_HEADERS,
      body: JSON.stringify({}),
      requestContext: {
        authorizer: {
          claims: {
            sub: 'user-claims-2',
          },
        },
        http: {
          method: 'POST',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('state-for-user-claims-2');
  });

  it('injects userId from principalId for REST API authorizers', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      startRwgpsLinkApi: async ({ userId }) => ({
        authorizeUrl: `https://example.test/auth?state=state-for-${userId}`,
      }),
    });

    const response = await handler({
      path: '/rwgps/link/start',
      httpMethod: 'POST',
      headers: AUTH_HEADERS,
      body: JSON.stringify({}),
      requestContext: {
        authorizer: {
          principalId: 'user-principal-1',
        },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('state-for-user-principal-1');
  });

  it('supports API Gateway REST API v1 path and method fields', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      askRideQuestion: async () => 'v1-ok',
    });

    const response = await handler({
      path: '/ask',
      httpMethod: 'POST',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        ride: 'club-100k',
        text: 'v1 compatibility?',
        lat: 51.3,
        lon: -2.7,
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('v1-ok');
  });

  it('falls back to requestContext.path for REST API v1 events', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      askRideQuestion: async () => 'ctx-path-ok',
    });

    const response = await handler({
      httpMethod: 'POST',
      headers: AUTH_HEADERS,
      body: JSON.stringify({
        ride: 'club-100k',
        text: 'requestContext path?',
        lat: 51.3,
        lon: -2.7,
      }),
      requestContext: {
        stage: 'dev',
        path: '/dev/ask',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('ctx-path-ok');
  });

  it('supports correlation headers from multiValueHeaders', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      sessionSecret: SESSION_SECRET,
      askRideQuestion: async () => 'mvh-ok',
    });

    const response = await handler({
      path: '/ask',
      httpMethod: 'POST',
      headers: AUTH_HEADERS,
      multiValueHeaders: {
        'x-correlation-id': ['corr-mvh-1'],
      },
      body: JSON.stringify({
        ride: 'club-100k',
        text: 'multi value headers?',
        lat: 51.3,
        lon: -2.7,
      }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers?.['x-request-id']).toBe('corr-mvh-1');
  });

  it('supports callback query params from multiValueQueryStringParameters', async () => {
    const handler = createLambdaHttpHandler({
      botToken: 'token',
      completeRwgpsCallbackApi: async ({ code, state }) => ({
        userId: `${code}:${state}`,
        rwgpsAccountId: '42',
        appSessionToken: 'dst.test.token',
      }),
    });

    const response = await handler({
      path: '/rwgps/callback',
      httpMethod: 'GET',
      multiValueQueryStringParameters: {
        code: ['code-1'],
        state: ['state-1'],
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('code-1:state-1');
  });
});