import { getAppStatus } from '../../app/app-info.js';
import type { AppStateStore } from '../../app/user-store.js';
import { getTelegramBotIdentity, type TelegramBotIdentity, type sendTelegramMessage } from '../telegram.js';
import type { ActiveRideSession } from '../ride-session.js';

export interface AboutCommandInput {
  text: string;
  actorId: string;
  chatId: string;
  timestampIso: string;
  activeRide: ActiveRideSession | undefined;
  defaultRideName?: string;
  botToken: string;
  appStateStore: AppStateStore;
  sendMessage: typeof sendTelegramMessage;
  getBotIdentity?: (token: string) => Promise<TelegramBotIdentity | undefined>;
}

export async function handleAboutCommand(input: AboutCommandInput): Promise<boolean> {
  if (!isAboutCommand(input.text)) {
    return false;
  }

  const aboutText = await buildAboutReply(
    input.botToken,
    input.timestampIso,
    input.activeRide,
    input.defaultRideName,
    input.getBotIdentity ?? getTelegramBotIdentity,
    input.appStateStore,
    input.actorId,
  );

  await input.appStateStore.recordUtterance({
    actorId: input.actorId,
    channel: 'telegram',
    chatId: input.chatId,
    direction: 'outbound',
    text: aboutText,
    rideName: input.activeRide?.rideName,
    timestampIso: input.timestampIso,
  });

  await input.sendMessage(input.botToken, {
    chatId: input.chatId,
    text: aboutText,
  });

  return true;
}

function isAboutCommand(text: string): boolean {
  return /^\/about(?:@\w+)?\b/i.test(normalizeLeadingTelegramChars(text));
}

function normalizeLeadingTelegramChars(text: string): string {
  return text.replace(/^(?:\s|\u200B|\u200C|\u200D|\u2060|\uFEFF)+/, '');
}

async function buildAboutReply(
  botToken: string,
  nowIso: string,
  activeRide: ActiveRideSession | undefined,
  defaultRideName: string | undefined,
  getBotIdentity: (token: string) => Promise<TelegramBotIdentity | undefined>,
  appStateStore: AppStateStore,
  actorId: string,
): Promise<string> {
  const appStatus = getAppStatus();
  const botIdentity = await getBotIdentity(botToken).catch(() => undefined);

  // Read active ride from store if not passed in
  const user = await appStateStore.getUser(actorId);
  const resolvedActiveRideName = activeRide?.rideName ?? user?.activeRideName;

  let rideSummary: string[];
  if (activeRide) {
    rideSummary = [
      `Ride context: ${activeRide.rideName}`,
      `Ride start: ${activeRide.startIso}`,
      `Target pace: ${activeRide.paceKmh} km/h`,
      `Expected end: ${activeRide.expectedEndIso}`,
      `Contingency: ${activeRide.contingencyMinutes} min`,
      `Active until: ${activeRide.activeUntilIso}`,
    ];
  } else if (resolvedActiveRideName) {
    rideSummary = [
      `Ride context: ${resolvedActiveRideName}`,
      `Ride status: active`,
      ...(user?.activeRideExpiresAtIso ? [`Active until: ${user.activeRideExpiresAtIso}`] : []),
    ];
  } else {
    rideSummary = [
      `Ride context: ${formatDefaultRideContext(defaultRideName)}`,
      'Ride status: no active ride session',
    ];
  }

  // Show prepared rides from store
  const preparedRides = (user?.rides ?? []).filter((r) => r.status === 'active' && r.context);
  const preparedSummary = preparedRides.length > 0
    ? [`Prepared rides: ${preparedRides.map((r) => r.rideName).join(', ')}`]
    : ['Prepared rides: none'];

  const voiceMode = user?.preferences.voiceMode ?? 'off (default)';
  const voiceSummary = `Voice: ${voiceMode}`;

  const locationSummary = user?.lastKnownLocation
    ? `Location: ${user.lastKnownLocation.lat.toFixed(5)}, ${user.lastKnownLocation.lon.toFixed(5)} (at ${user.lastKnownLocation.updatedAtIso})`
    : 'Location: unknown';

  const botSummary = botIdentity
    ? [`Bot: ${formatBotIdentity(botIdentity)}`]
    : ['Bot: unavailable'];

  return [
    `${appStatus.service}`,
    'Health: ok',
    `Version: ${appStatus.version}`,
    `Environment: ${appStatus.environment}`,
    `Time: ${nowIso}`,
    ...botSummary,
    ...rideSummary,
    voiceSummary,
    locationSummary,
    ...preparedSummary,
  ].join('\n');
}

function formatDefaultRideContext(defaultRideName: string | undefined): string {
  if (!defaultRideName) {
    return 'none active';
  }

  return `default ${defaultRideName}`;
}

function formatBotIdentity(botIdentity: TelegramBotIdentity): string {
  return botIdentity.username
    ? `${botIdentity.displayName} (@${botIdentity.username.replace(/^@/, '')})`
    : botIdentity.displayName;
}