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
      sourceIp?: string;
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
  const webhookCidrs = parseCidrs(process.env.TELEGRAM_WEBHOOK_CIDRS);

  return async function lambdaAuthorizer(
    event: AuthorizerEvent,
  ): Promise<AuthorizerResult> {
    const path = extractPath(event);

    if (isTelegramWebhookPath(path)) {
      return authorizeWebhook(event, webhookSecret, webhookCidrs);
    }
    if (isBearerAuthPath(path)) {
      return authorizeBearer(event, sessionSecret);
    }
    return { isAuthorized: true };
  };
}

function authorizeWebhook(
  event: AuthorizerEvent,
  webhookSecret: string | undefined,
  cidrs: ParsedCidr[],
): AuthorizerResult {
  if (!webhookSecret) {
    return { isAuthorized: false };
  }
  if (cidrs.length > 0) {
    const sourceIp = event.requestContext?.http?.sourceIp;
    if (!sourceIp || !isIpInCidrs(sourceIp, cidrs)) {
      return { isAuthorized: false };
    }
  }
  const provided = getHeader(event.headers, 'x-telegram-bot-api-secret-token');
  if (!provided || provided !== webhookSecret) {
    return { isAuthorized: false };
  }
  return { isAuthorized: true };
}

function authorizeBearer(
  event: AuthorizerEvent,
  sessionSecret: string | undefined,
): AuthorizerResult {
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

// --- CIDR / IP validation ---

interface ParsedCidr {
  networkInt: number;
  maskInt: number;
}

/**
 * Parse a comma-separated list of CIDRs (e.g. "149.154.160.0/20,91.108.4.0/22")
 * into numeric representations for fast matching.
 */
export function parseCidrs(raw: string | undefined): ParsedCidr[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((cidr) => {
      const [ip, prefixStr] = cidr.split('/');
      const prefix = Number.parseInt(prefixStr, 10);
      const maskInt = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
      const networkInt = ipToInt(ip) & maskInt;
      return { networkInt, maskInt };
    });
}

export function isIpInCidrs(ip: string, cidrs: ParsedCidr[]): boolean {
  const ipInt = ipToInt(ip);
  return cidrs.some((cidr) => (ipInt & cidr.maskInt) === cidr.networkInt);
}

function ipToInt(ip: string): number {
  const parts = ip.split('.');
  return (
    ((Number.parseInt(parts[0], 10) << 24) |
      (Number.parseInt(parts[1], 10) << 16) |
      (Number.parseInt(parts[2], 10) << 8) |
      Number.parseInt(parts[3], 10)) >>>
    0
  );
}

// Lambda entrypoint
export const handler = createLambdaAuthorizer();
