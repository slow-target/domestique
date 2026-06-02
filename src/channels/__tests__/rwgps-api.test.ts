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

  it('includes requestId in start success log context', async () => {
    let receivedRequestId: string | undefined;

    await handleRwgpsLinkStartApi(
      { userId: 'user-1' },
      {
        requestId: 'req-start-1',
        startLink: async () => ({
          authorizeUrl: 'https://ridewithgps.com/oauth/authorize?state=abc',
          stateToken: 'abc',
        }),
        logger: {
          info: (_event, fields) => {
            receivedRequestId = fields?.requestId as string | undefined;
          },
          error: () => {
            // no-op for test logger
          },
        },
      },
    );

    expect(receivedRequestId).toBe('req-start-1');
  });

  it('includes requestId in callback failure log context', async () => {
    let receivedRequestId: string | undefined;

    await expect(
      handleRwgpsCallbackApi(
        { code: '', state: '' },
        {
          requestId: 'req-callback-err-1',
          logger: {
            info: () => {
              // no-op for test logger
            },
            error: (_event, _error, fields) => {
              receivedRequestId = fields?.requestId as string | undefined;
            },
          },
        },
      ),
    ).rejects.toThrow('code and state are required');

    expect(receivedRequestId).toBe('req-callback-err-1');
  });
});