import { loadRideContext } from '../agent/context-store.js';
import type { AppStateStore } from '../app/user-store.js';

export interface ActiveRideSession {
  rideName: string;
  startIso: string;
  paceKmh: number;
  expectedEndIso: string;
  activeUntilIso: string;
  contingencyMinutes: number;
}

export interface RidePreparationInput {
  rideName: string;
  startIso: string;
  paceKmh: number;
}

export type RidePreparationResult = ActiveRideSession;

interface PendingRideSetup {
  rideName: string;
  startIso?: string;
  paceKmh?: number;
}

export interface RideCommandDependencies {
  listRides?: () => Promise<string[]>;
  prepareRide?: (input: RidePreparationInput) => Promise<RidePreparationResult>;
  sessionStore?: RideSessionStore;
  appStateStore?: AppStateStore;
  actorId?: string;
}

export interface RideCommandResult {
  handled: boolean;
  replyText?: string;
}

export interface RideSessionStore {
  get(chatId: string, nowIso: string): ActiveRideSession | undefined;
  set(chatId: string, session: ActiveRideSession): void;
  clear(chatId: string): void;
  getPending(chatId: string): PendingRideSetup | undefined;
  setPending(chatId: string, pending: PendingRideSetup): void;
  clearPending(chatId: string): void;
  addRecent(chatId: string, rideName: string): void;
  listRecent(chatId: string): string[];
}

export class InMemoryRideSessionStore implements RideSessionStore {
  private readonly active = new Map<string, ActiveRideSession>();
  private readonly pending = new Map<string, PendingRideSetup>();
  private readonly recent = new Map<string, string[]>();

  public get(chatId: string, nowIso: string): ActiveRideSession | undefined {
    const session = this.active.get(chatId);
    if (!session) {
      return undefined;
    }

    const now = new Date(nowIso);
    const activeUntil = new Date(session.activeUntilIso);
    if (Number.isNaN(now.getTime()) || Number.isNaN(activeUntil.getTime())) {
      this.active.delete(chatId);
      return undefined;
    }

    if (now.getTime() > activeUntil.getTime()) {
      this.active.delete(chatId);
      return undefined;
    }

    return session;
  }

  public set(chatId: string, session: ActiveRideSession): void {
    this.active.set(chatId, session);
  }

  public clear(chatId: string): void {
    this.active.delete(chatId);
  }

  public getPending(chatId: string): PendingRideSetup | undefined {
    return this.pending.get(chatId);
  }

  public setPending(chatId: string, pending: PendingRideSetup): void {
    this.pending.set(chatId, pending);
  }

  public clearPending(chatId: string): void {
    this.pending.delete(chatId);
  }

  public addRecent(chatId: string, rideName: string): void {
    const current = this.recent.get(chatId) ?? [];
    const deduped = [rideName, ...current.filter((entry) => entry !== rideName)].slice(0, 10);
    this.recent.set(chatId, deduped);
  }

  public listRecent(chatId: string): string[] {
    return this.recent.get(chatId) ?? [];
  }
}

export async function handleRideCommand(
  chatId: string,
  text: string,
  nowIso: string,
  deps: RideCommandDependencies,
): Promise<RideCommandResult> {
  const trimmed = text.trim();

  const pendingOrCancel = await handlePendingOrCancel(chatId, trimmed, deps);
  if (pendingOrCancel) {
    return pendingOrCancel;
  }

  const listResult = await handleListCommand(chatId, trimmed, deps);
  if (listResult) {
    return listResult;
  }

  if (!/^\/ride\b/i.test(trimmed)) {
    return { handled: false };
  }

  const stateCommandResult = handleRideStateCommand(chatId, trimmed, nowIso, deps);
  if (stateCommandResult) {
    return stateCommandResult;
  }

  return runRideSetCommand(chatId, trimmed, deps);
}

async function handlePendingOrCancel(
  chatId: string,
  trimmed: string,
  deps: RideCommandDependencies,
): Promise<RideCommandResult | undefined> {
  const store = deps.sessionStore;

  if (/^\/ride\s+cancel\b/i.test(trimmed)) {
    store?.clearPending(chatId);
    return {
      handled: true,
      replyText: 'Pending ride setup cancelled.',
    };
  }

  if (!trimmed.startsWith('/')) {
    const pending = store?.getPending(chatId);
    if (pending) {
      return continuePendingRideSetup(chatId, trimmed, pending, deps);
    }
  }

  return undefined;
}

