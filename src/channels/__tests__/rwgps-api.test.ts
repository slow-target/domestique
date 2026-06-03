import { describe, expect, it, vi } from 'vitest';
import { InMemoryAppStateStore } from '../../app/user-store.js';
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

  it('sends Telegram confirmation to latest known chat after successful callback', async () => {
    const appStateStore = new InMemoryAppStateStore();
    appStateStore.setTelegramChat('user-1', 'chat-older', '2026-07-01T08:00:00Z');
    appStateStore.setTelegramChat('user-1', 'chat-latest', '2026-07-01T08:01:00Z');
    const sent: Array<{ token: string; chatId: string; text: string }> = [];

    const result = await handleRwgpsCallbackApi(
      { code: 'code-1', state: 'state-1' },
      {
        completeLink: async () => ({
          userId: 'user-1',
          appSessionToken: 'dst.token.sig',
          rwgpsAccountId: '42',
        }),
        appStateStore,
        env: {
          TELEGRAM_BOT_TOKEN: 'bot-token-1',
        },
        sendMessage: async (token, request) => {
          sent.push({ token, chatId: request.chatId, text: request.text });
        },
      },
    );

    expect(result.userId).toBe('user-1');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.token).toBe('bot-token-1');
    expect(sent[0]?.chatId).toBe('chat-latest');
    expect(sent[0]?.text).toContain('RWGPS');
  });

  it('includes recent user routes in telegram confirmation', async () => {
    const appStateStore = new InMemoryAppStateStore();
    appStateStore.setTelegramChat('user-1', 'chat-main', '2026-07-01T08:00:00Z');
      appStateStore.setRwgpsToken(
      'user-1',
      { accessToken: 'token-abc', accountId: '42' },
      '2026-07-01T07:55:00Z',
    );

    const sent: Array<{ token: string; chatId: string; text: string; replyMarkup?: { inline_keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> } }> = [];

    // Mock fetch for route listing (count call + data call)
      vi.stubGlobal('fetch', async (url: string | Request) => {
      if (typeof url === 'string' && url.includes('users/current.json')) {
        return Response.json({
          user: { id: 1722791 },
        });
      }
      if (typeof url === 'string' && url.includes('/routes.json')) {
        // Both the count call (limit=1) and data call return results_count
        return Response.json({
          results: [
            { id: 1001, name: 'Morning Commute' },
            { id: 1002, name: 'Saturday Long Ride' },
          ],
          results_count: 2,
        });
      }
        const urlStr = typeof url === 'string' ? url : url.url;
        throw new Error(`Unexpected fetch call: ${urlStr}`);
      });

    try {
      await handleRwgpsCallbackApi(
        { code: 'code-1', state: 'state-1' },
        {
          completeLink: async () => ({
            userId: 'user-1',
            appSessionToken: 'dst.token.sig',
            rwgpsAccountId: '42',
          }),
          appStateStore,
          env: {
            TELEGRAM_BOT_TOKEN: 'bot-token-1',
          },
          sendMessage: async (token, request) => {
            sent.push({ token, chatId: request.chatId, text: request.text, replyMarkup: request.replyMarkup });
          },
        },
      );

      expect(sent).toHaveLength(1);
      const message = sent[0]?.text ?? '';
      expect(message).toContain('RWGPS account linked');
      expect(message).toContain('Pick a route');
      expect(sent[0]?.replyMarkup?.inline_keyboard).toHaveLength(2);
      expect(sent[0]?.replyMarkup?.inline_keyboard[0][0].text).toContain('Saturday Long Ride');
      expect(sent[0]?.replyMarkup?.inline_keyboard[0][0].callback_data).toBe('route:1002');
      expect(sent[0]?.replyMarkup?.inline_keyboard[1][0].text).toContain('Morning Commute');
      expect(sent[0]?.replyMarkup?.inline_keyboard[1][0].callback_data).toBe('route:1001');
    } finally {
        vi.unstubAllGlobals();
    }
  });

  it('still sends telegram confirmation when route listing fails', async () => {
    const appStateStore = new InMemoryAppStateStore();
    appStateStore.setTelegramChat('user-1', 'chat-main', '2026-07-01T08:00:00Z');
    appStateStore.setRwgpsToken(
      'user-1',
      { accessToken: 'token-abc', accountId: '42' },
      '2026-07-01T07:55:00Z',
    );

    const sent: Array<{ token: string; chatId: string; text: string }> = [];

    vi.stubGlobal('fetch', async () => {
      return new Response('unauthorized', { status: 401, statusText: 'Unauthorized' });
    });

    try {
      await handleRwgpsCallbackApi(
        { code: 'code-1', state: 'state-1' },
        {
          completeLink: async () => ({
            userId: 'user-1',
            appSessionToken: 'dst.token.sig',
            rwgpsAccountId: '42',
          }),
          appStateStore,
          env: {
            TELEGRAM_BOT_TOKEN: 'bot-token-1',
          },
          sendMessage: async (token, request) => {
            sent.push({ token, chatId: request.chatId, text: request.text });
          },
        },
      );

      expect(sent).toHaveLength(1);
      expect(sent[0]?.text).toContain('route access verification failed');
      expect(sent[0]?.text).toContain('Please run /link again');
      expect(sent[0]?.text).not.toContain('Your recent routes:');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});