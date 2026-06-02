import { answerRideQuestionForRideWithLiveTools } from '../agent/ride-agent.js';
import { getAppStatus } from '../app/app-info.js';
import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import { type AppStateStore } from '../app/user-store.js';
import { createAppStateStoreFromEnv } from '../app/file-user-store.js';
import {
  type ActiveRideSession,
  handleRideCommand,
  InMemoryRideSessionStore,
  type RideCommandDependencies,
} from './ride-session.js';
import { applyDetectedPreferenceUpdate } from './preferences.js';
import { normalizeTelegramUpdate, parseRideName, sendTelegramMessage, type TelegramUpdate } from './telegram.js';
import type { AskRideQuestionInput } from './types.js';

export interface TelegramWebhookDependencies {
  botToken: string;
  defaultRideName?: string;
  askRideQuestion?: (input: AskRideQuestionInput) => Promise<string>;
  askReadOnlyQuestion?: (input: {
    userId?: string;
    text: string;
    lat?: number;
    lon?: number;
    nowIso?: string;
  }) => Promise<string>;
  sendMessage?: typeof sendTelegramMessage;
  rideCommands?: RideCommandDependencies;
  appStateStore?: AppStateStore;
  logger?: AppLogger;
}

const defaultSessionStore = new InMemoryRideSessionStore();
const defaultAppStateStorePromise = createAppStateStoreFromEnv();
const defaultLogger = createConsoleLogger();

export async function handleTelegramWebhook(
  update: TelegramUpdate,
  deps: TelegramWebhookDependencies,
): Promise<void> {
  const logger = deps.logger ?? defaultLogger;
  const normalized = normalizeTelegramUpdate(update);
  if (!normalized) {
    return;
  }

  const sendMessage = deps.sendMessage ?? sendTelegramMessage;
  try {
    const appStateStore = deps.appStateStore ?? (await defaultAppStateStorePromise);
    const actorId = normalized.userId ?? normalized.chatId;

    await appStateStore.setTelegramChat(actorId, normalized.chatId, normalized.timestampIso);

    logger.info('telegram.update.received', {
      actorId,
      chatId: normalized.chatId,
      source: normalized.source,
      hasText: Boolean(normalized.text),
      hasLocation: Number.isFinite(normalized.lat) && Number.isFinite(normalized.lon),
    });

    await appStateStore.recordUtterance({
      actorId,
      channel: 'telegram',
      chatId: normalized.chatId,
      direction: 'inbound',
      text: normalized.text,
      rideName: normalized.rideName,
      timestampIso: normalized.timestampIso,
    });

    if (normalized.text) {
      const preferenceUpdate = await applyDetectedPreferenceUpdate(
        appStateStore,
        actorId,
        normalized.text,
        normalized.timestampIso,
      );
      if (preferenceUpdate) {
        logger.info('telegram.preference.updated', {
          actorId,
          responseStyle: preferenceUpdate.responseStyle,
          hasInstructionNote: Boolean(preferenceUpdate.instructionNote),
        });
      }
    }

    if (!normalized.text) {
      logger.info('telegram.update.no_text', { actorId, chatId: normalized.chatId });
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'I received your update but no text was included yet.',
      });
      return;
    }

    const rideCommandDeps: RideCommandDependencies = {
      sessionStore: deps.rideCommands?.sessionStore ?? defaultSessionStore,
      listRides: deps.rideCommands?.listRides,
      prepareRide: deps.rideCommands?.prepareRide,
    };

    const rideCommand = await handleRideCommand(
      actorId,
      normalized.text,
      normalized.timestampIso,
      rideCommandDeps,
    );
    if (rideCommand.handled) {
      await appStateStore.recordUtterance({
        actorId,
        channel: 'telegram',
        chatId: normalized.chatId,
        direction: 'outbound',
        text: rideCommand.replyText,
        rideName: normalized.rideName,
        timestampIso: normalized.timestampIso,
      });
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: rideCommand.replyText ?? 'Done.',
      });
      return;
    }

    const activeRide = rideCommandDeps.sessionStore?.get(actorId, normalized.timestampIso);
    if (isAboutCommand(normalized.text)) {
      const aboutText = buildAboutReply(normalized.timestampIso, activeRide, deps.defaultRideName);
      await appStateStore.recordUtterance({
        actorId,
        channel: 'telegram',
        chatId: normalized.chatId,
        direction: 'outbound',
        text: aboutText,
        rideName: activeRide?.rideName,
        timestampIso: normalized.timestampIso,
      });
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: aboutText,
      });
      return;
    }

    const rideName = parseRideName(normalized.text) ?? activeRide?.rideName ?? deps.defaultRideName;

    if (!rideName && isRideUpdateIntent(normalized.text)) {
      logger.info('telegram.update.rejected_no_ride', { actorId, chatId: normalized.chatId });
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'I have no ride currently in my context. Use /ride <name> --start <ISO> --pace <kmh> first.',
      });
      return;
    }

    if (!rideName) {
      const readOnly = deps.askReadOnlyQuestion;
      if (readOnly) {
        const answer = await readOnly({
          userId: actorId,
          text: normalized.text,
          lat: normalized.lat,
          lon: normalized.lon,
          nowIso: normalized.timestampIso,
        });
        await appStateStore.recordUtterance({
          actorId,
          channel: 'telegram',
          chatId: normalized.chatId,
          direction: 'outbound',
          text: answer,
          rideName: normalized.rideName,
          timestampIso: normalized.timestampIso,
        });
        await sendMessage(deps.botToken, {
          chatId: normalized.chatId,
          text: answer,
        });
        return;
      }

      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'No active ride context. I can answer general questions, but route-aware guidance needs /ride.',
      });
      return;
    }

    if (!Number.isFinite(normalized.lat) || !Number.isFinite(normalized.lon)) {
      logger.info('telegram.update.needs_location', { actorId, chatId: normalized.chatId, rideName });
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'Please share your location so I can answer route-aware questions.',
      });
      return;
    }

    const lat = normalized.lat;
    const lon = normalized.lon;
    if (lat === undefined || lon === undefined) {
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'Please share your location so I can answer route-aware questions.',
      });
      return;
    }

    const ask = deps.askRideQuestion ?? defaultAsk;
    const answer = await ask({
      userId: actorId,
      rideName,
      text: normalized.text,
      lat,
      lon,
      nowIso: normalized.timestampIso,
    });

    await appStateStore.recordUtterance({
      actorId,
      channel: 'telegram',
      chatId: normalized.chatId,
      direction: 'outbound',
      text: answer,
      rideName,
      timestampIso: normalized.timestampIso,
    });

    await sendMessage(deps.botToken, {
      chatId: normalized.chatId,
      text: answer,
    });
  } catch (error) {
    logger.error('telegram.update.failed', error, {
      chatId: normalized.chatId,
      userId: normalized.userId,
      source: normalized.source,
    });

    await sendMessage(deps.botToken, {
      chatId: normalized.chatId,
      text: 'Something went wrong handling that message. Please try again shortly.',
    });
  }
}

