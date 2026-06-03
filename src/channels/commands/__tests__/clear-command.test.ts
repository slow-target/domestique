import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../../../app/user-store.js';
import { handleClearCommand } from '../clear-command.js';

describe('handleClearCommand', () => {
  it('ignores non-clear commands', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();

    const handled = await handleClearCommand({
      text: '/ride',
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

    const handled = await handleClearCommand({
      text: '/clear',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('No prepared rides to remove');
  });

  it('shows prepared rides with remove buttons', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();
    store.saveRideContext('user-1', 'route-123', { name: 'test' });

    const handled = await handleClearCommand({
      text: '/clear',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
    });

    expect(handled).toBe(true);
    expect(sent[0]?.text).toContain('Pick a ride to remove');
    const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
    expect(markup.inline_keyboard[0][0].callback_data).toBe('clear_select:route-123');
  });
});
