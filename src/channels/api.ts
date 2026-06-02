import type { AskRideQuestionInput } from './types.js';
import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import { type AppStateStore } from '../app/user-store.js';
import { createAppStateStoreFromEnv } from '../app/file-user-store.js';
import { applyDetectedPreferenceUpdate } from './preferences.js';

export interface AskApiRequest {
  ride: string;
  text: string;
  lat: number;
  lon: number;
  nowIso?: string;
  userId?: string;
}

export interface AskApiResponse {
  answer: string;
}

export interface AskApiOptions {
  appStateStore?: AppStateStore;
  logger?: AppLogger;
  requestId?: string;
}

export async function handleAskApi(
  body: AskApiRequest,
  askRideQuestion: (input: AskRideQuestionInput) => Promise<string>,
  options?: AskApiOptions,
): Promise<AskApiResponse> {
  const requestId = options?.requestId;
  const logger = options?.logger ?? createConsoleLogger();
  try {
    if (!body.ride || !body.text) {
      throw new Error('ride and text are required');
    }

    if (!Number.isFinite(body.lat) || !Number.isFinite(body.lon)) {
      throw new TypeError('lat and lon must be finite numbers');
    }

    const appStateStore = options?.appStateStore ?? (await createAppStateStoreFromEnv());

    logger.info('api.ask.received', {
      requestId,
      userId: body.userId,
      ride: body.ride,
      text: body.text,
    });

    await appStateStore.recordUtterance({
      actorId: body.userId ?? body.ride,
      channel: 'api',
      direction: 'inbound',
      text: body.text,
      rideName: body.ride,
      timestampIso: body.nowIso ?? new Date().toISOString(),
    });

    if (body.userId) {
      const preferenceUpdate = await applyDetectedPreferenceUpdate(
        appStateStore,
        body.userId,
        body.text,
        body.nowIso ?? new Date().toISOString(),
      );
      if (preferenceUpdate) {
        logger.info('api.preference.updated', {
          requestId,
          userId: body.userId,
          responseStyle: preferenceUpdate.responseStyle,
          hasInstructionNote: Boolean(preferenceUpdate.instructionNote),
        });
      }
    }

    const answer = await askRideQuestion({
      userId: body.userId,
      rideName: body.ride,
      text: body.text,
      lat: body.lat,
      lon: body.lon,
      nowIso: body.nowIso,
    });

    await appStateStore.recordUtterance({
      actorId: body.userId ?? body.ride,
      channel: 'api',
      direction: 'outbound',
      text: answer,
      rideName: body.ride,
      timestampIso: body.nowIso ?? new Date().toISOString(),
    });

    return { answer };
  } catch (error) {
    logger.error('api.ask.failed', error, {
      requestId,
      userId: body.userId,
      ride: body.ride,
    });
    throw error;
  }
}
