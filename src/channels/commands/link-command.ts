import type { AppStateStore } from '../../app/user-store.js';
import { type StartRwgpsLinkInput, startRwgpsLink } from '../rwgps-auth.js';
import { type sendTelegramMessage } from '../telegram.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';
import type { AppLogger } from '../../observability/logger.js';

export interface LinkCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  startLink?: (input: StartRwgpsLinkInput) => Promise<{ authorizeUrl: string; stateToken: string }>;
  logger?: AppLogger;
}

export async function handleLinkCommand(input: LinkCommandInput): Promise<boolean> {
  if (!isLinkCommand(input.text)) {
    return false;
  }

  input.logger?.info('rwgps.link.command_received', {
    actorId: input.actorId,
    chatId: input.chatId,
  });

  const startLink = input.startLink ?? startRwgpsLink;

  let replyText: string;
  let replyMarkup: TelegramInlineKeyboardMarkup | undefined;
  try {
    const link = await startLink({
      userId: input.actorId,
    });

    replyText = 'Tap below to connect your Ride With GPS account:';
    replyMarkup = {
      inline_keyboard: [
        [{ text: '🔗 Connect RWGPS', url: link.authorizeUrl }],
      ],
    };

    input.logger?.info('rwgps.link.generated', {
      actorId: input.actorId,
      chatId: input.chatId,
      authorizeUrlLength: link.authorizeUrl.length,
    });
  } catch (error) {
    input.logger?.error('rwgps.link.start_failed', error, {
      actorId: input.actorId,
      chatId: input.chatId,
    });
    replyText = 'RWGPS linking is unavailable right now. Please try again shortly.';
  }

  await input.appStateStore.recordUtterance({
    actorId: input.actorId,
    channel: 'telegram',
    chatId: input.chatId,
    direction: 'outbound',
    text: replyText,
    timestampIso: input.timestampIso,
  });

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: replyText,
    replyMarkup,
  });

  input.logger?.info('rwgps.link.sent', {
    actorId: input.actorId,
    chatId: input.chatId,
  });

  return true;
}

function isLinkCommand(text: string): boolean {
  return /^\/link(?:@\w+)?\b/i.test(normalizeLeadingTelegramChars(text));
}

function normalizeLeadingTelegramChars(text: string): string {
  // Telegram input can occasionally include invisible prefix chars from copy/paste.
  return text.replace(/^(?:\s|\u200B|\u200C|\u200D|\u2060|\uFEFF)+/, '');
}