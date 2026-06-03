import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { sendTelegramMessage } from '../telegram.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';

export interface RidesCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  logger?: AppLogger;
}

export async function handleRidesCommand(input: RidesCommandInput): Promise<boolean> {
  if (!isRidesCommand(input.text)) {
    return false;
  }

  const user = await input.appStateStore.getUser(input.actorId);
  const preparedRides = (user?.rides ?? []).filter((r) => r.status === 'active' && r.context);

  if (preparedRides.length === 0) {
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'No prepared rides. Use /prepare to set one up.',
    });
    return true;
  }

  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: preparedRides.map((r) => [
      { text: `🚴 ${r.rideName}`, callback_data: `ride_select:${r.rideName}` },
    ]),
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: '🚴 Pick a ride to activate:',
    replyMarkup,
  });

  return true;
}

function isRidesCommand(text: string): boolean {
  return /^\/rides?(?:@\w+)?\s*$/i.test(normalizeLeadingTelegramChars(text));
}

function normalizeLeadingTelegramChars(text: string): string {
  return text.replace(/^(?:\s|\u200B|\u200C|\u200D|\u2060|\uFEFF)+/, '');
}
