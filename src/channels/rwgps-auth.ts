import { createAppStateStoreFromEnv } from '../app/file-user-store.js';
import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import {
  buildRwgpsAuthorizeUrl,
  handleRwgpsOauthCallback,
  type HandleRwgpsCallbackResult,
  type RwgpsBrokerConfig,
} from '../auth/rwgps-broker.js';
import { mintAppSessionToken } from '../auth/session-token.js';
import type { AppStateStore } from '../app/user-store.js';

export interface StartRwgpsLinkInput {
  userId: string;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}

export interface StartRwgpsLinkResult {
  authorizeUrl: string;
  stateToken: string;
}

export interface CompleteRwgpsLinkInput {
  code: string;
  stateToken: string;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}

export async function startRwgpsLink(
  input: StartRwgpsLinkInput,
): Promise<StartRwgpsLinkResult> {
  const config = loadRwgpsBrokerConfigFromEnv(input.env);
  const now = input.now ?? new Date();

  const state = mintAppSessionToken({
    secret: config.appSessionSecret,
    userId: input.userId,
    scope: ['oauth:state', 'rwgps:link'],
    ttlSeconds: 600,
    now,
  });

  const authorizeUrl = buildRwgpsAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    stateToken: state.token,
    authorizeUrl: config.authorizeUrl,
  });

  return {
    authorizeUrl,
    stateToken: state.token,
  };
}

export async function completeRwgpsLink(
  input: CompleteRwgpsLinkInput,
  options?: {
    logger?: AppLogger;
    fetchImpl?: typeof fetch;
    appStateStore?: AppStateStore;
  },
): Promise<HandleRwgpsCallbackResult> {
  const logger = options?.logger ?? createConsoleLogger();
  const config = loadRwgpsBrokerConfigFromEnv(input.env);
  const appStateStore = options?.appStateStore ?? (await createAppStateStoreFromEnv(input.env));

  try {
    const result = await handleRwgpsOauthCallback({
      code: input.code,
      stateToken: input.stateToken,
      config,
      appStateStore,
      fetchImpl: options?.fetchImpl,
      now: input.now,
    });

    logger.info('rwgps.oauth.linked', {
      userId: result.userId,
      rwgpsAccountId: result.rwgpsAccountId,
    });

    return result;
  } catch (error) {
    logger.error('rwgps.oauth.callback_failed', error);
    throw error;
  }
}

export function loadRwgpsBrokerConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): RwgpsBrokerConfig {
  const clientId = env.RWGPS_CLIENT_ID;
  const clientSecret = env.RWGPS_CLIENT_SECRET;
  const redirectUri = env.RWGPS_REDIRECT_URI;
  const authorizeUrl = env.RWGPS_AUTHORIZE_URL;
  const tokenUrl = env.RWGPS_TOKEN_URL;
  const appSessionSecret = env.APP_SESSION_SECRET;

  if (!clientId || !clientSecret || !redirectUri || !authorizeUrl || !tokenUrl || !appSessionSecret) {
    throw new Error(
      'RWGPS broker config missing required env vars: RWGPS_CLIENT_ID, RWGPS_CLIENT_SECRET, RWGPS_REDIRECT_URI, RWGPS_AUTHORIZE_URL, RWGPS_TOKEN_URL, APP_SESSION_SECRET',
    );
  }

  return {
    clientId,
    clientSecret,
    redirectUri,
    authorizeUrl,
    tokenUrl,
    appSessionSecret,
  };
}