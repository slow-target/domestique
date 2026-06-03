import { mintAppSessionToken, verifyAppSessionToken } from './session-token.js';
import type { AppStateStore } from '../app/user-store.js';
import { z } from 'zod';

export interface RwgpsBrokerConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authorizeUrl: string;
  tokenUrl: string;
  appSessionSecret: string;
  appSessionTtlSeconds?: number;
}

export interface BuildRwgpsAuthorizeUrlInput {
  clientId: string;
  redirectUri: string;
  stateToken: string;
  authorizeUrl: string;
  scope?: string;
}

export interface RwgpsTokenResponse {
  access_token: string;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  expires_in?: number;
  user?: {
    id?: number | string;
  };
}

export interface HandleRwgpsCallbackInput {
  code: string;
  stateToken: string;
  config: RwgpsBrokerConfig;
  appStateStore: AppStateStore;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export interface HandleRwgpsCallbackResult {
  userId: string;
  appSessionToken: string;
  rwgpsAccountId?: string;
}

const rwgpsProfileSchema = z.object({
  user: z.object({
    display_name: z.string().optional(),
    name: z.string().optional(),
    metric_units: z.boolean().optional(),
    time_zone: z.string().optional(),
  }).loose().optional(),
  slim_favorites: z.array(z.object({
    associated_object_type: z.string().optional(),
    accociated_object_id: z.number().optional(),
  })).optional(),
}).loose();

export function buildRwgpsAuthorizeUrl(input: BuildRwgpsAuthorizeUrlInput): string {
  const url = new URL(input.authorizeUrl);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('response_type', 'code');
  if (input.scope) {
    url.searchParams.set('scope', input.scope);
  }
  url.searchParams.set('state', input.stateToken);
  return url.toString();
}

export async function exchangeRwgpsAuthCode(
  input: {
    code: string;
    config: RwgpsBrokerConfig;
    fetchImpl?: typeof fetch;
  },
): Promise<RwgpsTokenResponse> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    redirect_uri: input.config.redirectUri,
  });

  const response = await fetchImpl(input.config.tokenUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`RWGPS token exchange failed with status ${response.status}`);
  }

  const data = (await response.json()) as Partial<RwgpsTokenResponse>;
  if (!data.access_token || typeof data.access_token !== 'string') {
    throw new Error('RWGPS token exchange returned no access_token');
  }

  return {
    access_token: data.access_token,
    refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
    scope: typeof data.scope === 'string' ? data.scope : undefined,
    token_type: typeof data.token_type === 'string' ? data.token_type : undefined,
    expires_in: typeof data.expires_in === 'number' ? data.expires_in : undefined,
    user:
      data.user && typeof data.user === 'object'
        ? {
            id:
              typeof data.user.id === 'number' || typeof data.user.id === 'string'
                ? data.user.id
                : undefined,
          }
        : undefined,
  };
}

export async function handleRwgpsOauthCallback(
  input: HandleRwgpsCallbackInput,
): Promise<HandleRwgpsCallbackResult> {
  const now = input.now ?? new Date();
  const claims = verifyAppSessionToken(input.stateToken, input.config.appSessionSecret, now);
  if (!claims) {
    throw new Error('Invalid or expired OAuth state token');
  }

  const token = await exchangeRwgpsAuthCode({
    code: input.code,
    config: input.config,
    fetchImpl: input.fetchImpl,
  });

  const rwgpsAccountId =
    typeof token.user?.id === 'number' || typeof token.user?.id === 'string'
      ? String(token.user.id)
      : undefined;

  // Fetch user profile to store preferences
  const fetchImpl = input.fetchImpl ?? fetch;

  const profileRes = await fetchImpl('https://ridewithgps.com/users/current.json', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!profileRes.ok) {
    throw new Error(
      `RWGPS profile fetch failed (${profileRes.status}) — token may be invalid. Please run /link again.`,
    );
  }
  const profileJson = await profileRes.json();
  const profile = rwgpsProfileSchema.parse(profileJson);
  const displayName = profile.user?.display_name || profile.user?.name || undefined;
  const metricUnits = profile.user?.metric_units;
  const timeZone = profile.user?.time_zone || undefined;
  const favouriteRouteIds = profile.slim_favorites
    ?.filter((f) => f.associated_object_type === 'route' && typeof f.accociated_object_id === 'number')
    .map((f) => f.accociated_object_id as number);

  await input.appStateStore.setRwgpsToken(
    claims.userId,
    {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      accountId: rwgpsAccountId,
      displayName,
      metricUnits,
      timeZone,
      favouriteRouteIds,
    },
    now.toISOString(),
  );

  const appSession = mintAppSessionToken({
    secret: input.config.appSessionSecret,
    userId: claims.userId,
    ttlSeconds: input.config.appSessionTtlSeconds,
    scope: ['app:session', 'rwgps:linked'],
    now,
  });

  return {
    userId: claims.userId,
    appSessionToken: appSession.token,
    rwgpsAccountId,
  };
}