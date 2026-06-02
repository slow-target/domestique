import { answerRideQuestionForRideWithLiveTools } from '../agent/ride-agent.js';
import { handleAskApi, type AskApiRequest } from './api.js';
import { handleRwgpsCallbackApi, handleRwgpsLinkStartApi } from './rwgps-api.js';
import type { TelegramUpdate } from './telegram.js';
import { handleTelegramWebhook, type TelegramWebhookDependencies } from './webhook.js';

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

function ok(payload: unknown, headers: Record<string, string>): HttpRouterResponse {
  return {
    statusCode: 200,
    headers,
    body: JSON.stringify(payload),
  };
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
    case '/ask':
    case '/rwgps/link/start':
      return ['POST'];
    case '/rwgps/callback':
      return ['GET'];
    default:
      return TELEGRAM_WEBHOOK_PATHS.has(path) ? ['POST'] : undefined;
  }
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

  if (method === 'GET' && request.path === '/health') {
    return ok(
      {
        ok: true,
        service: 'domestique',
      },
      responseHeaders,
    );
  }

  if (method === 'HEAD' && request.path === '/health') {
    return {
      statusCode: 200,
      headers: responseHeaders,
      body: '',
    };
  }

  if (method === 'POST' && request.path === '/ask') {
    const body = parseJsonBody<AskApiRequest>(request.body);
    const result = await handleAskApi(
      body,
      deps.askRideQuestion ?? defaultAskRideQuestion,
      {
        requestId,
      },
    );
    return ok(result, responseHeaders);
  }

  if (method === 'POST' && TELEGRAM_WEBHOOK_PATHS.has(request.path)) {
    const update = parseJsonBody<TelegramUpdate>(request.body);
    await handleTelegramWebhook(update, {
      botToken: deps.botToken,
      askRideQuestion: deps.askRideQuestion,
      askReadOnlyQuestion: deps.askReadOnlyQuestion,
      sendMessage: deps.sendMessage,
    });
    return ok({ ok: true }, responseHeaders);
  }

  if (method === 'POST' && request.path === '/rwgps/link/start') {
    const body = parseJsonBody<{ userId: string }>(request.body);
    const startRwgpsLinkApi = deps.startRwgpsLinkApi ?? handleRwgpsLinkStartApi;
    const result = await startRwgpsLinkApi(
      {
        userId: body.userId,
      },
      {
        requestId,
      },
    );
    return ok(result, responseHeaders);
  }

  if (method === 'GET' && request.path === '/rwgps/callback') {
    const code = request.query?.code;
    const state = request.query?.state;
    const completeRwgpsCallbackApi =
      deps.completeRwgpsCallbackApi ?? handleRwgpsCallbackApi;
    const result = await completeRwgpsCallbackApi(
      {
        code: code ?? '',
        state: state ?? '',
      },
      {
        requestId,
      },
    );
    return ok(result, responseHeaders);
  }

  return undefined;
}