import { answerRideQuestionForRideWithLiveTools } from '../agent/ride-agent.js';
import { normalizeTelegramUpdate, parseRideName, sendTelegramMessage, type TelegramUpdate } from './telegram.js';
import type { AskRideQuestionInput } from './types.js';

export interface TelegramWebhookDependencies {
  botToken: string;
  defaultRideName?: string;
  askRideQuestion?: (input: AskRideQuestionInput) => Promise<string>;
  sendMessage?: typeof sendTelegramMessage;
}

export async function handleTelegramWebhook(
  update: TelegramUpdate,
  deps: TelegramWebhookDependencies,
): Promise<void> {
  const normalized = normalizeTelegramUpdate(update);
  if (!normalized) {
    return;
  }

  const sendMessage = deps.sendMessage ?? sendTelegramMessage;
  const rideName = parseRideName(normalized.text) ?? deps.defaultRideName;

  if (!normalized.text) {
    await sendMessage(deps.botToken, {
      chatId: normalized.chatId,
      text: 'I received your update but no text was included yet.',
    });
    return;
  }

  if (!rideName) {
    await sendMessage(deps.botToken, {
      chatId: normalized.chatId,
      text: 'Please include a ride tag like "ride:club-100k" or configure a default ride.',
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
