import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { sendTelegramMessage } from '../telegram.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';
import type { PrepareRwgpsInput, PrepareRwgpsResult } from './prepare-command.js';

export interface InteractiveCommandsInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  prepareFromRwgps?: (input: PrepareRwgpsInput) => Promise<PrepareRwgpsResult>;
  logger?: AppLogger;
}

/**
 * Handles callback_data for /ride, /clear, and /edit interactive flows:
 *   ride_select:<rideName>   → activate ride
 *   clear_select:<rideName>  → archive ride
 *   edit_select:<rideName>   → show edit options
 *   edit_pace:<rideName>     → show pace picker
 *   edit_time:<rideName>     → show date picker
 *   edit_pace_val:<rideName>:<kmh> → re-prepare with new pace
 *   edit_date:<rideName>:<date>    → show time picker
 *   edit_time_val:<rideName>:<date>:<HH>:<MM> → re-prepare with new start
 */
export async function handleInteractiveCommands(input: InteractiveCommandsInput): Promise<boolean> {
  const { text } = input;

  if (text.startsWith('ride_select:')) {
    return handleRideSelect(input);
  }
  if (text.startsWith('clear_select:')) {
    return handleClearSelect(input);
  }
  if (text.startsWith('edit_select:')) {
    return handleEditSelect(input);
  }
  if (text.startsWith('edit_pace:')) {
    return handleEditPace(input);
  }
  if (text.startsWith('edit_time:')) {
    return handleEditTime(input);
  }
  if (text.startsWith('edit_pace_val:')) {
    return handleEditPaceConfirm(input);
  }
  if (text.startsWith('edit_date:')) {
    return handleEditDate(input);
  }
  if (text.startsWith('edit_time_val:')) {
    return handleEditTimeConfirm(input);
  }

  return false;
}

async function handleRideSelect(input: InteractiveCommandsInput): Promise<boolean> {
  const rideName = input.text.replace('ride_select:', '');

  const context = await input.appStateStore.getRideContext(input.actorId, rideName);
  if (!context) {
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: `Ride "${rideName}" not found. Use /prepare to set one up.`,
    });
    return true;
  }

  const activeUntilIso = deriveActiveUntilFromContext(context, input.timestampIso);

  await input.appStateStore.setActiveRide(input.actorId, {
    rideName,
    status: 'active',
    createdAtIso: input.timestampIso,
    updatedAtIso: input.timestampIso,
    activeUntilIso,
    context,
  });

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `✅ Ride activated: ${rideName}\n\nShare your location to get route-aware guidance.`,
  });

  return true;
}

async function handleClearSelect(input: InteractiveCommandsInput): Promise<boolean> {
  const rideName = input.text.replace('clear_select:', '');

  await input.appStateStore.clearActiveRide(input.actorId, rideName, input.timestampIso);

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `🗑️ Removed: ${rideName}`,
  });

  return true;
}

async function handleEditSelect(input: InteractiveCommandsInput): Promise<boolean> {
  const rideName = input.text.replace('edit_select:', '');

  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [
        { text: '⚡ Change pace', callback_data: `edit_pace:${rideName}` },
        { text: '🕐 Change start time', callback_data: `edit_time:${rideName}` },
      ],
    ],
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `✏️ Editing ${rideName} — what do you want to change?`,
    replyMarkup,
  });

  return true;
}

async function handleEditPace(input: InteractiveCommandsInput): Promise<boolean> {
  const rideName = input.text.replace('edit_pace:', '');

  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [
        { text: '15 km/h', callback_data: `edit_pace_val:${rideName}:15` },
        { text: '18 km/h', callback_data: `edit_pace_val:${rideName}:18` },
        { text: '20 km/h', callback_data: `edit_pace_val:${rideName}:20` },
      ],
      [
        { text: '22 km/h', callback_data: `edit_pace_val:${rideName}:22` },
        { text: '25 km/h', callback_data: `edit_pace_val:${rideName}:25` },
        { text: '28 km/h', callback_data: `edit_pace_val:${rideName}:28` },
      ],
      [
        { text: '30 km/h', callback_data: `edit_pace_val:${rideName}:30` },
      ],
    ],
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `⚡ New pace for ${rideName}:`,
    replyMarkup,
  });

  return true;
}

