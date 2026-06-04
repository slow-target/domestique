export interface NormalizedChannelMessage {
  source: 'telegram' | 'api';
  userId?: string;
  chatId: string;
  rideName?: string;
  text?: string;
  lat?: number;
  lon?: number;
  voiceFileId?: string;
  timestampIso: string;
}

export interface ChannelReply {
  chatId: string;
  text: string;
}

export interface TelegramSendMessageRequest {
  chatId: string;
  text: string;
  replyMarkup?: TelegramInlineKeyboardMarkup;
}

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][];
}

export interface TelegramInlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface AskRideQuestionInput {
  userId?: string;
  rideName: string;
  text: string;
  lat?: number;
  lon?: number;
  nowIso?: string;
}
