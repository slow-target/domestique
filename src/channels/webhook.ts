import { answerRideQuestionForRideWithLiveTools, answerRideQuestionWithoutPosition } from '../agent/ride-agent.js';
import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import { type AppStateStore } from '../app/user-store.js';
import { createAppStateStoreFromEnv } from '../app/file-user-store.js';
import { applyDetectedPreferenceUpdate } from './preferences.js';
import {
  normalizeTelegramUpdate,
  parseRideName,
  sendTelegramMessage,
  sendTelegramVoice,
  type TelegramBotIdentity,
  type TelegramUpdate,
} from './telegram.js';
import { handleTelegramCommand } from './commands/handle-telegram-command.js';
import { type StartRwgpsLinkInput } from './rwgps-auth.js';
import { type PrepareRwgpsInput, type PrepareRwgpsResult, defaultPrepareFromRwgps } from './commands/prepare-command.js';
import type { AskRideQuestionInput } from './types.js';
import { type TtsFunction, createOpenAiTts } from './tts.js';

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
  sendVoice?: typeof sendTelegramVoice;
  tts?: TtsFunction;
  getBotIdentity?: (token: string) => Promise<TelegramBotIdentity | undefined>;
  startRwgpsLink?: (input: StartRwgpsLinkInput) => Promise<{ authorizeUrl: string; stateToken: string }>;
  prepareFromRwgps?: (input: PrepareRwgpsInput) => Promise<PrepareRwgpsResult>;
  appStateStore?: AppStateStore;
  logger?: AppLogger;
}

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

    if (
      await handleEarlyTelegramUpdate(
        normalized,
        actorId,
        appStateStore,
        logger,
        sendMessage,
        deps.botToken,
      )
    ) {
      return;
    }

    const text = getRequiredTelegramText(normalized);

    if (await handleTelegramCommand({
      text,
      actorId,
      chatId: normalized.chatId,
      timestampIso: normalized.timestampIso,
      activeRide: undefined,
      defaultRideName: deps.defaultRideName,
      botToken: deps.botToken,
      appStateStore,
      sendMessage,
      logger,
      getBotIdentity: deps.getBotIdentity,
      startRwgpsLink: deps.startRwgpsLink,
      prepareFromRwgps: deps.prepareFromRwgps ?? defaultPrepareFromRwgps,
    })) {
      return;
    }

    const user = await appStateStore.getOrCreateUser(actorId, normalized.timestampIso);

    // Resolve active ride: check expiry, auto-clear if stale
    let activeRideName = user.activeRideName;
    if (activeRideName && user.activeRideExpiresAtIso && normalized.timestampIso > user.activeRideExpiresAtIso) {
      await appStateStore.clearActiveRide(actorId, activeRideName, normalized.timestampIso);
      activeRideName = undefined;
    }

    const rideName = parseRideName(text) ?? activeRideName ?? deps.defaultRideName;

    const hasActiveRide = Boolean(activeRideName);
    const voiceMode = resolveVoiceMode(user.preferences.voiceMode, hasActiveRide);
    const tts = deps.tts ?? getDefaultTts();
    const sendVoice = deps.sendVoice ?? sendTelegramVoice;

    // Resolve position: prefer message-attached location, fall back to persisted last known (max 5 min old)
    const resolvedLat = normalized.lat ?? getFreshStoredCoord(user.lastKnownLocation, 'lat', normalized.timestampIso);
    const resolvedLon = normalized.lon ?? getFreshStoredCoord(user.lastKnownLocation, 'lon', normalized.timestampIso);

    if (!rideName && isRideUpdateIntent(text)) {
      logger.info('telegram.update.rejected_no_ride', { actorId, chatId: normalized.chatId });
      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'I have no ride currently in my context. Use /ride to get started.',
      });
      return;
    }

    if (!rideName) {
      const readOnly = deps.askReadOnlyQuestion;
      if (readOnly) {
        const answer = await readOnly({
          userId: actorId,
          text,
          lat: resolvedLat,
          lon: resolvedLon,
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
        await sendReplyWithVoice({
          botToken: deps.botToken,
          chatId: normalized.chatId,
          text: answer,
          voiceMode,
          tts,
          sendMessage,
          sendVoice,
          logger,
        });
        return;
      }

      await sendMessage(deps.botToken, {
        chatId: normalized.chatId,
        text: 'No active ride context. I can answer general questions, but route-aware guidance needs /ride.',
      });
      return;
    }

    if (!Number.isFinite(resolvedLat) || !Number.isFinite(resolvedLon)) {
      logger.info('telegram.update.no_location', { actorId, chatId: normalized.chatId, rideName });
    }

    const lat = resolvedLat;
    const lon = resolvedLon;

    const ask = deps.askRideQuestion ?? ((input: AskRideQuestionInput) => defaultAsk(input, appStateStore));
    const answer = await ask({
      userId: actorId,
      rideName,
      text,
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

    await sendReplyWithVoice({
      botToken: deps.botToken,
      chatId: normalized.chatId,
      text: answer,
      voiceMode,
      tts,
      sendMessage,
      sendVoice,
      logger,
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

type VoiceMode = 'on' | 'off' | 'both';

function resolveVoiceMode(preference: VoiceMode | undefined, hasActiveRide: boolean): VoiceMode {
  if (preference) return preference;
  return hasActiveRide ? 'both' : 'off';
}

let defaultTts: TtsFunction | undefined;

function getDefaultTts(): TtsFunction | undefined {
  if (!process.env.OPENAI_API_KEY) return undefined;
  defaultTts ??= createOpenAiTts();
  return defaultTts;
}

async function sendReplyWithVoice(opts: {
  botToken: string;
  chatId: string;
  text: string;
  voiceMode: VoiceMode;
  tts: TtsFunction | undefined;
  sendMessage: typeof sendTelegramMessage;
  sendVoice: typeof sendTelegramVoice;
  logger: AppLogger;
}): Promise<void> {
  const { botToken, chatId, text, voiceMode, tts, sendMessage: send, sendVoice: voice, logger } = opts;

  if (voiceMode === 'off' || voiceMode === 'both') {
    await send(botToken, { chatId, text });
  }

  if ((voiceMode === 'on' || voiceMode === 'both') && tts) {
    try {
      const audio = await tts(text);
      await voice(botToken, chatId, audio);
    } catch (error) {
      logger.error('voice.tts_failed', error, { chatId });
      if (voiceMode === 'on') {
        await send(botToken, { chatId, text });
      }
    }
  } else if (voiceMode === 'on' && !tts) {
    await send(botToken, { chatId, text });
  }
}

function isRideUpdateIntent(text: string): boolean {
  return /(add cue|cue|hazard|route update|recce note|note this)/i.test(text);
}

const LOCATION_MAX_AGE_MS = 5 * 60_000;

function getFreshStoredCoord(
  loc: { lat: number; lon: number; updatedAtIso: string } | undefined,
  field: 'lat' | 'lon',
  nowIso: string,
): number | undefined {
  if (!loc) return undefined;
  const ageMs = Date.parse(nowIso) - Date.parse(loc.updatedAtIso);
  return ageMs < LOCATION_MAX_AGE_MS ? loc[field] : undefined;
}

function getRequiredTelegramText(
  normalized: NonNullable<ReturnType<typeof normalizeTelegramUpdate>>,
): string {
  if (!normalized.text) {
    throw new Error('telegram text is required after early handling');
  }

  return normalized.text;
}

async function handleTextlessUpdate(
  normalized: NonNullable<ReturnType<typeof normalizeTelegramUpdate>>,
  actorId: string,
  appStateStore: AppStateStore,
  logger: AppLogger,
  sendMessage: typeof sendTelegramMessage,
  botToken: string,
): Promise<boolean> {
  if (normalized.text) {
    return false;
  }

  // Silent location updates (live location sharing) — persist and swallow
  if (Number.isFinite(normalized.lat) && Number.isFinite(normalized.lon)) {
    await appStateStore.updateLocation(actorId, normalized.lat as number, normalized.lon as number, normalized.timestampIso);
    logger.info('telegram.update.location_only', { actorId, chatId: normalized.chatId });
    return true;
  }

  logger.info('telegram.update.no_text', { actorId, chatId: normalized.chatId });
  await sendMessage(botToken, {
    chatId: normalized.chatId,
    text: 'I received your update but no text was included yet.',
  });

  return true;
}

async function handleEarlyTelegramUpdate(
  normalized: NonNullable<ReturnType<typeof normalizeTelegramUpdate>>,
  actorId: string,
  appStateStore: AppStateStore,
  logger: AppLogger,
  sendMessage: typeof sendTelegramMessage,
  botToken: string,
): Promise<boolean> {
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

  return handleTextlessUpdate(normalized, actorId, appStateStore, logger, sendMessage, botToken);
}

async function defaultAsk(input: AskRideQuestionInput, appStateStore: AppStateStore): Promise<string> {
  const hasPosition = Number.isFinite(input.lat) && Number.isFinite(input.lon);

  if (hasPosition) {
    const response = await answerRideQuestionForRideWithLiveTools({
      userId: input.userId,
      rideName: input.rideName,
      text: input.text,
      position: {
        lat: input.lat as number,
        lon: input.lon as number,
      },
      nowIso: input.nowIso,
      appStateStore,
    });
    return response.text;
  }

  const response = await answerRideQuestionWithoutPosition({
    userId: input.userId,
    rideName: input.rideName,
    text: input.text,
    nowIso: input.nowIso,
    appStateStore,
  });
  return response.text;
}
