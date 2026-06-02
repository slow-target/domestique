import { createAppStateStoreFromEnv } from '../app/file-user-store.js';
import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import {
  buildRwgpsAuthorizeUrl,
  handleRwgpsOauthCallback,
  type HandleRwgpsCallbackResult,
  type RwgpsBrokerConfig,
} from '../auth/rwgps-broker.js';
import { mintAppSessionToken } from '../auth/session-token.js';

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
    scope: 'read',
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
  },
): Promise<HandleRwgpsCallbackResult> {
  const logger = options?.logger ?? createConsoleLogger();
  const config = loadRwgpsBrokerConfigFromEnv(input.env);
  const appStateStore = await createAppStateStoreFromEnv(input.env);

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
  const appSessionSecret = env.APP_SESSION_SECRET;

  if (!clientId || !clientSecret || !redirectUri || !appSessionSecret) {
    throw new Error(
      'RWGPS broker config missing required env vars: RWGPS_CLIENT_ID, RWGPS_CLIENT_SECRET, RWGPS_REDIRECT_URI, APP_SESSION_SECRET',
    );
  }

  return {
    clientId,
    clientSecret,
    redirectUri,
    appSessionSecret,
    authorizeUrl: env.RWGPS_AUTHORIZE_URL,
    tokenUrl: env.RWGPS_TOKEN_URL,
  };
}