function isRideUpdateIntent(text: string): boolean {
  return /(add cue|cue|hazard|route update|recce note|note this)/i.test(text);
}

function isAboutCommand(text: string): boolean {
  return /^\/about(?:@\w+)?\b/i.test(text.trim());
}

function buildAboutReply(
  nowIso: string,
  activeRide: ActiveRideSession | undefined,
  defaultRideName: string | undefined,
): string {
  const appStatus = getAppStatus();
  const rideSummary = activeRide
    ? [
        `Ride context: ${activeRide.rideName}`,
        `Ride start: ${activeRide.startIso}`,
        `Target pace: ${activeRide.paceKmh} km/h`,
        `Expected end: ${activeRide.expectedEndIso}`,
        `Contingency: ${activeRide.contingencyMinutes} min`,
        `Active until: ${activeRide.activeUntilIso}`,
      ]
    : [
        `Ride context: ${defaultRideName ? `default ${defaultRideName}` : 'none active'}`,
        'Ride status: no active ride session',
      ];

  return [
    `${appStatus.service}`,
    `Health: ok`,
    `Version: ${appStatus.version}`,
    `Environment: ${appStatus.environment}`,
    `Time: ${nowIso}`,
    ...rideSummary,
  ].join('\n');
}

async function defaultAsk(input: AskRideQuestionInput): Promise<string> {
  const response = await answerRideQuestionForRideWithLiveTools({
    userId: input.userId,
    rideName: input.rideName,
    text: input.text,
    position: {
      lat: input.lat,
      lon: input.lon,
    },
    nowIso: input.nowIso,
  });

  return response.text;
}
