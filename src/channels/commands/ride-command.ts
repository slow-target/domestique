import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { sendTelegramMessage } from '../telegram.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';
import { fetchRwgpsUserRoutes, type RwgpsRoute } from '../rwgps-api.js';
import { startRwgpsLink, type StartRwgpsLinkInput } from '../rwgps-auth.js';
import type { PrepareRwgpsInput, PrepareRwgpsResult } from './prepare-command.js';

export interface RideCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  logger?: AppLogger;
  startLink?: (input: StartRwgpsLinkInput) => Promise<{ authorizeUrl: string; stateToken: string }>;
  prepareFromRwgps?: (input: PrepareRwgpsInput) => Promise<PrepareRwgpsResult>;
  fetchRoutes?: (accessToken: string) => Promise<RwgpsRoute[]>;
}

export async function handleRideCommand(input: RideCommandInput): Promise<boolean> {
  if (!isRideCommand(input.text)) {
    return false;
  }

  const rideName = parseRideArg(input.text);

  // /ride <name> → activate that ride directly
  if (rideName) {
    return activateRideByName(input, rideName);
  }

  // /ride → check RWGPS link, show route dashboard
  return showRideDashboard(input);
}

async function activateRideByName(input: RideCommandInput, rideName: string): Promise<boolean> {
  const context = await input.appStateStore.getRideContext(input.actorId, rideName);
  if (!context) {
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: `No prepared ride "${rideName}". Use /ride to see available routes and prepare one.`,
    });
    return true;
  }

  const activeUntilIso = deriveActiveUntil(context, input.timestampIso);

  await input.appStateStore.setActiveRide(input.actorId, {
    rideName,
    status: 'active',
    createdAtIso: input.timestampIso,
    updatedAtIso: input.timestampIso,
    activeUntilIso,
    context,
  });

  const startInfo = formatStartInfo(context);
  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `▶️ Ride active: ${rideName}\n\n${startInfo}Share your live location for distance tracking and route-aware guidance, or just ask me anything about the route.`,
  });
  return true;
}

async function showRideDashboard(input: RideCommandInput): Promise<boolean> {
  const user = await input.appStateStore.getUser(input.actorId);
  const accessToken = user?.rwgps.accessToken ?? user?.rwgps.apiKey;

  // Not linked → start OAuth
  if (!accessToken) {
    return startLinkFlow(input);
  }

  // Fetch routes from RWGPS
  let routes: RwgpsRoute[];
  try {
    const fetch = input.fetchRoutes ?? fetchRwgpsUserRoutes;
    routes = await fetch(accessToken);
  } catch (error) {
    input.logger?.error('ride.fetch_routes_failed', error, { actorId: input.actorId });
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'Could not fetch routes from RWGPS. Your token may have expired — use /ride again after a moment, or re-link.',
    });
    return true;
  }

  // Build the dashboard
  const preparedRides = (user?.rides ?? []).filter((r) => r.status === 'active' && r.context);
  const preparedMap = new Map(preparedRides.map((r) => {
    const routeId = extractRouteIdFromName(r.rideName);
    return [routeId, r] as const;
  }).filter(([id]) => id !== undefined));

  const rows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [];

  for (const route of routes) {
    const prepared = preparedMap.get(route.id);
    if (prepared) {
      // Prepared route: show details + activate + edit buttons
      const schedule = prepared.context?.schedule as { start_time?: string; target_pace_kmh?: number } | undefined;
      const paceLabel = schedule?.target_pace_kmh ? `${schedule.target_pace_kmh}km/h` : '';
      const dateLabel = schedule?.start_time ? formatShortDate(schedule.start_time) : '';
      const detail = [paceLabel, dateLabel].filter(Boolean).join(', ');
      const label = detail ? `${route.name} (${detail})` : route.name;

      rows.push([
        { text: `▶️ ${label}`, callback_data: `activate:${prepared.rideName}` },
        { text: '✏️', callback_data: `edit_select:${prepared.rideName}` },
        { text: '🗑️', callback_data: `clear_select:${prepared.rideName}` },
      ]);
    } else {
      // Unprepared route: show name + prepare button
      rows.push([
        { text: `🚴 ${route.name}`, callback_data: `route:${route.id}` },
      ]);
    }
  }

  // Add search row
  rows.push([{ text: '🔍 Search for another route', callback_data: 'ride_search' }]);

  const replyMarkup: TelegramInlineKeyboardMarkup = { inline_keyboard: rows };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: '🚴 Your routes:',
    replyMarkup,
  });

  return true;
}

