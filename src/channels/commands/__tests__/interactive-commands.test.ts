import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../../../app/user-store.js';
import { handleInteractiveCommands } from '../interactive-commands.js';

function baseDeps(sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }>) {
  const store = new InMemoryAppStateStore();
  return {
    actorId: 'user-1',
    chatId: 'chat-1',
    timestampIso: '2026-06-03T08:00:00Z',
    botToken: 'token',
    appStateStore: store,
    sendMessage: async (_token: string, request: { chatId: string; text: string; replyMarkup?: unknown }) => {
      sent.push(request);
    },
  };
}

describe('interactive-commands', () => {
  it('ignores unrelated text', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const handled = await handleInteractiveCommands({ text: 'hello', ...baseDeps(sent) });
    expect(handled).toBe(false);
  });

  describe('ride_select', () => {
    it('activates a ride with context', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const store = new InMemoryAppStateStore();
      store.saveRideContext('user-1', 'route-123', { name: 'Test Route' });

      const handled = await handleInteractiveCommands({
        text: 'ride_select:route-123',
        actorId: 'user-1',
        chatId: 'chat-1',
        timestampIso: '2026-06-03T08:00:00Z',
        botToken: 'token',
        appStateStore: store,
        sendMessage: async (_token, request) => { sent.push(request); },
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('Ride activated: route-123');
    });

    it('shows error when ride not found', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const handled = await handleInteractiveCommands({
        text: 'ride_select:nonexistent',
        ...baseDeps(sent),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('not found');
    });
  });

  describe('clear_select', () => {
    it('archives a ride', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const store = new InMemoryAppStateStore();
      store.saveRideContext('user-1', 'route-123', { name: 'Test' });

      const handled = await handleInteractiveCommands({
        text: 'clear_select:route-123',
        actorId: 'user-1',
        chatId: 'chat-1',
        timestampIso: '2026-06-03T08:00:00Z',
        botToken: 'token',
        appStateStore: store,
        sendMessage: async (_token, request) => { sent.push(request); },
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('Removed: route-123');

      // Verify it's archived
      const user = store.getUser('user-1');
      const ride = user?.rides.find((r) => r.rideName === 'route-123');
      expect(ride?.status).toBe('archived');
    });
  });

  describe('edit_select', () => {
    it('shows pace/time edit options', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const handled = await handleInteractiveCommands({
        text: 'edit_select:route-123',
        ...baseDeps(sent),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('Editing route-123');
      const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string; text: string }>> };
      expect(markup.inline_keyboard[0][0].callback_data).toBe('edit_pace:route-123');
      expect(markup.inline_keyboard[0][1].callback_data).toBe('edit_time:route-123');
    });
  });

  describe('edit_pace', () => {
    it('shows pace picker', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const handled = await handleInteractiveCommands({
        text: 'edit_pace:route-123',
        ...baseDeps(sent),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('New pace for route-123');
      const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
      expect(markup.inline_keyboard[0][0].callback_data).toBe('edit_pace_val:route-123:15');
    });
  });

  describe('edit_time', () => {
    it('shows date picker', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const handled = await handleInteractiveCommands({
        text: 'edit_time:route-123',
        ...baseDeps(sent),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('New start date for route-123');
      const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
      expect(markup.inline_keyboard[0][0].callback_data).toContain('edit_date:route-123:');
    });
  });

  describe('edit_pace_val', () => {
    it('re-prepares with new pace', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const store = new InMemoryAppStateStore();
      store.setRwgpsToken('user-1', { accessToken: 'tok' });
      store.saveRideContext('user-1', 'route-123', {
        rwgps_url: 'https://ridewithgps.com/routes/54321',
        schedule: { start_time: '2026-06-05T08:00:00Z', target_pace_kmh: 20 },
      });

      const handled = await handleInteractiveCommands({
        text: 'edit_pace_val:route-123:25',
        actorId: 'user-1',
        chatId: 'chat-1',
        timestampIso: '2026-06-03T08:00:00Z',
        botToken: 'token',
        appStateStore: store,
        sendMessage: async (_token, request) => { sent.push(request); },
        prepareFromRwgps: async (input) => ({
          rideName: input.rideName,
          totalDistanceKm: 200,
          finishIso: '2026-06-05T16:00:00Z',
        }),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('Re-preparing route-123');
      expect(sent[1]?.text).toContain('Updated: route-123');
    });
  });

  describe('edit_date', () => {
    it('shows time picker for the selected date', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const handled = await handleInteractiveCommands({
        text: 'edit_date:route-123:2026-06-10',
        ...baseDeps(sent),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('New start time for route-123 on 2026-06-10');
      const markup = sent[0]?.replyMarkup as { inline_keyboard: Array<Array<{ callback_data: string }>> };
      expect(markup.inline_keyboard[0][0].callback_data).toBe('edit_time_val:route-123:2026-06-10:05:00');
    });
  });

  describe('edit_time_val', () => {
    it('re-prepares with new start time', async () => {
      const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
      const store = new InMemoryAppStateStore();
      store.setRwgpsToken('user-1', { accessToken: 'tok' });
      store.saveRideContext('user-1', 'route-123', {
        rwgps_url: 'https://ridewithgps.com/routes/54321',
        schedule: { start_time: '2026-06-05T08:00:00Z', target_pace_kmh: 22 },
      });

      const handled = await handleInteractiveCommands({
        text: 'edit_time_val:route-123:2026-06-10:07:00',
        actorId: 'user-1',
        chatId: 'chat-1',
        timestampIso: '2026-06-03T08:00:00Z',
        botToken: 'token',
        appStateStore: store,
        sendMessage: async (_token, request) => { sent.push(request); },
        prepareFromRwgps: async (input) => ({
          rideName: input.rideName,
          totalDistanceKm: 180,
          finishIso: '2026-06-10T15:00:00Z',
        }),
      });

      expect(handled).toBe(true);
      expect(sent[0]?.text).toContain('Re-preparing route-123');
      expect(sent[1]?.text).toContain('Updated: route-123');
    });
  });
});
