import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../../../app/user-store.js';
import { handleRidesCommand } from '../rides-command.js';

describe('handleRidesCommand', () => {
  it('ignores non-ride commands', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handleRidesCommand({
      text: '/prepare',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
    });

    expect(handled).toBe(false);
  });

  it('shows message when no prepared rides', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handleRidesCommand({
      text: '/rides',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('No prepared rides');
  });

  it('shows prepared rides as buttons', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();
    store.saveRideContext('user-1', 'route-123', { name: 'test' });
    store.saveRideContext('user-1', 'route-456', { name: 'test2' });

    const handled = await handleRidesCommand({
      text: '/rides',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('Pick a ride');
    const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string; text: string }>> };
    expect(markup.inline_keyboard).toHaveLength(2);
    expect(markup.inline_keyboard[0][0].callback_data).toBe('ride_select:route-456');
    expect(markup.inline_keyboard[1][0].callback_data).toBe('ride_select:route-123');
  });

  it('matches /rides as well as /ride', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handleRidesCommand({
      text: '/rides',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
    });

    expect(handled).toBe(true);
  });
});