async function handleEditTime(input: InteractiveCommandsInput): Promise<boolean> {
  const rideName = input.text.replace('edit_time:', '');

  const now = new Date(input.timestampIso);
  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: buildDateRows(now, rideName),
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `🗓️ New start date for ${rideName}:`,
    replyMarkup,
  });

  return true;
}

async function handleEditPaceConfirm(input: InteractiveCommandsInput): Promise<boolean> {
  // edit_pace_val:<rideName>:<kmh>
  const parts = input.text.replace('edit_pace_val:', '').split(':');
  if (parts.length < 2) return false;

  const rideName = parts[0];
  const paceKmh = Number(parts[1]);

  const context = await input.appStateStore.getRideContext(input.actorId, rideName);
  if (!context) {
    await input.sendMessage(input.botToken, { chatId: input.chatId, text: `Ride "${rideName}" not found.` });
    return true;
  }

  // Extract route ID and start time from existing context
  const routeId = extractRouteId(rideName, context);
  const startIso = extractStartIso(context);

  if (!routeId || !startIso) {
    await input.sendMessage(input.botToken, { chatId: input.chatId, text: 'Cannot determine route details from existing context. Please /prepare again.' });
    return true;
  }

  return rePrepare(input, rideName, routeId, paceKmh, startIso);
}

async function handleEditDate(input: InteractiveCommandsInput): Promise<boolean> {
  // edit_date:<rideName>:<YYYY-MM-DD>
  const payload = input.text.replace('edit_date:', '');
  const colonIdx = payload.indexOf(':');
  if (colonIdx < 0) return false;

  const rideName = payload.slice(0, colonIdx);
  const date = payload.slice(colonIdx + 1);

  const replyMarkup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [
        { text: '05:00', callback_data: `edit_time_val:${rideName}:${date}:05:00` },
        { text: '06:00', callback_data: `edit_time_val:${rideName}:${date}:06:00` },
        { text: '07:00', callback_data: `edit_time_val:${rideName}:${date}:07:00` },
      ],
      [
        { text: '08:00', callback_data: `edit_time_val:${rideName}:${date}:08:00` },
        { text: '09:00', callback_data: `edit_time_val:${rideName}:${date}:09:00` },
        { text: '10:00', callback_data: `edit_time_val:${rideName}:${date}:10:00` },
      ],
      [
        { text: '11:00', callback_data: `edit_time_val:${rideName}:${date}:11:00` },
        { text: '12:00', callback_data: `edit_time_val:${rideName}:${date}:12:00` },
        { text: '14:00', callback_data: `edit_time_val:${rideName}:${date}:14:00` },
      ],
    ],
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `🕐 New start time for ${rideName} on ${date}:`,
    replyMarkup,
  });

  return true;
}

async function handleEditTimeConfirm(input: InteractiveCommandsInput): Promise<boolean> {
  // edit_time_val:<rideName>:<YYYY-MM-DD>:<HH>:<MM>
  const payload = input.text.replace('edit_time_val:', '');
  const parts = payload.split(':');
  // rideName:date:HH:MM
  if (parts.length < 4) return false;

  const rideName = parts[0];
  const date = parts[1];
  const hour = parts[2];
  const minute = parts[3];
  const startIso = `${date}T${hour}:${minute}:00Z`;

  const context = await input.appStateStore.getRideContext(input.actorId, rideName);
  if (!context) {
    await input.sendMessage(input.botToken, { chatId: input.chatId, text: `Ride "${rideName}" not found.` });
    return true;
  }

  const routeId = extractRouteId(rideName, context);
  const paceKmh = extractPaceKmh(context);

  if (!routeId || !paceKmh) {
    await input.sendMessage(input.botToken, { chatId: input.chatId, text: 'Cannot determine route details from existing context. Please /prepare again.' });
    return true;
  }

  return rePrepare(input, rideName, routeId, paceKmh, startIso);
}