async function handleListCommand(
  chatId: string,
  trimmed: string,
  deps: RideCommandDependencies,
): Promise<RideCommandResult | undefined> {
  if (!/^\/list\b/i.test(trimmed)) {
    return undefined;
  }

  const rides = await resolveRideList(chatId, deps);
  if (rides.length === 0) {
    return {
      handled: true,
      replyText: 'No routes are in your recent list yet. Use /ride <name> to set one.',
    };
  }

  const lines = rides.map((ride, index) => `${index + 1}. ${ride}`);
  return {
    handled: true,
    replyText: `Recent routes:\n${lines.join('\n')}`,
  };
}

function handleRideStateCommand(
  chatId: string,
  trimmed: string,
  nowIso: string,
  deps: RideCommandDependencies,
): RideCommandResult | undefined {
  const store = deps.sessionStore;

  if (/^\/ride\s+clear\b/i.test(trimmed)) {
    store?.clear(chatId);
    store?.clearPending(chatId);
    return {
      handled: true,
      replyText: 'Ride context cleared. I have no ride currently in my context.',
    };
  }

  if (/^\/ride\s*$/i.test(trimmed)) {
    const currentSession = store?.get(chatId, nowIso);
    if (!currentSession) {
      return {
        handled: true,
        replyText: 'No active ride. Set one with /ride <name> --start <ISO> --pace <kmh>.',
      };
    }

    return {
      handled: true,
      replyText: `Active ride: ${currentSession.rideName}\nExpected end: ${currentSession.expectedEndIso}\nActive until: ${currentSession.activeUntilIso}`,
    };
  }

  return undefined;
}

async function runRideSetCommand(
  chatId: string,
  trimmed: string,
  deps: RideCommandDependencies,
): Promise<RideCommandResult> {
  const store = deps.sessionStore;

  const parsed = await parseRideSetCommand(chatId, trimmed, deps);
  if ('error' in parsed) {
    return {
      handled: true,
      replyText: parsed.error,
    };
  }

  if (!parsed.startIso || !parsed.paceKmh) {
    store?.setPending(chatId, {
      rideName: parsed.rideName,
      startIso: parsed.startIso,
      paceKmh: parsed.paceKmh,
    });

    if (!parsed.startIso) {
      return {
        handled: true,
        replyText: `Ride ${parsed.rideName} selected. Send start datetime (ISO), for example 2026-07-01T08:00:00Z.`,
      };
    }

    return {
      handled: true,
      replyText: `Start time set to ${parsed.startIso}. Now send target pace in km/h, for example 25.`,
    };
  }

  const session = await prepareRideSession(parsed.rideName, parsed.startIso, parsed.paceKmh, deps);
  if ('error' in session) {
    return {
      handled: true,
      replyText: session.error,
    };
  }

  store?.set(chatId, session);
  store?.addRecent(chatId, session.rideName);
  store?.clearPending(chatId);

  return {
    handled: true,
    replyText: `Ride ready: ${session.rideName}\nExpected end: ${session.expectedEndIso}\nContingency: ${session.contingencyMinutes} min\nActive until: ${session.activeUntilIso}`,
  };
}

async function continuePendingRideSetup(
  chatId: string,
  text: string,
  pending: PendingRideSetup,
  deps: RideCommandDependencies,
): Promise<RideCommandResult> {
  const store = deps.sessionStore;
  const next = { ...pending };

  if (!next.startIso) {
    const startIso = parseStartIso(text);
    if (!startIso) {
      return {
        handled: true,
        replyText: 'Start datetime not recognised. Send ISO format like 2026-07-01T08:00:00Z.',
      };
    }

    next.startIso = startIso;
    if (!next.paceKmh) {
      store?.setPending(chatId, next);
      return {
        handled: true,
        replyText: `Start time set to ${startIso}. Now send target pace in km/h, for example 25.`,
      };
    }
  }

  if (!next.paceKmh) {
    const paceKmh = parsePace(text);
    if (!paceKmh) {
      return {
        handled: true,
        replyText: 'Pace not recognised. Send a positive number in km/h, for example 25.',
      };
    }

    next.paceKmh = paceKmh;
  }

  if (!next.startIso || !next.paceKmh) {
    store?.setPending(chatId, next);
    return {
      handled: true,
      replyText: 'Ride setup is incomplete. Use /ride cancel to abort and try again.',
    };
  }

  const session = await prepareRideSession(next.rideName, next.startIso, next.paceKmh, deps);
  if ('error' in session) {
    return {
      handled: true,
      replyText: session.error,
    };
  }

  store?.set(chatId, session);
  store?.addRecent(chatId, session.rideName);
  store?.clearPending(chatId);

  return {
    handled: true,
    replyText: `Ride ready: ${session.rideName}\nExpected end: ${session.expectedEndIso}\nContingency: ${session.contingencyMinutes} min\nActive until: ${session.activeUntilIso}`,
  };
}