async function startLinkFlow(input: RideCommandInput): Promise<boolean> {
  const doStartLink = input.startLink ?? startRwgpsLink;

  try {
    const link = await doStartLink({ userId: input.actorId });

    const replyMarkup: TelegramInlineKeyboardMarkup = {
      inline_keyboard: [
        [{ text: '🔗 Connect RWGPS', url: link.authorizeUrl }],
      ],
    };

    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'First, let\'s connect your Ride With GPS account:',
      replyMarkup,
    });
  } catch (error) {
    input.logger?.error('ride.link_start_failed', error, { actorId: input.actorId });
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'RWGPS linking is unavailable right now. Please try again shortly.',
    });
  }

  return true;
}

/** Handle the activate:<rideName> callback */
export async function handleActivateCallback(input: RideCommandInput): Promise<boolean> {
  if (!input.text.startsWith('activate:')) {
    return false;
  }

  const rideName = input.text.replace('activate:', '');
  return activateRideByName(input, rideName);
}

/** Handle the ride_search callback */
export async function handleRideSearchCallback(input: RideCommandInput): Promise<boolean> {
  if (input.text !== 'ride_search') {
    return false;
  }

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: 'Send me an RWGPS route URL or route ID and I\'ll prepare it for you.\n\nExample: https://ridewithgps.com/routes/12345',
  });
  return true;
}

function isRideCommand(text: string): boolean {
  return /^\/ride(?:s)?(?:@\w+)?(?:\s|$)/i.test(normalizeLeadingTelegramChars(text));
}

function parseRideArg(text: string): string | undefined {
  const normalized = normalizeLeadingTelegramChars(text);
  const body = normalized.replace(/^\/rides?(?:@\w+)?\s*/i, '').trim();
  return body || undefined;
}

function normalizeLeadingTelegramChars(text: string): string {
  return text.replace(/^(?:\s|\u200B|\u200C|\u200D|\u2060|\uFEFF)+/, '');
}

function extractRouteIdFromName(rideName: string): number | undefined {
  const match = /(\d+)/.exec(rideName);
  return match ? Number(match[1]) : undefined;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

const CONTINGENCY_MS = 2 * 60 * 60 * 1000; // 2 hours after expected finish

function deriveActiveUntil(context: Record<string, unknown>, fallbackIso: string): string {
  const meta = context as { meta?: { finish_time?: string } };
  const finishTime = meta.meta?.finish_time;
  if (finishTime) {
    const finish = new Date(finishTime);
    if (!Number.isNaN(finish.getTime())) {
      return new Date(finish.getTime() + CONTINGENCY_MS).toISOString();
    }
  }
  // Fallback: 24 hours from activation
  return new Date(new Date(fallbackIso).getTime() + 24 * 60 * 60 * 1000).toISOString();
}

function formatStartInfo(context: Record<string, unknown>): string {
  const meta = context as { meta?: { start_time?: string; distance_km?: number; start_location?: string }; route?: { points?: Array<{ lat: number; lon: number }> } };
  const parts: string[] = [];

  if (meta.meta?.start_location) {
    parts.push(`📍 Start: ${meta.meta.start_location}`);
  }
  if (meta.meta?.start_time) {
    const d = new Date(meta.meta.start_time);
    if (!Number.isNaN(d.getTime())) {
      parts.push(`🕐 ${formatShortDate(meta.meta.start_time)}`);
    }
  }
  if (meta.meta?.distance_km) {
    parts.push(`📏 ${meta.meta.distance_km} km`);
  }

  return parts.length > 0 ? `${parts.join(' | ')}\n\n` : '';
}
