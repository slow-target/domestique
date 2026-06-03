import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../../../app/user-store.js';
import { handlePrepareCommand } from '../prepare-command.js';

describe('handlePrepareCommand', () => {
  it('shows route picker when called with no args and user has RWGPS token', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();
    store.setRwgpsToken('user-1', { accessToken: 'token-1' });

    const handled = await handlePrepareCommand({
      text: '/prepare',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-02T23:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => {
        sent.push(request);
      },
      fetchRoutes: async () => [
        { id: 111, name: 'Route A' },
        { id: 222, name: 'Route B' },
      ],
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('Pick a route');
    const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
    expect(markup.inline_keyboard[0][0].callback_data).toBe('route:111');
  });

  it('tells user to /link when called with no args and no token', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handlePrepareCommand({
      text: '/prepare',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-02T23:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => {
        sent.push(request);
      },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('/link');
  });

  it('shows usage when some args are provided but incomplete', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handlePrepareCommand({
      text: '/prepare 12345',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-02T23:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => {
        sent.push(request);
      },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('Usage: /prepare');
  });

  it('requires linked token when preparing a route', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handlePrepareCommand({
      text: '/prepare 54614936 --start 2026-06-05T07:00:00Z --pace 18',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-02T23:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => {
        sent.push(request);
      },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('Run /link first');
  });

  it('prepares a route and responds with ride activation guidance', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const store = new InMemoryAppStateStore();
    store.setRwgpsToken('user-1', { accessToken: 'token-1' }, '2026-06-02T23:00:00Z');

    const handled = await handlePrepareCommand({
      text: '/prepare https://ridewithgps.com/routes/54614936 --start 2026-06-05T07:00:00Z --pace 18 --name Exmoor Flat',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-02T23:00:00Z',
      botToken: 'token',
      appStateStore: store,
      prepareFromRwgps: async (input) => ({
        rideName: input.rideName,
        totalDistanceKm: 200,
        finishIso: '2026-06-05T18:07:00.000Z',
      }),
      sendMessage: async (_token, request) => {
        sent.push(request);
      },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('Prepared ride context: exmoor-flat');
    expect(sent[0]?.text).toContain('/ride exmoor-flat --start 2026-06-05T07:00:00.000Z --pace 18');
  });
});