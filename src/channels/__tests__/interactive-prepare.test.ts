import { describe, expect, it } from 'vitest';
import { handleInteractivePrepare } from '../commands/interactive-prepare.js';
import { InMemoryAppStateStore } from '../../app/user-store.js';

function baseDeps(sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }>) {
  return {
    actorId: 'user-1',
    chatId: 'chat-1',
    timestampIso: '2026-06-03T08:00:00Z',
    botToken: 'token',
    appStateStore: new InMemoryAppStateStore(),
    sendMessage: async (_token: string, request: { chatId: string; text: string; replyMarkup?: unknown }) => {
      sent.push(request);
    },
  };
}

describe('interactive-prepare', () => {
  it('ignores unrelated text', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const handled = await handleInteractivePrepare({ text: 'hello', ...baseDeps(sent) });
    expect(handled).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('shows pace picker when route is selected', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const handled = await handleInteractivePrepare({ text: 'route:12345', ...baseDeps(sent) });
    expect(handled).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toContain('average speed');
    const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
    expect(markup.inline_keyboard[0][0].callback_data).toBe('pace:12345:15');
  });

  it('shows date picker when pace is selected', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const handled = await handleInteractivePrepare({ text: 'pace:12345:25', ...baseDeps(sent) });
    expect(handled).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toContain('When are you riding');
    expect(sent[0]?.text).toContain('25 km/h');
    const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string; text: string }>> };
    expect(markup.inline_keyboard[0][0].callback_data).toContain('date:12345:25:');
    expect(markup.inline_keyboard[0][0].text).toBe('Today');
  });

  it('shows time picker when date is selected', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const handled = await handleInteractivePrepare({ text: 'date:12345:25:2026-06-05', ...baseDeps(sent) });
    expect(handled).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toContain('What time');
    expect(sent[0]?.text).toContain('2026-06-05');
    const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
    expect(markup.inline_keyboard[0][0].callback_data).toBe('time:12345:25:2026-06-05:05:00');
  });

  it('triggers prepare when time is selected', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const store = new InMemoryAppStateStore();
    store.setRwgpsToken('user-1', { accessToken: 'tok-123', accountId: '42' });

    const prepared: Array<{ routeId: number; paceKmh: number; startIso: string }> = [];

    const handled = await handleInteractivePrepare({
      text: 'time:12345:25:2026-06-05:08:00',
      actorId: 'user-1',
      chatId: 'chat-1',
      timestampIso: '2026-06-03T08:00:00Z',
      botToken: 'token',
      appStateStore: store,
      sendMessage: async (_token, request) => { sent.push(request); },
      prepareFromRwgps: async (input) => {
        prepared.push({ routeId: input.routeId, paceKmh: input.paceKmh, startIso: input.startIso });
        return { rideName: 'route-12345', filePath: '/rides/route-12345/context.json', totalDistanceKm: 150, finishIso: '2026-06-05T14:30:00Z' };
      },
    });

    expect(handled).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.text).toContain('Preparing route 12345');
    expect(sent[1]?.text).toContain('Ride prepared');
    expect(sent[1]?.text).toContain('150.0 km');
    expect(prepared).toHaveLength(1);
    expect(prepared[0]?.routeId).toBe(12345);
    expect(prepared[0]?.paceKmh).toBe(25);
    expect(prepared[0]?.startIso).toBe('2026-06-05T08:00:00Z');
  });

  it('shows error when no auth token available', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const handled = await handleInteractivePrepare({
      text: 'time:12345:25:2026-06-05:08:00',
      ...baseDeps(sent),
    });
    expect(handled).toBe(true);
    expect(sent[1]?.text).toContain('No RWGPS token');
  });
});
