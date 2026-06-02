import type { NormalizedChannelMessage, TelegramSendMessageRequest } from './types.js';

interface TelegramUser {
  id: number;
}

interface TelegramChat {
  id: number;
}

interface TelegramLocation {
  latitude: number;
  longitude: number;
}

interface TelegramVoice {
  file_id: string;
}

interface TelegramMessage {
  date: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  location?: TelegramLocation;
  voice?: TelegramVoice;
}

interface TelegramCallbackQuery {
  from: TelegramUser;
  message?: {
    chat: TelegramChat;
  };
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export function normalizeTelegramUpdate(update: TelegramUpdate): NormalizedChannelMessage | null {
  const message = update.message ?? update.edited_message;

  if (message) {
    return {
      source: 'telegram',
      userId: message.from ? String(message.from.id) : undefined,
      chatId: String(message.chat.id),
      text: message.text ?? message.caption,
      lat: message.location?.latitude,
      lon: message.location?.longitude,
      voiceFileId: message.voice?.file_id,
      timestampIso: new Date(message.date * 1000).toISOString(),
    };
  }

  if (update.callback_query?.message) {
    return {
      source: 'telegram',
      userId: String(update.callback_query.from.id),
      chatId: String(update.callback_query.message.chat.id),
      text: update.callback_query.data,
      timestampIso: new Date().toISOString(),
    };
  }

  return null;
}

export function parseRideName(text: string | undefined): string | undefined {
  if (!text) {
    return undefined;
  }

  const pattern = /(?:ride|route)\s*[:=]\s*([\w-]+)/i;
  const match = pattern.exec(text);
  return match?.[1];
}

export async function sendTelegramMessage(
  token: string,
  request: TelegramSendMessageRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      chat_id: request.chatId,
      text: request.text,
    }),
  });

  if (!response.ok) {
    throw new Error(`Telegram sendMessage failed with status ${response.status}`);
  }
}
