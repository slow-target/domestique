import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import { createAppStateStoreFromEnv } from '../app/file-user-store.js';
import type { AppStateStore } from '../app/user-store.js';
import {
  completeRwgpsLink,
  startRwgpsLink,
  type CompleteRwgpsLinkInput,
  type StartRwgpsLinkInput,
} from './rwgps-auth.js';
import type {
  RwgpsCallbackApiResponse,
  RwgpsLinkStartApiRequest,
  RwgpsLinkStartApiResponse,
} from '../generated/domestique-types.js';
import { sendTelegramMessage } from './telegram.js';

export type {
  RwgpsCallbackApiResponse,
  RwgpsLinkStartApiRequest,
  RwgpsLinkStartApiResponse,
};

export interface RwgpsCallbackApiRequest {
  code: string;
  state: string;
}

export interface RwgpsLinkStartApiOptions {
  logger?: AppLogger;
  startLink?: (input: StartRwgpsLinkInput) => Promise<{ authorizeUrl: string; stateToken: string }>;
  env?: NodeJS.ProcessEnv;
  requestId?: string;
}

export interface RwgpsCallbackApiOptions {
  logger?: AppLogger;
  completeLink?: (input: CompleteRwgpsLinkInput) => Promise<RwgpsCallbackApiResponse>;
  appStateStore?: AppStateStore;
  sendMessage?: typeof sendTelegramMessage;
  env?: NodeJS.ProcessEnv;
  requestId?: string;
}

export async function handleRwgpsLinkStartApi(
  body: RwgpsLinkStartApiRequest,
  options?: RwgpsLinkStartApiOptions,
): Promise<RwgpsLinkStartApiResponse> {
  const requestId = options?.requestId;
  const logger = options?.logger ?? createConsoleLogger();

  try {
    if (!body.userId) {
      throw new Error('userId is required');
    }

    const startLink = options?.startLink ?? startRwgpsLink;
    const result = await startLink({
      userId: body.userId,
      env: options?.env,
    });

    logger.info('rwgps.oauth.start', {
      requestId,
      userId: body.userId,
    });

    return {
      authorizeUrl: result.authorizeUrl,
    };
  } catch (error) {
    logger.error('rwgps.oauth.start_failed', error, {
      requestId,
      userId: body.userId,
    });
    throw error;
  }
}

export async function handleRwgpsCallbackApi(
  query: RwgpsCallbackApiRequest,
  options?: RwgpsCallbackApiOptions,
): Promise<RwgpsCallbackApiResponse> {
  const requestId = options?.requestId;
  const logger = options?.logger ?? createConsoleLogger();

  try {
    if (!query.code || !query.state) {
      throw new Error('code and state are required');
    }

    const completeLink = options?.completeLink ?? completeRwgpsLink;
    const result = await completeLink({
      code: query.code,
      stateToken: query.state,
      env: options?.env,
    });

    logger.info('rwgps.oauth.callback', {
      requestId,
      userId: result.userId,
      rwgpsAccountId: result.rwgpsAccountId,
    });

    await notifyTelegramLinkSuccess(result.userId, {
      logger,
      requestId,
      appStateStore: options?.appStateStore,
      sendMessage: options?.sendMessage,
      env: options?.env,
    });

    return {
      userId: result.userId,
      appSessionToken: result.appSessionToken,
      rwgpsAccountId: result.rwgpsAccountId,
    };
  } catch (error) {
    logger.error('rwgps.oauth.callback_failed', error, {
      requestId,
    });
    throw error;
  }
}

async function notifyTelegramLinkSuccess(
  userId: string,
  options: {
    logger: AppLogger;
    requestId?: string;
    appStateStore?: AppStateStore;
    sendMessage?: typeof sendTelegramMessage;
    env?: NodeJS.ProcessEnv;
  },
): Promise<void> {
  const env = options.env ?? process.env;
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) {
    options.logger.info('rwgps.oauth.telegram_notify_skipped', {
      requestId: options.requestId,
      userId,
      reason: 'missing_bot_token',
    });
    return;
  }

  const appStateStore = options.appStateStore ?? (await createAppStateStoreFromEnv(env));
  const user = await appStateStore.getUser(userId);
  const chatId = user?.telegramChatIds.at(-1);
  if (!chatId) {
    options.logger.info('rwgps.oauth.telegram_notify_skipped', {
      requestId: options.requestId,
      userId,
      reason: 'missing_chat_id',
    });
    return;
  }

  const sendMessage = options.sendMessage ?? sendTelegramMessage;
  try {
    await sendMessage(botToken, {
      chatId,
      text: 'RWGPS account linked successfully. You can now run /prepare <route-id-or-url> --start <ISO> --pace <kmh>.',
    });
    options.logger.info('rwgps.oauth.telegram_notified', {
      requestId: options.requestId,
      userId,
      chatId,
    });
  } catch (error) {
    options.logger.error('rwgps.oauth.telegram_notify_failed', error, {
      requestId: options.requestId,
      userId,
      chatId,
    });
  }
}