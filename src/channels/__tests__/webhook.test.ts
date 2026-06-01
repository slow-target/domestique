import { describe, expect, it } from 'vitest';
import { handleTelegramWebhook } from '../webhook.js';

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

  it('asks for ride when no ride tag and no default configured', async () => {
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

    expect(sent[0]?.text).toContain('Please include a ride tag');
  });
});
