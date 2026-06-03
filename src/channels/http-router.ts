import { answerRideQuestionForRideWithLiveTools } from '../agent/ride-agent.js';
import { getAppStatus } from '../app/app-info.js';
import { verifyAppSessionToken } from '../auth/session-token.js';
import { handleAskApi, type AskApiRequest } from './api.js';
import { handleRwgpsCallbackApi, handleRwgpsLinkStartApi } from './rwgps-api.js';
import type { TelegramUpdate } from './telegram.js';
import { handleTelegramWebhook, type TelegramWebhookDependencies } from './webhook.js';
import { operations } from '../generated/domestique-zod.js';

const appStatusSchema = operations.getHealth.responses[200].content['application/json'];
const aboutSchema = operations.getAbout.responses[200].content['application/json'];
const askRequestSchema = operations.postAsk.requestBody.content['application/json'];
const askResponseSchema = operations.postAsk.responses[200].content['application/json'];
const webhookRequestSchema = operations.postTelegramWebhook.requestBody.content['application/json'];
const okResponseSchema = operations.postTelegramWebhook.responses[200].content['application/json'];
const rwgpsStartRequestSchema = operations.postRwgpsLinkStart.requestBody.content['application/json'];
const rwgpsStartResponseSchema = operations.postRwgpsLinkStart.responses[200].content['application/json'];
const rwgpsCallbackQuerySchema = operations.getRwgpsCallback.parameters.query;
const rwgpsCallbackResponseSchema = operations.getRwgpsCallback.responses[200].content['application/json'];

export interface HttpRouterRequest {
  method: string;
  path: string;
  body?: unknown;
  query?: Record<string, string | undefined>;
  headers?: Record<string, string | undefined>;
}

export interface HttpRouterResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

export interface HttpRouterDependencies {
  botToken: string;
  webhookSecret?: string;
  sessionSecret?: string;
  askRideQuestion?: TelegramWebhookDependencies['askRideQuestion'];
  askReadOnlyQuestion?: TelegramWebhookDependencies['askReadOnlyQuestion'];
  sendMessage?: TelegramWebhookDependencies['sendMessage'];
  startRwgpsLinkApi?: typeof handleRwgpsLinkStartApi;
  completeRwgpsCallbackApi?: typeof handleRwgpsCallbackApi;
}

const JSON_HEADERS = {
  'content-type': 'application/json',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,HEAD,POST,OPTIONS',
  'access-control-allow-headers': 'content-type,authorization,x-correlation-id,x-request-id',
};

const TELEGRAM_WEBHOOK_PATHS = new Set(['/telegram/webhook', '/telegram/domestique/webhook']);

export async function handleHttpRouter(
  request: HttpRouterRequest,
  deps: HttpRouterDependencies,
): Promise<HttpRouterResponse> {
  const responseHeaders = buildResponseHeaders(request.headers);
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: responseHeaders,
      body: '',
    };
  }

  const allowedMethods = getAllowedMethodsForPath(request.path);
  if (allowedMethods && !allowedMethods.includes(method)) {
    return {
      statusCode: 405,
      headers: {
        ...responseHeaders,
        allow: [...allowedMethods, 'OPTIONS'].join(','),
      },
      body: JSON.stringify({ error: 'method not allowed' }),
    };
  }

  try {
    const routedResponse = await routeKnownRequest(request, method, deps, responseHeaders);
    if (routedResponse) {
      return routedResponse;
    }

    return {
      statusCode: 404,
      headers: responseHeaders,
      body: JSON.stringify({ error: 'not found' }),
    };
  } catch (error) {
    return {
      statusCode: 400,
      headers: responseHeaders,
      body: JSON.stringify({
        error: error instanceof Error ? error.message : 'request failed',
      }),
    };
  }
}

async function defaultAskRideQuestion(input: {
  userId?: string;
  rideName: string;
  text: string;
  lat: number;
  lon: number;
  nowIso?: string;
}): Promise<string> {
  const response = await answerRideQuestionForRideWithLiveTools({
    userId: input.userId,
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

function parseJsonBody<T>(value: unknown): T {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      throw new Error('invalid json body');
    }
  }

  return value as T;
}

function parseJsonBodyWithSchema<T>(
  value: unknown,
  schema: { parse: (input: unknown) => T },
): T {
  const parsedBody = parseJsonBody<unknown>(value);
  return schema.parse(parsedBody);
}

function parseWithSchema<T>(
  value: unknown,
  schema: { parse: (input: unknown) => T },
): T {
  return schema.parse(value);
}

function ok(payload: unknown, headers: Record<string, string>): HttpRouterResponse {
  return {
    statusCode: 200,
    headers,
    body: JSON.stringify(payload),
  };
}

function okWithSchema<T>(
  payload: unknown,
  schema: { parse: (input: unknown) => T },
  headers: Record<string, string>,
): HttpRouterResponse {
  return ok(parseWithSchema(payload, schema), headers);
}

function buildResponseHeaders(
  headers: Record<string, string | undefined> | undefined,
): Record<string, string> {
  const requestId = getHeaderValue(headers, 'x-correlation-id') ?? getHeaderValue(headers, 'x-request-id');
  if (!requestId) {
    return JSON_HEADERS;
  }

  return {
    ...JSON_HEADERS,
    'x-request-id': requestId,
  };
}

function getHeaderValue(
  headers: Record<string, string | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }

  const lowerName = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerName) {
      return value;
    }
  }

  return undefined;
}

