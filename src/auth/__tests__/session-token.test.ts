import { describe, expect, it } from 'vitest';
import { mintAppSessionToken, verifyAppSessionToken } from '../session-token.js';

describe('session-token', () => {
  it('mints and verifies app session tokens', () => {
    const secret = 'test-secret';
    const minted = mintAppSessionToken({
      secret,
      userId: 'user-1',
      scope: ['read:ride'],
      now: new Date('2026-07-01T08:00:00Z'),
      ttlSeconds: 600,
    });

    expect(minted.token.startsWith('dst.')).toBe(true);

    const verified = verifyAppSessionToken(minted.token, secret, new Date('2026-07-01T08:05:00Z'));
    expect(verified).toEqual({
      userId: 'user-1',
      issuedAtIso: '2026-07-01T08:00:00.000Z',
      expiresAtIso: '2026-07-01T08:10:00.000Z',
      scope: ['read:ride'],
    });
  });

  it('rejects expired or tampered tokens', () => {
    const secret = 'test-secret';
    const minted = mintAppSessionToken({
      secret,
      userId: 'user-1',
      now: new Date('2026-07-01T08:00:00Z'),
      ttlSeconds: 1,
    });

    expect(verifyAppSessionToken(minted.token, secret, new Date('2026-07-01T08:00:02Z'))).toBeNull();
    expect(verifyAppSessionToken(`${minted.token}x`, secret, new Date('2026-07-01T08:00:00Z'))).toBeNull();
  });
});