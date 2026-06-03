/**
 * API Gateway Lambda authorizer.
 *
 * - Telegram webhook paths: validates X-Telegram-Bot-Api-Secret-Token header
 * - Protected API paths (/ask, /rwgps/link/start): validates Bearer session token
 * - Other paths (health, about, rwgps/callback): allowed through
 */

import { verifyAppSessionToken } from '../auth/session-token.js';

export interface AuthorizerEvent {
  type?: string;
  routeArn?: string;
  routeKey?: string;
  rawPath?: string;
  headers?: Record<string, string>;
  requestContext?: {
    http?: {
      method?: string;
      path?: string;
    };
    stage?: string;
  };
}

export interface AuthorizerResult {
  isAuthorized: boolean;
  context?: Record<string, string>;
}

const TELEGRAM_WEBHOOK_PATHS = new Set([
  '/telegram/webhook',
  '/telegram/domestique/webhook',
]);

const BEARER_AUTH_PATHS = new Set([
  '/ask',
  '/rwgps/link/start',
]);

export function createLambdaAuthorizer() {
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const sessionSecret = process.env.APP_SESSION_SECRET;

  return async function lambdaAuthorizer(
    event: AuthorizerEvent,
  ): Promise<AuthorizerResult> {
    const path = extractPath(event);

    // Telegram webhook: validate secret token header
    if (isTelegramWebhookPath(path)) {
      if (!webhookSecret) {
        return { isAuthorized: false };
      }
      const provided = getHeader(event.headers, 'x-telegram-bot-api-secret-token');
      if (!provided || provided !== webhookSecret) {
        return { isAuthorized: false };
      }
      return { isAuthorized: true };
    }

    // Protected API paths: validate Bearer session token
    if (isBearerAuthPath(path)) {
      if (!sessionSecret) {
        return { isAuthorized: false };
      }
      const authHeader = getHeader(event.headers, 'authorization');
      if (!authHeader) {
        return { isAuthorized: false };
      }
      const token = extractBearerToken(authHeader);
      if (!token) {
        return { isAuthorized: false };
      }
      const claims = verifyAppSessionToken(token, sessionSecret);
      if (!claims) {
        return { isAuthorized: false };
      }
      return {
        isAuthorized: true,
        context: { userId: claims.userId },
      };
    }

    // Public paths (health, about, rwgps/callback): allow through
    return { isAuthorized: true };
  };
}

function isTelegramWebhookPath(path: string): boolean {
  return TELEGRAM_WEBHOOK_PATHS.has(path);
}

function isBearerAuthPath(path: string): boolean {
  return BEARER_AUTH_PATHS.has(path);
}

function extractBearerToken(header: string): string | undefined {
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1];
}

function extractPath(event: AuthorizerEvent): string {
  const rawPath = event.rawPath ?? event.requestContext?.http?.path ?? '/';
  const stage = event.requestContext?.stage;

  if (!stage || stage === '$default') {
    return rawPath;
  }

  const stagePrefix = `/${stage}`;
  if (rawPath.startsWith(`${stagePrefix}/`)) {
    return rawPath.slice(stagePrefix.length);
  }
  if (rawPath === stagePrefix) {
    return '/';
  }

  return rawPath;
}

function getHeader(
  headers: Record<string, string> | undefined,
  name: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }
  const lowerName = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerName) {
      return value;
    }
  }
  return undefined;
}

// Lambda entrypoint
export const handler = createLambdaAuthorizer();
