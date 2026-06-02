import { describe, expect, it } from 'vitest';
import { handleRwgpsCallbackApi, handleRwgpsLinkStartApi } from '../rwgps-api.js';

describe('rwgps-api handlers', () => {
  it('starts link flow and returns authorize url', async () => {
    const result = await handleRwgpsLinkStartApi(
      { userId: 'user-1' },
      {
        startLink: async () => ({
          authorizeUrl: 'https://ridewithgps.com/oauth/authorize?state=abc',
          stateToken: 'abc',
        }),
      },
    );

    expect(result.authorizeUrl).toContain('ridewithgps.com/oauth/authorize');
  });

  it('completes callback and returns app session token', async () => {
    const result = await handleRwgpsCallbackApi(
      { code: 'code-1', state: 'state-1' },
      {
        completeLink: async () => ({
          userId: 'user-1',
          appSessionToken: 'dst.token.sig',
          rwgpsAccountId: '42',
        }),
      },
    );

    expect(result.userId).toBe('user-1');
    expect(result.appSessionToken).toBe('dst.token.sig');
    expect(result.rwgpsAccountId).toBe('42');
  });

  it('validates required parameters', async () => {
    await expect(handleRwgpsLinkStartApi({ userId: '' })).rejects.toThrow('userId is required');
    await expect(handleRwgpsCallbackApi({ code: '', state: '' })).rejects.toThrow('code and state are required');
  });
});