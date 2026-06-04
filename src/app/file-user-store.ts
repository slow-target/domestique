import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type {
  AppStateStore,
  ConversationEntryDocument,
  FavoriteLocationDocument,
  RideDocument,
  UserDocument,
  UserPreferenceDocument,
} from './user-store.js';
import { createEmptyUserDocument, InMemoryAppStateStore } from './user-store.js';
import {
  createSecretKeyContextFromEnv,
  fromPersistedRwgpsSecrets,
  toPersistedRwgpsSecrets,
  type PersistedRwgpsSecrets,
} from '../security/secrets.js';

interface AppStateFileFormat {
  users: Record<string, PersistedUserDocument>;
}

interface PersistedUserDocument extends Omit<UserDocument, 'rwgps'> {
  rwgps: PersistedRwgpsSecrets;
}

const DEFAULT_STATE_FILE = resolve(process.cwd(), 'data', 'domestique-state.json');

export class FileAppStateStore implements AppStateStore {
  public constructor(
    private readonly filePath: string = DEFAULT_STATE_FILE,
    private readonly secretContext = createSecretKeyContextFromEnv(),
  ) {}

  public async getUser(userId: string): Promise<UserDocument | undefined> {
    const state = await this.readState();
    const persisted = state.users[userId];
    return persisted ? this.toRuntimeUser(persisted) : undefined;
  }

  public async getOrCreateUser(userId: string, nowIso = new Date().toISOString()): Promise<UserDocument> {
    const state = await this.readState();
    const existing = state.users[userId];
    if (existing) {
      return this.toRuntimeUser(existing);
    }

    const user = createEmptyUserDocument(userId, nowIso);
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
    return user;
  }

  public async recordUtterance(entry: ConversationEntryDocument): Promise<void> {
    const state = await this.readState();
    const user = state.users[entry.actorId]
      ? this.toRuntimeUser(state.users[entry.actorId])
      : createEmptyUserDocument(entry.actorId, entry.timestampIso);
    user.updatedAtIso = entry.timestampIso;
    user.conversationHistory = [...user.conversationHistory.slice(-99), entry];
    state.users[entry.actorId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async setTelegramChat(userId: string, chatId: string, nowIso = new Date().toISOString()): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    user.updatedAtIso = nowIso;
    if (!user.telegramChatIds.includes(chatId)) {
      user.telegramChatIds = [...user.telegramChatIds, chatId];
    }
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async setRwgpsToken(
    userId: string,
    input: {
      apiKey?: string;
      accessToken?: string;
      refreshToken?: string;
      accountId?: string;
      displayName?: string;
      metricUnits?: boolean;
      timeZone?: string;
      favouriteRouteIds?: number[];
    },
    nowIso = new Date().toISOString(),
  ): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    user.updatedAtIso = nowIso;
    user.rwgps = {
      ...user.rwgps,
      ...input,
    };
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async updatePreferences(
    userId: string,
    updater: (preferences: UserPreferenceDocument) => UserPreferenceDocument,
    nowIso = new Date().toISOString(),
  ): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    user.preferences = updater(user.preferences);
    user.updatedAtIso = nowIso;
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async upsertFavoriteLocation(
    userId: string,
    location: FavoriteLocationDocument,
    nowIso = new Date().toISOString(),
  ): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    const existingIndex = user.favoriteLocations.findIndex((entry) => entry.name === location.name);
    if (existingIndex >= 0) {
      user.favoriteLocations = user.favoriteLocations.map((entry, index) => (index === existingIndex ? location : entry));
    } else {
      user.favoriteLocations = [...user.favoriteLocations, location];
    }
    user.updatedAtIso = nowIso;
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async setActiveRide(userId: string, ride: RideDocument, nowIso = new Date().toISOString()): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    // Deactivate any previously active ride
    user.rides = user.rides.map((r) => (r.status === 'active' ? { ...r, status: 'archived' as const, updatedAtIso: nowIso } : r));
    user.rides = [ride, ...user.rides.filter((entry) => entry.rideName !== ride.rideName)];
    user.activeRideName = ride.rideName;
    user.activeRideExpiresAtIso = ride.activeUntilIso;
    user.updatedAtIso = nowIso;
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async clearActiveRide(userId: string, rideName: string, nowIso = new Date().toISOString()): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    user.rides = user.rides.map((ride) => (ride.rideName === rideName ? { ...ride, status: 'archived', updatedAtIso: nowIso } : ride));
    if (user.activeRideName === rideName) {
      user.activeRideName = undefined;
      user.activeRideExpiresAtIso = undefined;
    }
    user.updatedAtIso = nowIso;
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async saveRideContext(userId: string, rideName: string, context: Record<string, unknown>, nowIso = new Date().toISOString()): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    const existing = user.rides.find((r) => r.rideName === rideName);
    if (existing) {
      existing.context = context;
      existing.updatedAtIso = nowIso;
    } else {
      user.rides = [{ rideName, status: 'active', createdAtIso: nowIso, updatedAtIso: nowIso, context }, ...user.rides];
    }
    user.updatedAtIso = nowIso;
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  public async getRideContext(userId: string, rideName: string): Promise<Record<string, unknown> | undefined> {
    const state = await this.readState();
    const persisted = state.users[userId];
    if (!persisted) return undefined;
    const user = this.toRuntimeUser(persisted);
    const ride = user.rides.find((r) => r.rideName === rideName);
    return ride?.context;
  }

  public async updateLocation(userId: string, lat: number, lon: number, nowIso = new Date().toISOString()): Promise<void> {
    const state = await this.readState();
    const user = state.users[userId]
      ? this.toRuntimeUser(state.users[userId])
      : createEmptyUserDocument(userId, nowIso);
    user.lastKnownLocation = { lat, lon, updatedAtIso: nowIso };
    user.updatedAtIso = nowIso;
    state.users[userId] = this.toPersistedUser(user);
    await this.writeState(state);
  }

  private async readState(): Promise<AppStateFileFormat> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppStateFileFormat>;
      return {
        users: parsed.users ?? {},
      };
    } catch {
      return { users: {} };
    }
  }

