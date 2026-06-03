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

interface RwgpsRoute {
  id: number;
  name: string;
}

interface RwgpsUserRoutesResponse {
  results: Array<{ id: number; name?: string }>;
  results_count: number;
}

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

    const appStateStore = options?.appStateStore ?? (await createAppStateStoreFromEnv(options?.env));
    const completeLink = options?.completeLink ?? completeRwgpsLink;
    const result = await completeLink(
      {
        code: query.code,
        stateToken: query.state,
        env: options?.env,
      },
      { appStateStore }
    );


    logger.info('rwgps.oauth.callback', {
      requestId,
      userId: result.userId,
      rwgpsAccountId: result.rwgpsAccountId,
    });

    await notifyTelegramLinkSuccess(result.userId, {
      logger,
      requestId,
      appStateStore,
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
    const accessToken = user?.rwgps.accessToken;
    let routesList = '';
    let recentRoutesCount = 0;
    let routeVerificationFailed = false;

    if (accessToken) {
      try {
        const routes = await fetchRwgpsUserRoutes(accessToken);
        const recentRoutes = routes.slice(0, 5);
        recentRoutesCount = recentRoutes.length;
        if (recentRoutes.length > 0) {
          routesList =
            '\n\nYour recent routes:\n' +
            recentRoutes
              .map((r) => `  • ${r.name} (ID: ${r.id})`)
              .join('\n');
        }
      } catch (routeError) {
        options.logger.error('rwgps.oauth.fetch_routes_failed', routeError, {
          requestId: options.requestId,
          userId,
        });
        routeVerificationFailed = true;
      }
    } else {
      routeVerificationFailed = true;
    }

    const text = routeVerificationFailed
      ? 'RWGPS callback completed, but route access verification failed. Please run /link again and complete authorization right away, then retry /prepare.'
      : 'RWGPS account linked successfully. You can now run /prepare <route-id-or-url> --start <ISO> --pace <kmh>.' +
        routesList;

    await sendMessage(botToken, {
      chatId,
      text,
    });
    options.logger.info('rwgps.oauth.telegram_notified', {
      requestId: options.requestId,
      userId,
      chatId,
      routesCount: recentRoutesCount,
      routeVerificationFailed,
    });
  } catch (error) {
    options.logger.error('rwgps.oauth.telegram_notify_failed', error, {
      requestId: options.requestId,
      userId,
      chatId,
    });
  }
}

async function fetchRwgpsUserRoutes(accessToken: string): Promise<RwgpsRoute[]> {
  // First get total count, then fetch latest 5
  const countRes = await fetch('https://ridewithgps.com/users/current.json', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!countRes.ok) {
    throw new Error(`RWGPS user API error: ${countRes.status} ${countRes.statusText}`);
  }
  const userData = (await countRes.json()) as { user?: { id?: number } };
  const userId = userData.user?.id;
  if (!userId) {
    throw new Error('RWGPS user API did not return user ID');
  }

  const listRes = await fetch(
    `https://ridewithgps.com/users/${userId}/routes.json?offset=0&limit=5`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!listRes.ok) {
    throw new Error(`RWGPS routes API error: ${listRes.status} ${listRes.statusText}`);
  }

  const data = (await listRes.json()) as Partial<RwgpsUserRoutesResponse>;
  return (data.results ?? []).map((r) => ({
    id: r.id,
    name: r.name || `Route ${r.id}`,
  }));
}