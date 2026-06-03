import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { ActiveRideSession } from '../ride-session.js';
import type { StartRwgpsLinkInput } from '../rwgps-auth.js';
import type { TelegramBotIdentity, sendTelegramMessage } from '../telegram.js';
import { handleAboutCommand } from './about-command.js';
import { handleInteractiveCommands } from './interactive-commands.js';
import { handleInteractivePrepare } from './interactive-prepare.js';
import type { PrepareRwgpsInput, PrepareRwgpsResult } from './prepare-command.js';
import { handleRideCommand, handleActivateCallback, handleRideSearchCallback } from './ride-command.js';
import { handleVoiceCommand } from './voice-command.js';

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
  const commandInput = {
    text: input.text,
    actorId: input.actorId,
    chatId: input.chatId,
    timestampIso: input.timestampIso,
    botToken: input.botToken,
    appStateStore: input.appStateStore,
    sendMessage: input.sendMessage,
    prepareFromRwgps: input.prepareFromRwgps,
    startLink: input.startRwgpsLink,
    logger: input.logger,
  };

  // Handle interactive prepare callbacks (route:, pace:, date:, time:)
  if (await handleInteractivePrepare(commandInput)) {
    return true;
  }

  // Handle interactive callbacks (activate:, ride_search, edit_select:, clear_select:, edit_pace:, etc.)
  if (await handleActivateCallback(commandInput)) {
    return true;
  }

  if (await handleRideSearchCallback(commandInput)) {
    return true;
  }

  if (await handleInteractiveCommands(commandInput)) {
    return true;
  }

  // Handle /ride command (unified: link, prepare, activate)
  if (await handleRideCommand(commandInput)) {
    return true;
  }

  // Handle /voice command
  if (await handleVoiceCommand(commandInput)) {
    return true;
  }

  // Handle /about command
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