  private async writeState(state: AppStateFileFormat): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    await rename(tempPath, this.filePath);
  }

  private toPersistedUser(user: UserDocument): PersistedUserDocument {
    return {
      ...user,
      rwgps: toPersistedRwgpsSecrets(user.rwgps, this.secretContext),
    };
  }

  private toRuntimeUser(user: PersistedUserDocument): UserDocument {
    return {
      ...user,
      rwgps: fromPersistedRwgpsSecrets(user.rwgps, this.secretContext),
    };
  }
}

export async function createAppStateStoreFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<AppStateStore> {
  if (env.NODE_ENV === 'test') {
    return new InMemoryAppStateStore();
  }

  const stateFile = env.DOMESTIQUE_APP_STATE_FILE?.trim();
  if (stateFile) {
    return new FileAppStateStore(resolve(process.cwd(), stateFile), createSecretKeyContextFromEnv(env));
  }

  const dynamoTable = (env.DOMESTIQUE_APP_STATE_TABLE ?? env.APP_STATE_TABLE)?.trim();
  if (dynamoTable) {
    const { DynamoDbAppStateStore } = await import('./dynamodb-user-store.js');
    return new DynamoDbAppStateStore(dynamoTable, {
      region: env.AWS_REGION ?? env.DOMESTIQUE_AWS_REGION ?? 'eu-west-2',
    });
  }

  if (isLambdaRuntime(env)) {
    throw new Error(
      'No app state backend configured for Lambda. Set DOMESTIQUE_APP_STATE_TABLE (preferred) or DOMESTIQUE_APP_STATE_FILE.',
    );
  }

  return new FileAppStateStore();
}

function isLambdaRuntime(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.AWS_EXECUTION_ENV || env.AWS_LAMBDA_FUNCTION_NAME || env.LAMBDA_TASK_ROOT);
}