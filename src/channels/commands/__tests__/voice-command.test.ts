import { describe, expect, it } from 'vitest';
import { handleVoiceCommand } from '../voice-command.js';
import { InMemoryAppStateStore } from '../../../app/user-store.js';

describe('handleVoiceCommand', () => {
  const baseInput = (text: string, store?: InMemoryAppStateStore) => ({
    text,
    actorId: '123',
    chatId: '123',
    timestampIso: '2026-06-03T10:00:00Z',
    botToken: 'token',
    appStateStore: store ?? new InMemoryAppStateStore(),
    sendMessage: async (_token: string, request: { chatId: string; text: string }) => {
      sent.push(request);
    },
  });

  let sent: Array<{ chatId: string; text: string }> = [];

  it('ignores non-voice commands', async () => {
    sent = [];
    const result = await handleVoiceCommand(baseInput('/about'));
    expect(result).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('shows current mode when no argument given', async () => {
    sent = [];
    const result = await handleVoiceCommand(baseInput('/voice'));
    expect(result).toBe(true);
    expect(sent[0]?.text).toContain('text only');
    expect(sent[0]?.text).toContain('/voice on | off | both');
  });

  it('sets voice mode to on', async () => {
    sent = [];
    const store = new InMemoryAppStateStore();
    const result = await handleVoiceCommand(baseInput('/voice on', store));
    expect(result).toBe(true);
    expect(sent[0]?.text).toContain('voice only');
    const user = store.getUser('123');
    expect(user?.preferences.voiceMode).toBe('on');
  });

  it('sets voice mode to both', async () => {
    sent = [];
    const store = new InMemoryAppStateStore();
    const result = await handleVoiceCommand(baseInput('/voice both', store));
    expect(result).toBe(true);
    expect(sent[0]?.text).toContain('text + voice');
    const user = store.getUser('123');
    expect(user?.preferences.voiceMode).toBe('both');
  });

  it('sets voice mode to off', async () => {
    sent = [];
    const store = new InMemoryAppStateStore();
    store.getOrCreateUser('123');
    store.updatePreferences('123', (p) => ({ ...p, voiceMode: 'both' }));
    const result = await handleVoiceCommand(baseInput('/voice off', store));
    expect(result).toBe(true);
    expect(sent[0]?.text).toContain('text only');
    const user = store.getUser('123');
    expect(user?.preferences.voiceMode).toBe('off');
  });

  it('handles bot-suffixed command', async () => {
    sent = [];
    const result = await handleVoiceCommand(baseInput('/voice@MyBot both'));
    expect(result).toBe(true);
    expect(sent[0]?.text).toContain('text + voice');
  });
});
