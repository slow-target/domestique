import type { AppStateStore } from '../../app/user-store.js';
import type { AppLogger } from '../../observability/logger.js';
import type { sendTelegramMessage } from '../telegram.js';
import type { TelegramInlineKeyboardMarkup } from '../types.js';
import type { PrepareRwgpsInput, PrepareRwgpsResult } from './prepare-command.js';

export interface InteractivePrepareInput {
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
 * Handles interactive callback_data from inline keyboard buttons
 * in the route preparation flow:
 *   route:<id>  → show pace picker
 *   pace:<id>:<kmh> → show date picker
 *   date:<id>:<kmh>:<date> → show time picker
 *   time:<id>:<kmh>:<date>:<time> → trigger prepare
 */
export async function handleInteractivePrepare(input: InteractivePrepareInput): Promise<boolean> {
  const { text } = input;

  if (text.startsWith('route:')) {
    return handleRouteSelected(input);
  }
  if (text.startsWith('pace:')) {
    return handlePaceSelected(input);
  }
  if (text.startsWith('date:')) {
    return handleDateSelected(input);
  }
  if (text.startsWith('time:')) {
    return handleTimeSelected(input);
  }

  return false;
}

async function handleRouteSelected(input: InteractivePrepareInput): Promise<boolean> {
  const routeId = input.text.replace('route:', '');

  input.logger?.info('interactive.route_selected', {
    actorId: input.actorId,
    routeId,
  });

  const paceButtons: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [
        { text: '15 km/h', callback_data: `pace:${routeId}:15` },
        { text: '18 km/h', callback_data: `pace:${routeId}:18` },
        { text: '20 km/h', callback_data: `pace:${routeId}:20` },
      ],
      [
        { text: '22 km/h', callback_data: `pace:${routeId}:22` },
        { text: '25 km/h', callback_data: `pace:${routeId}:25` },
        { text: '28 km/h', callback_data: `pace:${routeId}:28` },
      ],
      [
        { text: '30 km/h', callback_data: `pace:${routeId}:30` },
      ],
    ],
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: '⚡ What average speed are you targeting?',
    replyMarkup: paceButtons,
  });

  return true;
}

async function handlePaceSelected(input: InteractivePrepareInput): Promise<boolean> {
  // pace:<routeId>:<kmh>
  const parts = input.text.split(':');
  if (parts.length < 3) return false;

  const routeId = parts[1];
  const paceKmh = parts[2];

  input.logger?.info('interactive.pace_selected', {
    actorId: input.actorId,
    routeId,
    paceKmh,
  });

  // Show next 7 days as date options
  const now = new Date(input.timestampIso);
  const dateButtons: TelegramInlineKeyboardMarkup = {
    inline_keyboard: buildDateRows(now, routeId, paceKmh),
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `🗓️ When are you riding? (pace: ${paceKmh} km/h)`,
    replyMarkup: dateButtons,
  });

  return true;
}

async function handleDateSelected(input: InteractivePrepareInput): Promise<boolean> {
  // date:<routeId>:<kmh>:<YYYY-MM-DD>
  const parts = input.text.split(':');
  if (parts.length < 4) return false;

  const routeId = parts[1];
  const paceKmh = parts[2];
  const date = parts[3];

  input.logger?.info('interactive.date_selected', {
    actorId: input.actorId,
    routeId,
    paceKmh,
    date,
  });

  const timeButtons: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [
        { text: '05:00', callback_data: `time:${routeId}:${paceKmh}:${date}:05:00` },
        { text: '06:00', callback_data: `time:${routeId}:${paceKmh}:${date}:06:00` },
        { text: '07:00', callback_data: `time:${routeId}:${paceKmh}:${date}:07:00` },
      ],
      [
        { text: '08:00', callback_data: `time:${routeId}:${paceKmh}:${date}:08:00` },
        { text: '09:00', callback_data: `time:${routeId}:${paceKmh}:${date}:09:00` },
        { text: '10:00', callback_data: `time:${routeId}:${paceKmh}:${date}:10:00` },
      ],
      [
        { text: '11:00', callback_data: `time:${routeId}:${paceKmh}:${date}:11:00` },
        { text: '12:00', callback_data: `time:${routeId}:${paceKmh}:${date}:12:00` },
        { text: '14:00', callback_data: `time:${routeId}:${paceKmh}:${date}:14:00` },
      ],
    ],
  };

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `🕐 What time are you starting? (${date})`,
    replyMarkup: timeButtons,
  });

  return true;
}

async function handleTimeSelected(input: InteractivePrepareInput): Promise<boolean> {
  // time:<routeId>:<kmh>:<YYYY-MM-DD>:<HH>:<MM>
  const parts = input.text.split(':');
  if (parts.length < 6) return false;

  const routeId = parts[1];
  const paceKmh = Number(parts[2]);
  const date = parts[3];
  const hour = parts[4];
  const minute = parts[5];
  const startIso = `${date}T${hour}:${minute}:00Z`;

  input.logger?.info('interactive.time_selected', {
    actorId: input.actorId,
    routeId,
    paceKmh,
    startIso,
  });

  // Acknowledge immediately
  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: `⏳ Preparing route ${routeId} at ${paceKmh} km/h, starting ${date} ${hour}:${minute}…`,
  });

  const user = await input.appStateStore.getUser(input.actorId);
  const authToken = user?.rwgps.accessToken ?? user?.rwgps.apiKey ?? process.env.RWGPS_AUTH_TOKEN;

  if (!authToken) {
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'No RWGPS token available. Please /link your account first.',
    });
    return true;
  }

  if (!input.prepareFromRwgps) {
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'Ride preparation is not available right now.',
    });
    return true;
  }

  try {
    const result = await input.prepareFromRwgps({
      actorId: input.actorId,
      routeId: Number(routeId),
      paceKmh,
      startIso,
      rideName: `route-${routeId}`,
      authToken,
      appStateStore: input.appStateStore,
    });

    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: [
        `✅ Ride prepared: ${result.rideName}`,
        `📏 ${result.totalDistanceKm.toFixed(1)} km`,
        `🏁 Expected finish: ${formatFinishTime(result.finishIso)}`,
        '',
        `Use /ride ${result.rideName} to activate when you're ready to go.`,
      ].join('\n'),
    });
  } catch (error) {
    input.logger?.error('interactive.prepare_failed', error, {
      actorId: input.actorId,
      routeId,
    });
    await input.sendMessage(input.botToken, {
      chatId: input.chatId,
      text: 'Something went wrong preparing the route. Please try /prepare manually or pick a different route.',
    });
  }

  return true;
}

function buildDateRows(now: Date, routeId: string, paceKmh: string) {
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
      callback_data: `date:${routeId}:${paceKmh}:${dateStr}`,
    });

    if (currentRow.length === 3 || i === 6) {
      rows.push(currentRow);
      currentRow = [];
    }
  }

  if (currentRow.length > 0) {
    rows.push(currentRow);
  }

  return rows;
}

function formatFinishTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}
