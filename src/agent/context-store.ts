import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { RideContext } from '../prep/types.js';
import type { AppStateStore } from '../app/user-store.js';

export interface LoadRideContextOptions {
  ridesDir?: string;
  appStateStore?: AppStateStore;
  userId?: string;
}

export async function loadRideContext(
  rideName: string,
  options: LoadRideContextOptions = {},
): Promise<RideContext> {
  // Try loading from app state store (DynamoDB) first
  if (options.appStateStore && options.userId) {
    const stored = await options.appStateStore.getRideContext(options.userId, rideName);
    if (stored) {
      assertRideContext(stored, `store:${rideName}`);
      return stored;
    }
  }

  // Fallback to filesystem
  const ridesDir = options.ridesDir ?? process.env.DOMESTIQUE_RIDES_DIR ?? 'rides';
  const filePath = resolve(ridesDir, rideName, 'context.json');

  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new Error(`Unable to read ride context at ${filePath}`, {
      cause: error,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(`Invalid JSON in ride context at ${filePath}`, {
      cause: error,
    });
  }

  assertRideContext(parsed, filePath);
  return parsed;
}

function assertRideContext(value: unknown, filePath: string): asserts value is RideContext {
  if (!value || typeof value !== 'object') {
    throw new TypeError(`Ride context at ${filePath} must be an object`);
  }

  const candidate = value as Partial<RideContext>;

  if (!candidate.meta || !candidate.route || !candidate.schedule || !candidate.services) {
    throw new TypeError(`Ride context at ${filePath} is missing required top-level fields`);
  }

  if (!Array.isArray(candidate.route.points)) {
    throw new TypeError(`Ride context at ${filePath} is missing route points array`);
  }

  if (!Array.isArray(candidate.schedule)) {
    throw new TypeError(`Ride context at ${filePath} is missing schedule array`);
  }
}