function getAllowedMethodsForPath(path: string): string[] | undefined {
  switch (path) {
    case '/health':
      return ['GET', 'HEAD'];
    case '/about':
      return ['GET'];
    case '/ask':
    case '/rwgps/link/start':
      return ['POST'];
    case '/rwgps/callback':
      return ['GET'];
    default:
      return TELEGRAM_WEBHOOK_PATHS.has(path) ? ['POST'] : undefined;
  }
}

interface RouteContext {
  request: HttpRouterRequest;
  method: string;
  deps: HttpRouterDependencies;
  responseHeaders: Record<string, string>;
  requestId: string | undefined;
}

async function routeKnownRequest(
  request: HttpRouterRequest,
  method: string,
  deps: HttpRouterDependencies,
  responseHeaders: Record<string, string>,
): Promise<HttpRouterResponse | undefined> {
  const requestId =
    getHeaderValue(request.headers, 'x-correlation-id') ??
    getHeaderValue(request.headers, 'x-request-id');

  const ctx: RouteContext = { request, method, deps, responseHeaders, requestId };

  if (method === 'GET' && request.path === '/health') {
    return okWithSchema(getAppStatus(), appStatusSchema, responseHeaders);
  }
  if (method === 'GET' && request.path === '/about') {
    return okWithSchema(getAppStatus(), aboutSchema, responseHeaders);
  }
  if (method === 'HEAD' && request.path === '/health') {
    return { statusCode: 200, headers: responseHeaders, body: '' };
  }
  if (method === 'POST' && request.path === '/ask') {
    return routeAsk(ctx);
  }
  if (method === 'POST' && TELEGRAM_WEBHOOK_PATHS.has(request.path)) {
    return routeTelegramWebhook(ctx);
  }
  if (method === 'POST' && request.path === '/rwgps/link/start') {
    return routeRwgpsLinkStart(ctx);
  }
  if (method === 'GET' && request.path === '/rwgps/callback') {
    return routeRwgpsCallback(ctx);
  }
  return undefined;
}

async function routeAsk(ctx: RouteContext): Promise<HttpRouterResponse> {
  const authError = verifyBearerAuth(ctx.request.headers, ctx.deps.sessionSecret, ctx.responseHeaders);
  if (authError) return authError;
  const body = parseJsonBodyWithSchema<AskApiRequest>(ctx.request.body, askRequestSchema);
  const result = await handleAskApi(
    body,
    ctx.deps.askRideQuestion ?? defaultAskRideQuestion,
    { requestId: ctx.requestId },
  );
  return okWithSchema(result, askResponseSchema, ctx.responseHeaders);
}

async function routeTelegramWebhook(ctx: RouteContext): Promise<HttpRouterResponse> {
  if (ctx.deps.webhookSecret) {
    const provided = getHeaderValue(ctx.request.headers, 'x-telegram-bot-api-secret-token');
    if (provided !== ctx.deps.webhookSecret) {
      return { statusCode: 401, headers: ctx.responseHeaders, body: JSON.stringify({ error: 'unauthorized' }) };
    }
  }
  const update = parseJsonBodyWithSchema(ctx.request.body, webhookRequestSchema) as unknown as TelegramUpdate;
  await handleTelegramWebhook(update, {
    botToken: ctx.deps.botToken,
    askRideQuestion: ctx.deps.askRideQuestion,
    askReadOnlyQuestion: ctx.deps.askReadOnlyQuestion,
    sendMessage: ctx.deps.sendMessage,
  });
  return okWithSchema({ ok: true }, okResponseSchema, ctx.responseHeaders);
}

async function routeRwgpsLinkStart(ctx: RouteContext): Promise<HttpRouterResponse> {
  const authError = verifyBearerAuth(ctx.request.headers, ctx.deps.sessionSecret, ctx.responseHeaders);
  if (authError) return authError;
  const body = parseJsonBodyWithSchema<{ userId: string }>(ctx.request.body, rwgpsStartRequestSchema);
  const startRwgpsLinkApi = ctx.deps.startRwgpsLinkApi ?? handleRwgpsLinkStartApi;
  const result = await startRwgpsLinkApi(
    { userId: body.userId },
    { requestId: ctx.requestId },
  );
  return okWithSchema(result, rwgpsStartResponseSchema, ctx.responseHeaders);
}

async function routeRwgpsCallback(ctx: RouteContext): Promise<HttpRouterResponse> {
  const query = parseWithSchema(
    { code: ctx.request.query?.code, state: ctx.request.query?.state },
    rwgpsCallbackQuerySchema,
  );
  const completeRwgpsCallbackApi = ctx.deps.completeRwgpsCallbackApi ?? handleRwgpsCallbackApi;
  const result = await completeRwgpsCallbackApi(
    { code: query.code, state: query.state },
    { requestId: ctx.requestId },
  );
  return okWithSchema(result, rwgpsCallbackResponseSchema, ctx.responseHeaders);
}

function verifyBearerAuth(
  headers: Record<string, string | undefined> | undefined,
  sessionSecret: string | undefined,
  responseHeaders: Record<string, string>,
): HttpRouterResponse | undefined {
  if (!sessionSecret) {
    return { statusCode: 500, headers: responseHeaders, body: JSON.stringify({ error: 'auth not configured' }) };
  }
  const authHeader = getHeaderValue(headers, 'authorization');
  if (!authHeader) {
    return { statusCode: 401, headers: responseHeaders, body: JSON.stringify({ error: 'missing authorization' }) };
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const token = match?.[1];
  if (!token) {
    return { statusCode: 401, headers: responseHeaders, body: JSON.stringify({ error: 'invalid authorization' }) };
  }
  const claims = verifyAppSessionToken(token, sessionSecret);
  if (!claims) {
    return { statusCode: 401, headers: responseHeaders, body: JSON.stringify({ error: 'invalid or expired token' }) };
  }
  return undefined;
}