async function parseRideSetCommand(
  chatId: string,
  text: string,
  deps: RideCommandDependencies,
): Promise<{ rideName: string; startIso?: string; paceKmh?: number } | { error: string }> {
  const rest = text.replace(/^\/ride\s+/i, '').trim();
  if (!rest) {
    return { error: 'Ride name is required. Example: /ride club-100k --start 2026-07-01T08:00:00Z --pace 25' };
  }

  const rideTokenMatch = /^(\S+)/.exec(rest);
  if (!rideTokenMatch) {
    return { error: 'Ride name is required.' };
  }

  const rideToken = rideTokenMatch[1] ?? '';
  const optionsText = rest.slice(rideToken.length);

  const rideName = await resolveRideToken(chatId, rideToken, deps);
  if (!rideName) {
    return { error: `Could not resolve ride "${rideToken}". Use /list to see available routes.` };
  }

  const startMatch = /--start\s+(\S+)/i.exec(optionsText);
  const paceMatch = /--pace\s+(\d+(?:\.\d+)?)/i.exec(optionsText);

  const startIso = startMatch?.[1];
  if (startIso) {
    const startDate = new Date(startIso);
    if (Number.isNaN(startDate.getTime())) {
      return { error: `Invalid --start value: ${startIso}. Use ISO datetime like 2026-07-01T08:00:00Z.` };
    }
  }

  const paceKmh = paceMatch?.[1] ? Number(paceMatch[1]) : undefined;
  if (paceKmh !== undefined && (!Number.isFinite(paceKmh) || paceKmh <= 0)) {
    return { error: 'Invalid --pace value. It must be a positive number in km/h.' };
  }

  return {
    rideName,
    startIso,
    paceKmh,
  };
}

async function resolveRideToken(
  chatId: string,
  token: string,
  deps: RideCommandDependencies,
): Promise<string | undefined> {
  if (/^\d+$/.test(token)) {
    const rides = await resolveRideList(chatId, deps);
    const index = Number(token) - 1;
    if (index < 0 || index >= rides.length) {
      return undefined;
    }

    return rides[index];
  }

  return token;
}

async function resolveRideList(chatId: string, deps: RideCommandDependencies): Promise<string[]> {
  const fromDeps = deps.listRides ? await deps.listRides() : [];
  if (fromDeps.length > 0) {
    return fromDeps;
  }

  return deps.sessionStore?.listRecent(chatId) ?? [];
}

function parseStartIso(value: string): string | undefined {
  const token = value.trim().split(/\s+/)[0];
  if (!token) {
    return undefined;
  }

  const date = new Date(token);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  return date.toISOString();
}

function parsePace(value: string): number | undefined {
  const match = /(\d+(?:\.\d+)?)/.exec(value);
  if (!match?.[1]) {
    return undefined;
  }

  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }

  return parsed;
}

async function prepareRideSession(
  rideName: string,
  startIso: string,
  paceKmh: number,
  deps: RideCommandDependencies,
): Promise<RidePreparationResult | { error: string }> {
  const prepare = deps.prepareRide ?? ((input: RidePreparationInput) => defaultPrepareRide(input, deps));

  try {
    return await prepare({
      rideName,
      startIso,
      paceKmh,
    });
  } catch {
    return {
      error: `Could not prepare ride "${rideName}". Check the ride name with /list or prepare that ride context first.`,
    };
  }
}

async function defaultPrepareRide(input: RidePreparationInput, deps: RideCommandDependencies): Promise<RidePreparationResult> {
  const context = await loadRideContext(input.rideName, {
    appStateStore: deps.appStateStore,
    userId: deps.actorId,
  });

  const start = new Date(input.startIso);
  const durationHours = context.meta.total_distance_km / input.paceKmh;
  const expectedEnd = new Date(start.getTime() + durationHours * 3_600_000);
  const activeUntil = new Date(start.getTime() + durationHours * 1.5 * 3_600_000);

  return {
    rideName: input.rideName,
    startIso: start.toISOString(),
    paceKmh: input.paceKmh,
    expectedEndIso: expectedEnd.toISOString(),
    activeUntilIso: activeUntil.toISOString(),
    contingencyMinutes: Math.round(durationHours * 60 * 0.5),
  };
}
