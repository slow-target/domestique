import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { ActiveRideSession } from '../ride-session.js';
import type { StartRwgpsLinkInput } from '../rwgps-auth.js';
import type { TelegramBotIdentity, sendTelegramMessage } from '../telegram.js';
import { handleAboutCommand } from './about-command.js';
import { handleClearCommand } from './clear-command.js';
import { handleEditCommand } from './edit-command.js';
import { handleInteractiveCommands } from './interactive-commands.js';
import { handleInteractivePrepare } from './interactive-prepare.js';
import { handleLinkCommand } from './link-command.js';
import { handlePrepareCommand, type PrepareRwgpsInput, type PrepareRwgpsResult } from './prepare-command.js';
import { handleRidesCommand } from './rides-command.js';

export interface HandleTelegramCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  activeRide: ActiveRideSession | undefined;
  defaultRideName?: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  logger?: AppLogger;
  getBotIdentity?: (token: string) => Promise<TelegramBotIdentity | undefined>;
  startRwgpsLink?: (input: StartRwgpsLinkInput) => Promise<{ authorizeUrl: string; stateToken: string }>;
  prepareFromRwgps?: (input: PrepareRwgpsInput) => Promise<PrepareRwgpsResult>;
}

export async function handleTelegramCommand(input: HandleTelegramCommandInput): Promise<boolean> {
  // Handle interactive inline keyboard callbacks (route:, pace:, date:, time:)
  if (
    await handleInteractivePrepare({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      prepareFromRwgps: input.prepareFromRwgps,
      logger: input.logger,
    })
  ) {
    return true;
  }

  // Handle interactive callbacks for /ride, /clear, /edit
  if (
    await handleInteractiveCommands({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      prepareFromRwgps: input.prepareFromRwgps,
      logger: input.logger,
    })
  ) {
    return true;
  }

  if (
    await handlePrepareCommand({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      logger: input.logger,
      prepareFromRwgps: input.prepareFromRwgps,
    })
  ) {
    return true;
  }

  if (
    await handleRidesCommand({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      logger: input.logger,
    })
  ) {
    return true;
  }

  if (
    await handleClearCommand({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      logger: input.logger,
    })
  ) {
    return true;
  }

  if (
    await handleEditCommand({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      logger: input.logger,
    })
  ) {
    return true;
  }

  if (
    await handleLinkCommand({
      text: input.text,
      actorId: input.actorId,
      chatId: input.chatId,
      timestampIso: input.timestampIso,
      botToken: input.botToken,
      appStateStore: input.appStateStore,
      sendMessage: input.sendMessage,
      startLink: input.startRwgpsLink,
      logger: input.logger,
    })
  ) {
    return true;
  }

  return handleAboutCommand({
    text: input.text,
    actorId: input.actorId,
    chatId: input.chatId,
    timestampIso: input.timestampIso,
    activeRide: input.activeRide,
    defaultRideName: input.defaultRideName,
    botToken: input.botToken,
    appStateStore: input.appStateStore,
    sendMessage: input.sendMessage,
    getBotIdentity: input.getBotIdentity,
  });
}