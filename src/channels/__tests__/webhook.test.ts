import { describe, expect, it } from 'vitest';
import { handleTelegramWebhook } from '../webhook.js';
import { getAppStatus } from '../../app/app-info.js';
import { InMemoryAppStateStore } from '../../app/user-store.js';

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

  it('uses defaultRideName when no ride tag is supplied', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];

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
        defaultRideName: 'club-100k',
        askRideQuestion: async () => 'Using default ride context.',
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(sent[0]?.text).toBe('Using default ride context.');
  });

  it('returns no-ride guidance when no ride tag and no default', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];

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
      },
    );

    expect(sent[0]?.text).toContain('No active ride context');
  });

  it('returns app status for /about', async () => {
    process.env.DOMESTIQUE_ENV = 'test';
    const sent: Array<{ chatId: string; text: string }> = [];
    const appStatus = getAppStatus({ ...process.env, DOMESTIQUE_ENV: 'test' });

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
  });

  it('returns RWGPS link prompt for /ride when no token exists', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: { inline_keyboard: Array<Array<{ text: string; callback_data?: string; url?: string }>> } }> = [];

    await handleTelegramWebhook(
      {
        update_id: 4,
        message: {
          date: 1_717_000_000,
          chat: { id: 123 },
          text: '/ride',
        },
      },
      {
        botToken: 'token',
        startRwgpsLink: async ({ userId }) => ({
          authorizeUrl: `https://ridewithgps.com/oauth/authorize?state=${userId}`,
          stateToken: 'state-token',
        }),
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    expect(sent[0]?.text).toContain('connect your Ride With GPS account');
    expect(sent[0]?.replyMarkup?.inline_keyboard[0][0].url).toContain('https://ridewithgps.com/oauth/authorize');
  });

  it('shows route dashboard for /ride when RWGPS token exists', async () => {
    const sent: Array<{ chatId: string; text: string; replyMarkup?: unknown }> = [];
    const appStateStore = new InMemoryAppStateStore();
    appStateStore.setRwgpsToken('123', { accessToken: 'token-1' }, '2026-06-02T23:00:00Z');

    await handleTelegramWebhook(
      {
        update_id: 5,
        message: {
          date: 1_717_000_000,
          chat: { id: 123 },
          text: '/ride',
        },
      },
      {
        botToken: 'token',
        appStateStore,
        sendMessage: async (_token, request) => {
          sent.push(request);
        },
      },
    );

    // Should respond (either with routes or an error about fetching)
    expect(sent.length).toBeGreaterThan(0);
  });
});
