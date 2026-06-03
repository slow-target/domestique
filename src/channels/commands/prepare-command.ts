import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import { buildContext } from '../../prep/build-context.js';
import { calcSchedule } from '../../prep/calc-schedule.js';
import { ingestRwgps, parseRwgpsUrl } from '../../prep/ingest-rwgps.js';
import { simplifyRoute } from '../../prep/simplify-route.js';
import type { sendTelegramMessage } from '../telegram.js';
import type { RideContext } from '../../prep/types.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';
import { fetchRwgpsUserRoutes } from '../rwgps-api.js';

interface PrepareArgs {
  sourceToken?: string;
  startIso?: string;
  paceKmh?: number;
  rideName?: string;
}

export interface PrepareRwgpsInput {
  actorId: string;
  routeId: number;
  paceKmh: number;
  startIso: string;
  rideName: string;
  authToken: string;
  appStateStore?: AppStateStore;
}

export interface PrepareRwgpsResult {
  rideName: string;
  totalDistanceKm: number;
  finishIso: string;
}

export interface PrepareCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  logger?: AppLogger;
  prepareFromRwgps?: (input: PrepareRwgpsInput) => Promise<PrepareRwgpsResult>;
  fetchRoutes?: (accessToken: string) => Promise<Array<{ id: number; name: string }>>;
}

export async function handlePrepareCommand(input: PrepareCommandInput): Promise<boolean> {
  if (!isPrepareCommand(input.text)) {
    return false;
  }

  const args = parsePrepareArgs(input.text);

  // No args → interactive route picker
  if (!args.sourceToken) {
    return showRoutePicker(input);
  }

  const usage =
    'Usage: /prepare <rwgps-route-id|rwgps-url> --start <ISO> --pace <kmh> [--name <ride-name>]';

  if (!args.startIso || !args.paceKmh) {
    await respond(input, usage);
    return true;
  }

  const parsedStart = new Date(args.startIso);
  if (Number.isNaN(parsedStart.getTime())) {
    await respond(input, `Invalid --start value: ${args.startIso}. Use ISO datetime like 2026-07-01T08:00:00Z.`);
    return true;
  }

  if (!Number.isFinite(args.paceKmh) || args.paceKmh <= 0) {
    await respond(input, 'Invalid --pace value. It must be a positive number in km/h.');
    return true;
  }

  const routeId = resolveRouteId(args.sourceToken);
  if (!routeId) {
    await respond(input, 'Could not resolve route id. Provide a numeric RWGPS route id or RWGPS route URL.');
    return true;
  }

  const user = await input.appStateStore.getUser(input.actorId);
  const authToken = user?.rwgps.accessToken ?? user?.rwgps.apiKey ?? process.env.RWGPS_AUTH_TOKEN;
  if (!authToken) {
    input.logger?.info('telegram.prepare.no_token', {
      actorId: input.actorId,
      hasUser: !!user,
      hasAccessToken: !!user?.rwgps.accessToken,
      hasApiKey: !!user?.rwgps.apiKey,
      hasEnvToken: !!process.env.RWGPS_AUTH_TOKEN,
    });
    await respond(input, 'No RWGPS token found for your account. Run /link first, then retry /prepare.');
    return true;
  }

  let tokenSource: string;
  if (user?.rwgps.accessToken) {
    tokenSource = 'user_oauth';
  } else if (user?.rwgps.apiKey) {
    tokenSource = 'user_apikey';
  } else {
    tokenSource = 'environment';
  }

  input.logger?.info('telegram.prepare.using_token', {
    actorId: input.actorId,
    tokenSource,
    routeId,
  });

  const rideName = normalizeRideName(args.rideName ?? `rwgps-${routeId}`);
  const prepareFromRwgps = input.prepareFromRwgps ?? defaultPrepareFromRwgps;

  try {
    const result = await prepareFromRwgps({
      actorId: input.actorId,
      routeId,
      paceKmh: args.paceKmh,
      startIso: parsedStart.toISOString(),
      rideName,
      authToken,
      appStateStore: input.appStateStore,
    });

    await respond(
      input,
      [
        `Prepared ride context: ${result.rideName}`,
        `Distance: ${result.totalDistanceKm.toFixed(1)} km`,
        `Expected finish: ${result.finishIso}`,
        '',
        `Next: /ride ${result.rideName} --start ${parsedStart.toISOString()} --pace ${args.paceKmh}`,
      ].join('\n'),
      result.rideName,
    );
    return true;
  } catch (error) {
    input.logger?.error('telegram.prepare.failed', error, {
      actorId: input.actorId,
      chatId: input.chatId,
      routeId,
      rideName,
    });

    const errorMsg = error instanceof Error ? error.message : String(error);
    const isPivateRoute = errorMsg.includes('is private');
    const userMessage = isPivateRoute
      ? `Route ${routeId} is private. Run /link to authenticate with your RWGPS account, then retry /prepare.`
      : `Failed to prepare route ${routeId}. Confirm route access and retry. If needed, run /link again.`;

    await respond(input, userMessage);
    return true;
  }
}

