export interface AppLogger {
  info(event: string, fields?: Record<string, unknown>): void;
  error(event: string, error: unknown, fields?: Record<string, unknown>): void;
}

const REDACTED_KEYS = new Set([
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'authorization',
  'secret',
  'clientSecret',
]);

export function createConsoleLogger(): AppLogger {
  return {
    info(event, fields) {
      console.log(JSON.stringify({ level: 'info', event, ...redact(fields) }));
    },
    error(event, error, fields) {
      console.error(
        JSON.stringify({
          level: 'error',
          event,
          error: normalizeError(error),
          ...redact(fields),
        }),
      );
    },
  };
}

function redact(fields?: Record<string, unknown>): Record<string, unknown> {
  if (!fields) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, REDACTED_KEYS.has(key) ? '[redacted]' : value]),
  );
}

function normalizeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  return {
    message: safeStringify(error),
  };
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  try {
    return JSON.stringify(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}