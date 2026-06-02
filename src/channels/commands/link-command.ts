import type { AppStateStore } from '../../app/user-store.js';
import { type StartRwgpsLinkInput, startRwgpsLink } from '../rwgps-auth.js';
import { type sendTelegramMessage } from '../telegram.js';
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

  const startLink = input.startLink ?? startRwgpsLink;

  let replyText: string;
  try {
    const link = await startLink({
      userId: input.actorId,
    });

    replyText = [
      'Link your RWGPS account:',
      link.authorizeUrl,
      '',
      'After linking, come back and run /prepare latest --start <ISO> --pace <kmh>.',
    ].join('\n');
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
  });

  return true;
}

function isLinkCommand(text: string): boolean {
  return /^\/link(?:@\w+)?\b/i.test(text.trim());
}