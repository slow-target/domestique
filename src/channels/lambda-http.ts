import {
  handleHttpRouter,
  type HttpRouterDependencies,
  type HttpRouterResponse,
} from './http-router.js';
import { askAgent } from '../agent/agent.js';

export interface ApiGatewayHttpEvent {
  rawPath?: string;
  path?: string;
  httpMethod?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  headers?: Record<string, string | undefined> | null;
  multiValueHeaders?: Record<string, string[] | undefined> | null;
  queryStringParameters?: Record<string, string | undefined> | null;
  multiValueQueryStringParameters?: Record<string, string[] | undefined> | null;
  requestContext?: {
    stage?: string;
    path?: string;
    requestId?: string;
    authorizer?: {
      principalId?: string;
      jwt?: {
        claims?: Record<string, string | undefined>;
      };
      claims?: Record<string, string | undefined>;
    };
    http?: {
      method?: string;
      path?: string;
    };
  };
}

export interface ApiGatewayHttpResult {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

export function createLambdaHttpHandler(deps: HttpRouterDependencies) {
  return async function lambdaHttpHandler(
    event: ApiGatewayHttpEvent,
  ): Promise<ApiGatewayHttpResult> {
    const path = normalizePath(event);
    const method = (event.requestContext?.http?.method ?? event.httpMethod ?? 'GET').toUpperCase();
    const body = withAuthorizerUserId(path, parseBody(event), extractAuthorizerUserId(event));
    const query = normalizeQuery(event);
    const headers = normalizeHeaders(event);

    const response = await handleHttpRouter(
      {
        method,
        path,
        body,
        query,
        headers,
      },
      deps,
    );

    return toApiGatewayResult(response);
  };
}

export function createLambdaHttpHandlerFromEnv(
  overrides: Omit<HttpRouterDependencies, 'botToken'> = {},
) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    throw new Error('TELEGRAM_BOT_TOKEN is required to create lambda HTTP handler');
  }

  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const sessionSecret = process.env.APP_SESSION_SECRET;

  return createLambdaHttpHandler({
    botToken,
    webhookSecret,
    sessionSecret,
    askReadOnlyQuestion: async (input) => {
      const response = await askAgent(input.text, {
        systemPrompt: 'You are Spoke, a cycling companion bot. Answer the user\'s question helpfully and concisely. You have no active ride context, so give general cycling advice.',
      });
      return response.text;
    },
    ...overrides,
  });
}

function parseBody(event: ApiGatewayHttpEvent): unknown {
  if (!event.body) {
    return undefined;
  }

  if (event.isBase64Encoded) {
    return Buffer.from(event.body, 'base64').toString('utf8');
  }

  return event.body;
}

function normalizePath(event: ApiGatewayHttpEvent): string {
  const rawPath =
    event.rawPath ??
    event.path ??
    event.requestContext?.path ??
    event.requestContext?.http?.path ??
    event.requestContext?.stage ??
    '/';
  const stage = event.requestContext?.stage;

  if (!stage) {
    return rawPath;
  }

  const stagePrefix = `/${stage}`;
  if (rawPath === stagePrefix) {
    return '/';
  }

  if (rawPath.startsWith(`${stagePrefix}/`)) {
    return rawPath.slice(stagePrefix.length);
  }

  return rawPath;
}

function toApiGatewayResult(response: HttpRouterResponse): ApiGatewayHttpResult {
  return {
    statusCode: response.statusCode,
    headers: response.headers,
    body: response.body,
  };
}

function extractAuthorizerUserId(event: ApiGatewayHttpEvent): string | undefined {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const legacyClaims = event.requestContext?.authorizer?.claims;
  const principalId = event.requestContext?.authorizer?.principalId;
  return (
    claims?.sub ??
    claims?.username ??
    legacyClaims?.sub ??
    legacyClaims?.username ??
    principalId
  );
}

function withAuthorizerUserId(path: string, body: unknown, userId: string | undefined): unknown {
  if (!userId) {
    return body;
  }

  if (path !== '/ask' && path !== '/rwgps/link/start') {
    return body;
  }

  const parsed = parseRequestObject(body);
  if (!parsed) {
    return body;
  }

  if (typeof parsed.userId !== 'string' || parsed.userId.length === 0) {
    return {
      ...parsed,
      userId,
    };
  }

  return parsed;
}

function parseRequestObject(body: unknown): Record<string, unknown> | undefined {
  if (!body) {
    return undefined;
  }

  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (isRecord(parsed)) {
        return parsed;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  return isRecord(body) ? body : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeHeaders(event: ApiGatewayHttpEvent): Record<string, string | undefined> | undefined {
  const sourceHeaders = event.headers ?? {};
  const sourceMultiValueHeaders = event.multiValueHeaders ?? {};
  const normalized: Record<string, string | undefined> = {};

  for (const [key, value] of Object.entries(sourceMultiValueHeaders)) {
    normalized[key.toLowerCase()] = value?.[0];
  }

  for (const [key, value] of Object.entries(sourceHeaders)) {
    normalized[key.toLowerCase()] = value;
  }

  if (!normalized['x-request-id'] && event.requestContext?.requestId) {
    normalized['x-request-id'] = event.requestContext.requestId;
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function normalizeQuery(
  event: ApiGatewayHttpEvent,
): Record<string, string | undefined> | undefined {
  const sourceQuery = event.queryStringParameters ?? {};
  const sourceMultiValueQuery = event.multiValueQueryStringParameters ?? {};
  const normalized: Record<string, string | undefined> = {};

  for (const [key, value] of Object.entries(sourceMultiValueQuery)) {
    normalized[key] = value?.[0];
  }

  for (const [key, value] of Object.entries(sourceQuery)) {
    normalized[key] = value;
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}