async function rePrepare(
  input: InteractiveCommandsInput,
  rideName: string,
  routeId: number,
  paceKmh: number,
  startIso: string,
): Promise<boolean> {
  const user = await input.appStateStore.getUser(input.actorId);
  const authToken = user?.rwgps.accessToken ?? user?.rwgps.apiKey ?? process.env.RWGPS_AUTH_TOKEN;

  if (!authToken) {
    await input.sendMessage(input.botToken, { chatId: input.chatId, text: 'No RWGPS token. Run /link first.' });
    return true;
  }

  if (!input.prepareFromRwgps) {
    await input.sendMessage(input.botToken, { chatId: input.chatId, text: 'Ride preparation is not available right now.' });
    return true;
  }

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `⏳ Re-preparing ${rideName} (${paceKmh} km/h, ${startIso.slice(0, 16)})…`,
  });

  try {
    const result = await input.prepareFromRwgps({
      actorId: input.actorId,
      routeId,
      paceKmh,
      startIso,
      rideName,
      authToken,
      appStateStore: input.appStateStore,
    });

    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: [
        `✅ Updated: ${result.rideName}`,
        `📏 ${result.totalDistanceKm.toFixed(1)} km`,
        `🏁 Expected finish: ${formatFinishTime(result.finishIso)}`,
      ].join('\n'),
    });
  } catch (error) {
    input.logger?.error('interactive.edit_reprepare_failed', error, { actorId: input.actorId, rideName });
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'Something went wrong re-preparing the route. Please try again.',
    });
  }

  return true;
}

function extractRouteId(rideName: string, context: Record<string, unknown>): number | undefined {
  // Try to get route ID from the rwgps_url in context
  const rwgpsUrl = context.rwgps_url as string | undefined;
  if (rwgpsUrl) {
    const match = /routes\/(\d+)/.exec(rwgpsUrl);
    if (match) return Number(match[1]);
  }
  // Fallback: try from ride name (route-<id>)
  const nameMatch = /route-(\d+)/.exec(rideName);
  return nameMatch ? Number(nameMatch[1]) : undefined;
}

function extractStartIso(context: Record<string, unknown>): string | undefined {
  const schedule = context.schedule as { start_time?: string } | undefined;
  return schedule?.start_time;
}

function extractPaceKmh(context: Record<string, unknown>): number | undefined {
  const schedule = context.schedule as { target_pace_kmh?: number } | undefined;
  return schedule?.target_pace_kmh;
}

function formatFinishTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
}

function buildDateRows(now: Date, rideName: string) {
  const rows: Array<Array<{ text: string; callback_data: string }>> = [];
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let currentRow: Array<{ text: string; callback_data: string }> = [];

  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    const dateStr = d.toISOString().slice(0, 10);
    let label: string;
    if (i === 0) {
      label = 'Today';
    } else if (i === 1) {
      label = 'Tomorrow';
    } else {
      label = `${days[d.getDay()]} ${d.getDate()}`;
    }

    currentRow.push({
      text: label,
      callback_data: `edit_date:${rideName}:${dateStr}`,
    });

    if (currentRow.length === 3 || i === 6) {
      rows.push(currentRow);
      currentRow = [];
    }
  }
  return rows;
}

const CONTINGENCY_MS = 2 * 60 * 60 * 1000; // 2 hours after expected finish

function deriveActiveUntilFromContext(context: Record<string, unknown>, fallbackIso: string): string {
  const meta = context as { meta?: { finish_time?: string } };
  const finishTime = meta.meta?.finish_time;
  if (finishTime) {
    const finish = new Date(finishTime);
    if (!Number.isNaN(finish.getTime())) {
      return new Date(finish.getTime() + CONTINGENCY_MS).toISOString();
    }
  }
  return new Date(new Date(fallbackIso).getTime() + 24 * 60 * 60 * 1000).toISOString();
}
