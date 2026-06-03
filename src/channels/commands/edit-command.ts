import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { sendTelegramMessage } from '../telegram.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';

export interface EditCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  logger?: AppLogger;
}

export async function handleEditCommand(input: EditCommandInput): Promise<boolean> {
  if (!isEditCommand(input.text)) {
    return false;
  }

  const user = await input.appStateStore.getUser(input.actorId);
  const preparedRides = (user?.rides ?? []).filter((r) => r.status === 'active' && r.context);

  if (preparedRides.length === 0) {
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'No prepared rides to edit. Use /prepare first.',
    });
    return true;
  }

  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: preparedRides.map((r) => [
      { text: `✏️ ${r.rideName}`, callback_data: `edit_select:${r.rideName}` },
    ]),
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: '✏️ Pick a ride to edit:',
    replyMarkup,
  });

  return true;
}

function isEditCommand(text: string): boolean {
  return /^\/edit(?:@\w+)?\s*$/i.test(normalizeLeadingTelegramChars(text));
}

function normalizeLeadingTelegramChars(text: string): string {
  return text.replace(/^(?:\s|\u200B|\u200C|\u200D|\u2060|\uFEFF)+/, '');
}
