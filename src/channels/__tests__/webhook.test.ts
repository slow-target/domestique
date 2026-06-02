import { describe, expect, it } from 'vitest';
import { InMemoryRideSessionStore } from '../ride-session.js';
import { handleTelegramWebhook } from '../webhook.js';
import { getAppStatus } from '../../app/app-info.js';

describe('handleTelegramWebhook', () => {
  it('sends agent answer when ride and location are present', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];

    await handleTelegramWebhook(
      {
        update_id: 1,
        message: {
          date: 1_717_000_000,
          chat: { id: 123 },
          text: 'ride:club-100k how am i doing?',
          location: { latitude: 51.1, longitude: -2.4 },
        },
      },
      {
        botToken: 'token',
        askRideQuestion: async () => 'You are 12 minutes ahead.',
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(sent).toEqual([{ chatId: '123', text: 'You are 12 minutes ahead.' }]);
  });

  it('returns no-active-ride guidance when no ride tag and no default configured', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];

    await handleTelegramWebhook(
      {
        update_id: 1,
        message: {
          date: 1_717_000_000,
          chat: { id: 321 },
          text: 'how am i doing?',
          location: { latitude: 51.1, longitude: -2.4 },
        },
      },
      {
        botToken: 'token',
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(sent[0]?.text).toContain('No active ride context');
  });

  it('uses active ride from session store when no ride tag is supplied', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const sessionStore = new InMemoryRideSessionStore();
    sessionStore.set('444', {
      rideName: 'club-100k',
      startIso: '2026-07-01T08:00:00Z',
      paceKmh: 25,
      expectedEndIso: '2026-07-01T12:00:00Z',
      activeUntilIso: '2026-07-01T14:00:00Z',
      contingencyMinutes: 120,
    });

    await handleTelegramWebhook(
      {
        update_id: 1,
        message: {
          date: 1_717_000_000,
          chat: { id: 444 },
          text: 'how am i doing?',
          location: { latitude: 51.1, longitude: -2.4 },
        },
      },
      {
        botToken: 'token',
        askRideQuestion: async () => 'Using active ride context.',
        rideCommands: {
          sessionStore,
        },
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(sent[0]?.text).toBe('Using active ride context.');
  });

  it('keeps ride sessions separate for different users in the same chat', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const sessionStore = new InMemoryRideSessionStore();
    sessionStore.set('111', {
      rideName: 'user-111-ride',
      startIso: '2026-07-01T08:00:00Z',
      paceKmh: 25,
      expectedEndIso: '2026-07-01T12:00:00Z',
      activeUntilIso: '2026-07-01T14:00:00Z',
      contingencyMinutes: 120,
    });

    await handleTelegramWebhook(
      {
        update_id: 2,
        message: {
          date: 1_717_000_000,
          from: { id: 222 },
          chat: { id: 999 },
          text: 'how am i doing?',
          location: { latitude: 51.1, longitude: -2.4 },
        },
      },
      {
        botToken: 'token',
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
        rideCommands: {
          sessionStore,
        },
      },
    );

    expect(sent[0]?.text).toContain('No active ride context');
  });

  it('returns app status and ride context for /about', async () => {
    process.env.DOMESTIQUE_ENV = 'test';
    const sent: Array<{ chatId: string; text: string }> = [];
    const appStatus = getAppStatus({ ...process.env, DOMESTIQUE_ENV: 'test' });
    const sessionStore = new InMemoryRideSessionStore();
    sessionStore.set('123', {
      rideName: 'club-100k',
      startIso: '2026-07-01T08:00:00Z',
      paceKmh: 25,
      expectedEndIso: '2026-07-01T12:00:00Z',
      activeUntilIso: '2026-07-01T14:00:00Z',
      contingencyMinutes: 120,
    });

    await handleTelegramWebhook(
      {
        update_id: 3,
        message: {
          date: 1_717_000_000,
          chat: { id: 123 },
          text: '/about',
        },
      },
      {
        botToken: 'token',
        getBotIdentity: async () => ({
          id: '999',
          displayName: 'Crank',
          username: 'FullValueBot',
        }),
        rideCommands: {
          sessionStore,
        },
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(sent[0]?.text).toContain('domestique');
    expect(sent[0]?.text).toContain('Health: ok');
    expect(sent[0]?.text).toContain(`Version: ${appStatus.version}`);
    expect(sent[0]?.text).toContain('Environment: test');
    expect(sent[0]?.text).toContain('Bot: Crank (@FullValueBot)');
    expect(sent[0]?.text).toContain('Ride context: club-100k');
    expect(sent[0]?.text).toContain('Ride start: 2026-07-01T08:00:00Z');
    expect(sent[0]?.text).toContain('Target pace: 25 km/h');
    expect(sent[0]?.text).toContain('Contingency: 120 min');
  });
});
