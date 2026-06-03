import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createLambdaAuthorizer, type AuthorizerEvent } from '../lambda-authorizer.js';

describe('lambda-authorizer', () => {
  const originalEnv = process.env.TELEGRAM_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'test-secret-123';
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.TELEGRAM_WEBHOOK_SECRET;
    } else {
      process.env.TELEGRAM_WEBHOOK_SECRET = originalEnv;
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
});
