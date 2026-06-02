import { createConsoleLogger, type AppLogger } from '../observability/logger.js';
import {
  completeRwgpsLink,
  startRwgpsLink,
  type CompleteRwgpsLinkInput,
  type StartRwgpsLinkInput,
} from './rwgps-auth.js';

export interface RwgpsLinkStartApiRequest {
  userId: string;
}

export interface RwgpsLinkStartApiResponse {
  authorizeUrl: string;
}

export interface RwgpsCallbackApiRequest {
  code: string;
  state: string;
}

export interface RwgpsCallbackApiResponse {
  userId: string;
  appSessionToken: string;
  rwgpsAccountId?: string;
}

export async function handleRwgpsLinkStartApi(
  body: RwgpsLinkStartApiRequest,
  options?: {
    logger?: AppLogger;
    startLink?: (input: StartRwgpsLinkInput) => Promise<{ authorizeUrl: string; stateToken: string }>;
    env?: NodeJS.ProcessEnv;
  },
): Promise<RwgpsLinkStartApiResponse> {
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

    logger.info('rwgps.oauth.start', { userId: body.userId });

    return {
      authorizeUrl: result.authorizeUrl,
    };
  } catch (error) {
    logger.error('rwgps.oauth.start_failed', error, { userId: body.userId });
    throw error;
  }
}

export async function handleRwgpsCallbackApi(
  query: RwgpsCallbackApiRequest,
  options?: {
    logger?: AppLogger;
    completeLink?: (input: CompleteRwgpsLinkInput) => Promise<RwgpsCallbackApiResponse>;
    env?: NodeJS.ProcessEnv;
  },
): Promise<RwgpsCallbackApiResponse> {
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
      userId: result.userId,
      rwgpsAccountId: result.rwgpsAccountId,
    });

    return {
      userId: result.userId,
      appSessionToken: result.appSessionToken,
      rwgpsAccountId: result.rwgpsAccountId,
    };
  } catch (error) {
    logger.error('rwgps.oauth.callback_failed', error);
    throw error;
  }
}