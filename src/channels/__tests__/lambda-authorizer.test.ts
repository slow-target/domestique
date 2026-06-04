import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createLambdaAuthorizer, parseCidrs, isIpInCidrs, type AuthorizerEvent } from '../lambda-authorizer.js';
import { mintAppSessionToken } from '../../auth/session-token.js';

describe('lambda-authorizer', () => {
  const originalWebhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const originalSessionSecret = process.env.APP_SESSION_SECRET;
  const originalWebhookCidrs = process.env.TELEGRAM_WEBHOOK_CIDRS;

  beforeEach(() => {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'test-secret-123';
    process.env.APP_SESSION_SECRET = 'test-session-secret-abc';
    delete process.env.TELEGRAM_WEBHOOK_CIDRS;
  });

  afterEach(() => {
    if (originalWebhookSecret === undefined) {
      delete process.env.TELEGRAM_WEBHOOK_SECRET;
    } else {
      process.env.TELEGRAM_WEBHOOK_SECRET = originalWebhookSecret;
    }
    if (originalSessionSecret === undefined) {
      delete process.env.APP_SESSION_SECRET;
    } else {
      process.env.APP_SESSION_SECRET = originalSessionSecret;
    }
    if (originalWebhookCidrs === undefined) {
      delete process.env.TELEGRAM_WEBHOOK_CIDRS;
    } else {
      process.env.TELEGRAM_WEBHOOK_CIDRS = originalWebhookCidrs;
    }
  });

  it('allows non-webhook paths unconditionally', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/health',
      headers: {},
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(true);
  });

  it('denies webhook path when header is missing', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/telegram/webhook',
      headers: {},
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(false);
  });

  it('denies webhook path when header is wrong', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/telegram/domestique/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong-value' },
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(false);
  });

  it('allows webhook path when header matches', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(true);
  });

  it('handles case-insensitive header lookup', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/telegram/domestique/webhook',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'test-secret-123' },
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(true);
  });

  it('denies when TELEGRAM_WEBHOOK_SECRET env is not set', async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'anything' },
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(false);
  });

  it('strips stage prefix from path', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/prod/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
      requestContext: { stage: 'prod' },
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(true);
  });

  describe('bearer token auth for /ask', () => {
    it('denies /ask without authorization header', async () => {
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/ask',
        headers: {},
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('denies /ask with invalid token', async () => {
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/ask',
        headers: { authorization: 'Bearer invalid-token' },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('denies /ask with expired token', async () => {
      const expired = mintAppSessionToken({
        secret: 'test-session-secret-abc',
        userId: 'user-1',
        ttlSeconds: -1,
        now: new Date('2020-01-01T00:00:00Z'),
      });
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/ask',
        headers: { authorization: `Bearer ${expired.token}` },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('denies /ask with token signed by wrong secret', async () => {
      const wrongSecret = mintAppSessionToken({
        secret: 'different-secret',
        userId: 'user-1',
      });
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/ask',
        headers: { authorization: `Bearer ${wrongSecret.token}` },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('allows /ask with valid bearer token', async () => {
      const valid = mintAppSessionToken({
        secret: 'test-session-secret-abc',
        userId: 'user-42',
      });
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/ask',
        headers: { authorization: `Bearer ${valid.token}` },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(true);
      expect(result.context?.userId).toBe('user-42');
    });

    it('denies /ask when APP_SESSION_SECRET is not set', async () => {
      delete process.env.APP_SESSION_SECRET;
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/ask',
        headers: { authorization: 'Bearer dst.something.something' },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });
  });

  describe('bearer token auth for /rwgps/link/start', () => {
    it('denies /rwgps/link/start without authorization header', async () => {
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/rwgps/link/start',
        headers: {},
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('allows /rwgps/link/start with valid bearer token', async () => {
      const valid = mintAppSessionToken({
        secret: 'test-session-secret-abc',
        userId: 'user-99',
      });
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/rwgps/link/start',
        headers: { authorization: `Bearer ${valid.token}` },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(true);
      expect(result.context?.userId).toBe('user-99');
    });
  });

  it('still allows /health and /about without auth', async () => {
    const authorizer = createLambdaAuthorizer();

    const healthResult = await authorizer({ rawPath: '/health', headers: {} });
    expect(healthResult.isAuthorized).toBe(true);

    const aboutResult = await authorizer({ rawPath: '/about', headers: {} });
    expect(aboutResult.isAuthorized).toBe(true);
  });

  it('still allows /rwgps/callback without bearer auth', async () => {
    const authorizer = createLambdaAuthorizer();
    const event: AuthorizerEvent = {
      rawPath: '/rwgps/callback',
      headers: {},
    };

    const result = await authorizer(event);
    expect(result.isAuthorized).toBe(true);
  });

  describe('webhook IP CIDR validation', () => {
    it('denies webhook from non-Telegram IP when CIDRs configured', async () => {
      process.env.TELEGRAM_WEBHOOK_CIDRS = '149.154.160.0/20,91.108.4.0/22';
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/telegram/webhook',
        headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
        requestContext: { http: { method: 'POST', sourceIp: '1.2.3.4' } },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('allows webhook from Telegram IP in 149.154.160.0/20', async () => {
      process.env.TELEGRAM_WEBHOOK_CIDRS = '149.154.160.0/20,91.108.4.0/22';
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/telegram/webhook',
        headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
        requestContext: { http: { method: 'POST', sourceIp: '149.154.167.50' } },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(true);
    });

    it('allows webhook from Telegram IP in 91.108.4.0/22', async () => {
      process.env.TELEGRAM_WEBHOOK_CIDRS = '149.154.160.0/20,91.108.4.0/22';
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/telegram/domestique/webhook',
        headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
        requestContext: { http: { method: 'POST', sourceIp: '91.108.5.100' } },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(true);
    });

    it('still validates secret even when IP is allowed', async () => {
      process.env.TELEGRAM_WEBHOOK_CIDRS = '149.154.160.0/20';
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/telegram/webhook',
        headers: { 'x-telegram-bot-api-secret-token': 'wrong-secret' },
        requestContext: { http: { method: 'POST', sourceIp: '149.154.167.50' } },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });

    it('skips IP check when no CIDRs configured', async () => {
      // TELEGRAM_WEBHOOK_CIDRS not set (cleared in beforeEach)
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/telegram/webhook',
        headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
        requestContext: { http: { method: 'POST', sourceIp: '1.2.3.4' } },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(true);
    });

    it('denies when sourceIp is missing and CIDRs configured', async () => {
      process.env.TELEGRAM_WEBHOOK_CIDRS = '149.154.160.0/20';
      const authorizer = createLambdaAuthorizer();
      const event: AuthorizerEvent = {
        rawPath: '/telegram/webhook',
        headers: { 'x-telegram-bot-api-secret-token': 'test-secret-123' },
      };

      const result = await authorizer(event);
      expect(result.isAuthorized).toBe(false);
    });
  });

  describe('parseCidrs', () => {
    it('parses comma-separated CIDRs', () => {
      const result = parseCidrs('149.154.160.0/20,91.108.4.0/22');
      expect(result).toHaveLength(2);
    });

    it('returns empty array for undefined', () => {
      expect(parseCidrs(undefined)).toEqual([]);
    });

    it('returns empty array for empty string', () => {
      expect(parseCidrs('')).toEqual([]);
    });
  });

  describe('isIpInCidrs', () => {
    const cidrs = parseCidrs('149.154.160.0/20,91.108.4.0/22');

    it('matches IP in first CIDR range', () => {
      expect(isIpInCidrs('149.154.175.255', cidrs)).toBe(true);
    });

    it('matches IP at start of range', () => {
      expect(isIpInCidrs('149.154.160.0', cidrs)).toBe(true);
    });

    it('does not match IP outside range', () => {
      expect(isIpInCidrs('149.154.176.0', cidrs)).toBe(false);
    });

    it('matches IP in second CIDR range', () => {
      expect(isIpInCidrs('91.108.5.200', cidrs)).toBe(true);
    });

    it('does not match unrelated IP', () => {
      expect(isIpInCidrs('8.8.8.8', cidrs)).toBe(false);
    });
  });
});