async function showRoutePicker(input: PrepareCommandInput): Promise<boolean> {
  const user = await input.appStateStore.getUser(input.actorId);
  const authToken = user?.rwgps.accessToken ?? user?.rwgps.apiKey ?? process.env.RWGPS_AUTH_TOKEN;

  if (!authToken) {
    await respond(input, 'No RWGPS account linked. Run /link first, then retry /prepare.');
    return true;
  }

  try {
    const fetchRoutes = input.fetchRoutes ?? fetchRwgpsUserRoutes;
    const routes = await fetchRoutes(authToken);
    if (routes.length === 0) {
      await respond(input, 'No routes found in your RWGPS account.');
      return true;
    }

    // Filter out routes already prepared
    const preparedRouteIds = new Set(
      (user?.rides ?? [])
        .filter((r) => r.status === 'active' && r.context)
        .map((r) => {
          const match = /(\d+)/.exec(r.rideName);
          return match ? Number(match[1]) : undefined;
        })
        .filter((id): id is number => id !== undefined),
    );

    const unpreparedRoutes = routes.filter((r) => !preparedRouteIds.has(r.id));
    if (unpreparedRoutes.length === 0) {
      await respond(input, 'All your recent routes are already prepared. Use /ride to activate one, or /clear to remove a prepared ride.');
      return true;
    }

    const replyMarkup: TelegramInlineKeyboardMarkup = {
      inline_keyboard: unpreparedRoutes.map((r) => [
        { text: `🚴 ${r.name}`, callback_data: `route:${r.id}` },
      ]),
    };

    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: '📍 Pick a route to prepare:',
      replyMarkup,
    });
    return true;
  } catch (error) {
    input.logger?.error('telegram.prepare.route_picker_failed', error, {
      actorId: input.actorId,
    });
    await respond(input, 'Could not fetch your routes from RWGPS. Try /prepare <route-id> --start <ISO> --pace <kmh> instead.');
    return true;
  }
}

async function respond(
  input: PrepareCommandInput,
  text: string,
  rideName?: string,
): Promise<void> {
  await input.appStateStore.recordUtterance({
    actorId: input.actorId,
    channel: 'telegram',
    chatId: input.chatId,
    direction: 'outbound',
    text,
    rideName,
    timestampIso: input.timestampIso,
  });

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text,
  });
}

function isPrepareCommand(text: string): boolean {
  return /^\/prepare(?:@\w+)?\b/i.test(normalizeLeadingTelegramChars(text));
}

function parsePrepareArgs(text: string): PrepareArgs {
  const normalizedText = normalizeLeadingTelegramChars(text);
  const body = normalizedText.replace(/^\/prepare(?:@\w+)?\s*/i, '').trim();
  if (!body) {
    return {};
  }

  const sourceMatch = /^(\S+)/.exec(body);
  const sourceToken = sourceMatch?.[1];
  const optionsText = sourceToken ? body.slice(sourceToken.length) : body;
  const startIso = /--start\s+(\S+)/i.exec(optionsText)?.[1];
  const paceRaw = /--pace\s+(\d+(?:\.\d+)?)/i.exec(optionsText)?.[1];
  const nameRaw = /--name\s+([^\n]+?)(?:\s+--\w+|$)/i.exec(optionsText)?.[1];

  return {
    sourceToken,
    startIso,
    paceKmh: paceRaw ? Number(paceRaw) : undefined,
    rideName: nameRaw?.trim(),
  };
}

function resolveRouteId(sourceToken: string): number | undefined {
  if (/^\d+$/.test(sourceToken)) {
    return Number(sourceToken);
  }

  try {
    return parseRwgpsUrl(sourceToken);
  } catch {
    return undefined;
  }
}

function normalizeRideName(value: string): string {
  const trimmed = value.trim().toLowerCase();
  const normalized = trimmed.replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '');
  return normalized || 'ride';
}

function normalizeLeadingTelegramChars(text: string): string {
  return text.replace(/^(?:\s|\u200B|\u200C|\u200D|\u2060|\uFEFF)+/, '');
}

export async function defaultPrepareFromRwgps(input: PrepareRwgpsInput): Promise<PrepareRwgpsResult> {
  const rawPoints = await ingestRwgps(input.routeId, input.authToken);
  const route = simplifyRoute(rawPoints, 0.02);
  const schedule = calcSchedule(route, input.paceKmh, input.startIso);

  const rwgpsUrl = `https://ridewithgps.com/routes/${input.routeId}`;
  const context: RideContext = buildContext({
    name: input.rideName,
    rwgpsUrl,
    route,
    schedule,
  });

  // Save to app state store (DynamoDB) if available
  if (input.appStateStore) {
    await input.appStateStore.saveRideContext(
      input.actorId,
      input.rideName,
      context as unknown as Record<string, unknown>,
    );
  } else {
    // Fallback to filesystem for local dev / CLI
    const ridesRoot = resolve(getRidesRootDir());
    const outputDir = resolve(ridesRoot, input.rideName);
    const outputFile = resolve(outputDir, 'context.json');
    await mkdir(outputDir, { recursive: true });
    await writeFile(outputFile, JSON.stringify(context, null, 2));
  }

  return {
    rideName: input.rideName,
    totalDistanceKm: schedule.total_distance_km,
    finishIso: schedule.finish_time,
  };
}

function getRidesRootDir(): string {
  if (process.env.DOMESTIQUE_RIDES_DIR) {
    return process.env.DOMESTIQUE_RIDES_DIR;
  }

  return 'rides';
}