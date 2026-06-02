import { createHmac, randomBytes } from 'node:crypto';

export interface AppSessionClaims {
  userId: string;
  issuedAtIso: string;
  expiresAtIso: string;
  scope?: string[];
}

export interface AppSessionToken {
  token: string;
  claims: AppSessionClaims;
}

export interface SessionTokenOptions {
  secret: string;
  userId: string;
  scope?: string[];
  ttlSeconds?: number;
  now?: Date;
}

export function mintAppSessionToken(options: SessionTokenOptions): AppSessionToken {
  const now = options.now ?? new Date();
  const issuedAtIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + (options.ttlSeconds ?? 60 * 60 * 24 * 30) * 1000).toISOString();
  const payload = {
    userId: options.userId,
    issuedAtIso,
    expiresAtIso,
    scope: options.scope ?? [],
    nonce: randomBytes(16).toString('base64url'),
  };
  const encodedPayload = encodeJson(payload);
  const signature = signPayload(options.secret, encodedPayload);

  return {
    token: `dst.${encodedPayload}.${signature}`,
    claims: {
      userId: payload.userId,
      issuedAtIso,
      expiresAtIso,
      scope: payload.scope,
    },
  };
}

export function verifyAppSessionToken(token: string, secret: string, now = new Date()): AppSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'dst') {
    return null;
  }

  const payload = parts[1];
  const signature = parts[2];
  if (signPayload(secret, payload) !== signature) {
    return null;
  }

  const decoded = decodeJson<Record<string, unknown>>(payload);
  if (!decoded) {
    return null;
  }

  const userId = typeof decoded.userId === 'string' ? decoded.userId : undefined;
  const issuedAtIso = typeof decoded.issuedAtIso === 'string' ? decoded.issuedAtIso : undefined;
  const expiresAtIso = typeof decoded.expiresAtIso === 'string' ? decoded.expiresAtIso : undefined;
  const scope = Array.isArray(decoded.scope) ? decoded.scope.filter((value): value is string => typeof value === 'string') : [];

  if (!userId || !issuedAtIso || !expiresAtIso) {
    return null;
  }

  const expiresAt = new Date(expiresAtIso);
  if (Number.isNaN(expiresAt.getTime()) || now.getTime() > expiresAt.getTime()) {
    return null;
  }

  return {
    userId,
    issuedAtIso,
    expiresAtIso,
    scope,
  };
}

function signPayload(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function encodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeJson<T>(value: string): T | null {
  try {
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}