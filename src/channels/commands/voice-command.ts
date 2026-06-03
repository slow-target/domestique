import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { sendTelegramMessage } from '../telegram.js';

export interface VoiceCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  logger?: AppLogger;
}

const VOICE_REGEX = /^\/voice(?:@\w+)?(?:\s+(on|off|both))?$/i;

export async function handleVoiceCommand(input: VoiceCommandInput): Promise<boolean> {
  const match = VOICE_REGEX.exec(input.text.trim());
  if (!match) {
    return false;
  }

  const mode = match[1]?.toLowerCase() as 'on' | 'off' | 'both' | undefined;

  if (!mode) {
    const user = await input.appStateStore.getOrCreateUser(input.actorId, input.timestampIso);
    const current = user.preferences.voiceMode ?? 'off';
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: `🔊 Voice replies: ${formatMode(current)}\n\nUsage: /voice on | off | both`,
    });
    return true;
  }

  await input.appStateStore.updatePreferences(
    input.actorId,
    (prefs) => ({ ...prefs, voiceMode: mode }),
    input.timestampIso,
  );

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `🔊 Voice replies set to: ${formatMode(mode)}`,
  });

  return true;
}

function formatMode(mode: 'on' | 'off' | 'both'): string {
  switch (mode) {
    case 'on': return 'voice only';
    case 'off': return 'text only';
    case 'both': return 'text + voice';
  }
}
