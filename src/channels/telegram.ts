import type { NormalizedChannelMessage, TelegramSendMessageRequest } from './types.js';

export interface TelegramBotIdentity {
  id: string;
  displayName: string;
  username?: string;
}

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

const botIdentityCache = new Map<string, Promise<TelegramBotIdentity | undefined>>();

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
  const body: Record<string, unknown> = {
    chat_id: request.chatId,
    text: request.text,
  };
  if (request.replyMarkup) {
    body.reply_markup = request.replyMarkup;
  }

  const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Telegram sendMessage failed with status ${response.status}`);
  }
}

export async function sendTelegramVoice(
  token: string,
  chatId: string,
  audio: Uint8Array,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const formData = new FormData();
  formData.append('chat_id', chatId);
  formData.append('voice', new Blob([audio as unknown as Uint8Array<ArrayBuffer>], { type: 'audio/ogg' }), 'voice.ogg');

  const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendVoice`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Telegram sendVoice failed with status ${response.status}`);
  }
}

export async function getTelegramBotIdentity(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TelegramBotIdentity | undefined> {
  const cached = botIdentityCache.get(token);
  if (cached !== undefined) {
    return cached;
  }

  const pending = fetchTelegramBotIdentity(token, fetchImpl);
  botIdentityCache.set(token, pending);

  try {
    return await pending;
  } catch (error) {
    botIdentityCache.delete(token);
    throw error;
  }
}

async function fetchTelegramBotIdentity(
  token: string,
  fetchImpl: typeof fetch,
): Promise<TelegramBotIdentity | undefined> {
  const response = await fetchImpl(`https://api.telegram.org/bot${token}/getMe`);
  if (!response.ok) {
    throw new Error(`Telegram getMe failed with status ${response.status}`);
  }

  const payload = (await response.json()) as unknown;
  if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.result)) {
    return undefined;
  }

  const id = payload.result.id;
  const firstName = payload.result.first_name;
  const username = payload.result.username;
  if (typeof id !== 'number' || typeof firstName !== 'string') {
    return undefined;
  }

  return {
    id: String(id),
    displayName: firstName,
    username: typeof username === 'string' ? username : undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
