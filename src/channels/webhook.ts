import { answerRideQuestionForRideWithLiveTools } from '../agent/ride-agent.js';
import {
  handleRideCommand,
  InMemoryRideSessionStore,
  type RideCommandDependencies,
} from './ride-session.js';
import { normalizeTelegramUpdate, parseRideName, sendTelegramMessage, type TelegramUpdate } from './telegram.js';
import type { AskRideQuestionInput } from './types.js';

export interface TelegramWebhookDependencies {
  botToken: string;
  defaultRideName?: string;
  askRideQuestion?: (input: AskRideQuestionInput) => Promise<string>;
  askReadOnlyQuestion?: (input: {
    text: string;
    lat?: number;
    lon?: number;
    nowIso?: string;
  }) => Promise<string>;
  sendMessage?: typeof sendTelegramMessage;
  rideCommands?: RideCommandDependencies;
}

const defaultSessionStore = new InMemoryRideSessionStore();

export async function handleTelegramWebhook(
  update: TelegramUpdate,
  deps: TelegramWebhookDependencies,
): Promise<void> {
  const normalized = normalizeTelegramUpdate(update);
  if (!normalized) {
    return;
  }

  const sendMessage = deps.sendMessage ?? sendTelegramMessage;

  if (!normalized.text) {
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
    normalized.chatId,
    normalized.text,
    normalized.timestampIso,
    rideCommandDeps,
  );
  if (rideCommand.handled) {
    await sendMessage(deps.botToken, {
      chatId: normalized.chatId,
      text: rideCommand.replyText ?? 'Done.',
    });
    return;
  }

  const activeRide = rideCommandDeps.sessionStore?.get(normalized.chatId, normalized.timestampIso);
  const rideName = parseRideName(normalized.text) ?? activeRide?.rideName ?? deps.defaultRideName;

  if (!rideName && isRideUpdateIntent(normalized.text)) {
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
        text: normalized.text,
        lat: normalized.lat,
        lon: normalized.lon,
        nowIso: normalized.timestampIso,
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
    rideName,
    text: normalized.text,
    lat,
    lon,
    nowIso: normalized.timestampIso,
  });

  await sendMessage(deps.botToken, {
    chatId: normalized.chatId,
    text: answer,
  });
}

function isRideUpdateIntent(text: string): boolean {
  return /(add cue|cue|hazard|route update|recce note|note this)/i.test(text);
}

async function defaultAsk(input: AskRideQuestionInput): Promise<string> {
  const response = await answerRideQuestionForRideWithLiveTools({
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
