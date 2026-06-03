/**
 * API Gateway Lambda authorizer for Telegram webhook requests.
 *
 * Validates the X-Telegram-Bot-Api-Secret-Token header against the
 * TELEGRAM_WEBHOOK_SECRET environment variable. Denies all requests
 * to webhook paths that don't carry the correct secret.
 *
 * Non-webhook paths are allowed through unconditionally (they don't
 * carry secrets and are either public or rely on other auth).
 */

export interface AuthorizerEvent {
  type?: string;
  routeArn?: string;
  routeKey?: string;
  rawPath?: string;
  headers?: Record<string, string>;
  requestContext?: {
    http?: {
      method?: string;
      path?: string;
    };
    stage?: string;
  };
}

export interface AuthorizerResult {
  isAuthorized: boolean;
}

const TELEGRAM_WEBHOOK_PATHS = new Set([
  '/telegram/webhook',
  '/telegram/domestique/webhook',
]);

export function createLambdaAuthorizer() {
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

  return async function lambdaAuthorizer(
    event: AuthorizerEvent,
  ): Promise<AuthorizerResult> {
    const path = extractPath(event);

    // Only enforce secret on webhook paths
    if (!isTelegramWebhookPath(path)) {
      return { isAuthorized: true };
    }

    if (!webhookSecret) {
      // Misconfiguration — deny if secret not set
      return { isAuthorized: false };
    }

    const provided = getHeader(event.headers, 'x-telegram-bot-api-secret-token');
    if (!provided || provided !== webhookSecret) {
      return { isAuthorized: false };
    }

    return { isAuthorized: true };
  };
}

function isTelegramWebhookPath(path: string): boolean {
  return TELEGRAM_WEBHOOK_PATHS.has(path);
}

function extractPath(event: AuthorizerEvent): string {
  const rawPath = event.rawPath ?? event.requestContext?.http?.path ?? '/';
  const stage = event.requestContext?.stage;

  if (!stage || stage === '$default') {
    return rawPath;
  }

  const stagePrefix = `/${stage}`;
  if (rawPath.startsWith(`${stagePrefix}/`)) {
    return rawPath.slice(stagePrefix.length);
  }
  if (rawPath === stagePrefix) {
    return '/';
  }

  return rawPath;
}

function getHeader(
  headers: Record<string, string> | undefined,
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

// Lambda entrypoint
export const handler = createLambdaAuthorizer();
