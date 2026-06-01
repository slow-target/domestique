import { loadRideContext } from '../agent/context-store.js';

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

export interface RidePreparationResult extends ActiveRideSession {}

export interface RideCommandDependencies {
  listRides?: () => Promise<string[]>;
  prepareRide?: (input: RidePreparationInput) => Promise<RidePreparationResult>;
  sessionStore?: RideSessionStore;
}

export interface RideCommandResult {
  handled: boolean;
  replyText?: string;
}

export interface RideSessionStore {
  get(chatId: string, nowIso: string): ActiveRideSession | undefined;
  set(chatId: string, session: ActiveRideSession): void;
  clear(chatId: string): void;
  addRecent(chatId: string, rideName: string): void;
  listRecent(chatId: string): string[];
}

export class InMemoryRideSessionStore implements RideSessionStore {
  private readonly active = new Map<string, ActiveRideSession>();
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

  if (/^\/list\b/i.test(trimmed)) {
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

  if (!/^\/ride\b/i.test(trimmed)) {
    return { handled: false };
  }

  if (/^\/ride\s+clear\b/i.test(trimmed)) {
    deps.sessionStore?.clear(chatId);
    return {
      handled: true,
      replyText: 'Ride context cleared. I have no ride currently in my context.',
    };
  }

  const currentSession = deps.sessionStore?.get(chatId, nowIso);
  if (/^\/ride\s*$/i.test(trimmed)) {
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

  const parsed = await parseRideSetCommand(chatId, trimmed, deps);
  if ('error' in parsed) {
    return {
      handled: true,
      replyText: parsed.error,
    };
  }

  if (!parsed.startIso || !parsed.paceKmh) {
    return {
      handled: true,
      replyText: 'To set a ride, use /ride <name|number> --start <ISO datetime> --pace <kmh>.',
    };
  }

  const prepare = deps.prepareRide ?? defaultPrepareRide;
  const session = await prepare({
    rideName: parsed.rideName,
    startIso: parsed.startIso,
    paceKmh: parsed.paceKmh,
  });

  deps.sessionStore?.set(chatId, session);
  deps.sessionStore?.addRecent(chatId, session.rideName);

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

async function defaultPrepareRide(input: RidePreparationInput): Promise<RidePreparationResult> {
  const context = await loadRideContext(input.rideName);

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
