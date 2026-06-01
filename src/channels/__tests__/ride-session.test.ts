import { describe, expect, it } from 'vitest';
import {
  handleRideCommand,
  InMemoryRideSessionStore,
} from '../ride-session.js';

describe('ride-session commands', () => {
  it('sets active ride from /ride command and shows timing summary', async () => {
    const store = new InMemoryRideSessionStore();

    const result = await handleRideCommand(
      'chat-1',
      '/ride club-100k --start 2026-07-01T08:00:00Z --pace 25',
      '2026-07-01T08:00:00Z',
      {
        sessionStore: store,
        prepareRide: async (input) => ({
          rideName: input.rideName,
          startIso: input.startIso,
          paceKmh: input.paceKmh,
          expectedEndIso: '2026-07-01T12:00:00Z',
          activeUntilIso: '2026-07-01T14:00:00Z',
          contingencyMinutes: 120,
        }),
      },
    );

    expect(result.handled).toBe(true);
    expect(result.replyText).toContain('Ride ready: club-100k');
    expect(store.get('chat-1', '2026-07-01T09:00:00Z')?.rideName).toBe('club-100k');
  });

  it('supports /list using recent routes and numeric selection', async () => {
    const store = new InMemoryRideSessionStore();
    store.addRecent('chat-2', 'route-a');
    store.addRecent('chat-2', 'route-b');

    const listed = await handleRideCommand('chat-2', '/list', '2026-07-01T08:00:00Z', {
      sessionStore: store,
    });

    expect(listed.replyText).toContain('1. route-b');

    const setByNumber = await handleRideCommand(
      'chat-2',
      '/ride 1 --start 2026-07-01T08:00:00Z --pace 24',
      '2026-07-01T08:00:00Z',
      {
        sessionStore: store,
        prepareRide: async (input) => ({
          rideName: input.rideName,
          startIso: input.startIso,
          paceKmh: input.paceKmh,
          expectedEndIso: '2026-07-01T12:10:00Z',
          activeUntilIso: '2026-07-01T14:15:00Z',
          contingencyMinutes: 122,
        }),
      },
    );

    expect(setByNumber.replyText).toContain('Ride ready: route-b');
  });

  it('clears active session with /ride clear', async () => {
    const store = new InMemoryRideSessionStore();
    store.set('chat-3', {
      rideName: 'club-100k',
      startIso: '2026-07-01T08:00:00Z',
      paceKmh: 25,
      expectedEndIso: '2026-07-01T12:00:00Z',
      activeUntilIso: '2026-07-01T14:00:00Z',
      contingencyMinutes: 120,
    });

    const result = await handleRideCommand('chat-3', '/ride clear', '2026-07-01T09:00:00Z', {
      sessionStore: store,
    });

    expect(result.replyText).toContain('Ride context cleared');
    expect(store.get('chat-3', '2026-07-01T09:00:00Z')).toBeUndefined();
  });
});
