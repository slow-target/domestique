import {
  handleHttpRouter,
  type HttpRouterDependencies,
  type HttpRouterResponse,
} from './http-router.js';

export interface ApiGatewayHttpEvent {
  rawPath?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  queryStringParameters?: Record<string, string | undefined> | null;
  requestContext?: {
    stage?: string;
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
    const method = (event.requestContext?.http?.method ?? 'GET').toUpperCase();
    const body = parseBody(event);
    const query = event.queryStringParameters ?? undefined;

    const response = await handleHttpRouter(
      {
        method,
        path,
        body,
        query,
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

  return createLambdaHttpHandler({
    botToken,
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
    event.rawPath ?? event.requestContext?.http?.path ?? event.requestContext?.stage ?? '/';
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