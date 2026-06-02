import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../user-store.js';

describe('InMemoryAppStateStore', () => {
  it('tracks user preferences, rides, and conversation history', () => {
    const store = new InMemoryAppStateStore();

    store.setTelegramChat('user-1', 'chat-1', '2026-07-01T08:00:00Z');
    store.setRwgpsToken('user-1', { refreshToken: 'refresh-1', accountId: 'acct-1' }, '2026-07-01T08:01:00Z');
    store.updatePreferences(
      'user-1',
      (preferences) => ({
        ...preferences,
        responseStyle: 'concise',
        instructionNotes: [...preferences.instructionNotes, 'Prefer metric units'],
      }),
      '2026-07-01T08:02:00Z',
    );
    store.upsertFavoriteLocation(
      'user-1',
      { name: 'Home', lat: 51.1, lon: -2.3 },
      '2026-07-01T08:03:00Z',
    );
    store.setActiveRide(
      'user-1',
      {
        rideName: 'club-100k',
        status: 'active',
        createdAtIso: '2026-07-01T08:00:00Z',
        updatedAtIso: '2026-07-01T08:00:00Z',
        activeUntilIso: '2026-07-01T14:00:00Z',
      },
      '2026-07-01T08:04:00Z',
    );
    store.recordUtterance({
      actorId: 'user-1',
      channel: 'telegram',
      direction: 'inbound',
      text: 'how am i doing?',
      rideName: 'club-100k',
      timestampIso: '2026-07-01T08:05:00Z',
    });

    const user = store.getUser('user-1');
    expect(user?.telegramChatIds).toEqual(['chat-1']);
    expect(user?.rwgps.refreshToken).toBe('refresh-1');
    expect(user?.preferences.responseStyle).toBe('concise');
    expect(user?.favoriteLocations).toHaveLength(1);
    expect(user?.rides[0]?.rideName).toBe('club-100k');
    expect(user?.conversationHistory).toHaveLength(1);
  });
});