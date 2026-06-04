import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type {
  AppStateStore,
  ConversationEntryDocument,
  FavoriteLocationDocument,
  RideDocument,
  UserDocument,
  UserPreferenceDocument,
} from './user-store.js';
import { InMemoryAppStateStore } from './user-store.js';
import {
  createSecretKeyContextFromEnv,
  fromPersistedRwgpsSecrets,
  toPersistedRwgpsSecrets,
} from '../security/secrets.js';

const DEFAULT_REGION = 'eu-west-2';

export class DynamoDbAppStateStore implements AppStateStore {
  private readonly client: DynamoDBDocumentClient;
  private readonly secretContext;

  constructor(
    private readonly tableName: string,
    options?: {
      region?: string;
      client?: DynamoDBDocumentClient;
    },
  ) {
    this.client =
      options?.client ??
      DynamoDBDocumentClient.from(new DynamoDBClient({ region: options?.region ?? DEFAULT_REGION }), {
        marshallOptions: {
          removeUndefinedValues: true,
        },
      });
    this.secretContext = createSecretKeyContextFromEnv(process.env);
  }

  public async getUser(userId: string): Promise<UserDocument | undefined> {
    const response = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: this.keyFor(userId),
      }),
    );

    return response.Item ? this.fromItem(response.Item) : undefined;
  }

  public async getOrCreateUser(userId: string, nowIso = new Date().toISOString()): Promise<UserDocument> {
    const existing = await this.getUser(userId);
    if (existing) {
      return existing;
    }

    const user = new InMemoryAppStateStore().getOrCreateUser(userId, nowIso);
    await this.saveUser(user);
    return user;
  }

  public async recordUtterance(entry: ConversationEntryDocument): Promise<void> {
    const user = await this.getOrCreateUser(entry.actorId, entry.timestampIso);
    user.updatedAtIso = entry.timestampIso;
    user.conversationHistory = [...user.conversationHistory.slice(-99), entry];
    await this.saveUser(user);
  }

  public async setTelegramChat(userId: string, chatId: string, nowIso = new Date().toISOString()): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    user.updatedAtIso = nowIso;
    if (!user.telegramChatIds.includes(chatId)) {
      user.telegramChatIds = [...user.telegramChatIds, chatId];
    }
    await this.saveUser(user);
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
    const user = await this.getOrCreateUser(userId, nowIso);
    user.updatedAtIso = nowIso;
    user.rwgps = {
      ...user.rwgps,
      ...input,
    };
    await this.saveUser(user);
  }

  public async updatePreferences(
    userId: string,
    updater: (preferences: UserPreferenceDocument) => UserPreferenceDocument,
    nowIso = new Date().toISOString(),
  ): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    user.preferences = updater(user.preferences);
    user.updatedAtIso = nowIso;
    await this.saveUser(user);
  }

  public async upsertFavoriteLocation(
    userId: string,
    location: FavoriteLocationDocument,
    nowIso = new Date().toISOString(),
  ): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    const existingIndex = user.favoriteLocations.findIndex((entry) => entry.name === location.name);
    if (existingIndex >= 0) {
      user.favoriteLocations = user.favoriteLocations.map((entry, index) => (index === existingIndex ? location : entry));
    } else {
      user.favoriteLocations = [...user.favoriteLocations, location];
    }
    user.updatedAtIso = nowIso;
    await this.saveUser(user);
  }

  public async setActiveRide(userId: string, ride: RideDocument, nowIso = new Date().toISOString()): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    // Deactivate any previously active ride
    user.rides = user.rides.map((r) => (r.status === 'active' ? { ...r, status: 'archived' as const, updatedAtIso: nowIso } : r));
    user.rides = [ride, ...user.rides.filter((entry) => entry.rideName !== ride.rideName)];
    user.activeRideName = ride.rideName;
    user.activeRideExpiresAtIso = ride.activeUntilIso;
    user.updatedAtIso = nowIso;
    await this.saveUser(user);
  }

  public async clearActiveRide(userId: string, rideName: string, nowIso = new Date().toISOString()): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    user.rides = user.rides.map((ride) => (ride.rideName === rideName ? { ...ride, status: 'archived', updatedAtIso: nowIso } : ride));
    if (user.activeRideName === rideName) {
      user.activeRideName = undefined;
      user.activeRideExpiresAtIso = undefined;
    }
    user.updatedAtIso = nowIso;
    await this.saveUser(user);
  }

  public async saveRideContext(userId: string, rideName: string, context: Record<string, unknown>, nowIso = new Date().toISOString()): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    const existing = user.rides.find((r) => r.rideName === rideName);
    if (existing) {
      existing.context = context;
      existing.updatedAtIso = nowIso;
    } else {
      user.rides = [{ rideName, status: 'active', createdAtIso: nowIso, updatedAtIso: nowIso, context }, ...user.rides];
    }
    user.updatedAtIso = nowIso;
    await this.saveUser(user);
  }

  public async getRideContext(userId: string, rideName: string): Promise<Record<string, unknown> | undefined> {
    const user = await this.getUser(userId);
    const ride = user?.rides.find((r) => r.rideName === rideName);
    return ride?.context;
  }

  public async updateLocation(userId: string, lat: number, lon: number, nowIso = new Date().toISOString()): Promise<void> {
    const user = await this.getOrCreateUser(userId, nowIso);
    user.lastKnownLocation = { lat, lon, updatedAtIso: nowIso };
    user.updatedAtIso = nowIso;
    await this.saveUser(user);
  }

  private keyFor(userId: string): { userId: string } {
    return { userId };
  }

  private readLocationField(value: unknown): { lat: number; lon: number; updatedAtIso: string } | undefined {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      if (typeof obj.lat === 'number' && typeof obj.lon === 'number' && typeof obj.updatedAtIso === 'string') {
        return { lat: obj.lat, lon: obj.lon, updatedAtIso: obj.updatedAtIso };
      }
    }
    return undefined;
  }

  private fromItem(item: Record<string, unknown>): UserDocument {
    return {
      userId: readString(item.userId, 'unknown-user'),
      createdAtIso: readString(item.createdAtIso, new Date().toISOString()),
      updatedAtIso: readString(item.updatedAtIso, new Date().toISOString()),
      activeRideName: typeof item.activeRideName === 'string' ? item.activeRideName : undefined,
      activeRideExpiresAtIso: typeof item.activeRideExpiresAtIso === 'string' ? item.activeRideExpiresAtIso : undefined,
      lastKnownLocation: this.readLocationField(item.lastKnownLocation),
      telegramChatIds: readStringArray(item.telegramChatIds),
      rwgps: fromPersistedRwgpsSecrets(readObject(item.rwgps), this.secretContext),
      preferences: readObject(item.preferences, { instructionNotes: [] }),
      favoriteLocations: readArray(item.favoriteLocations),
      rides: readArray(item.rides),
      conversationHistory: readArray(item.conversationHistory),
    };
  }

  private async saveUser(user: UserDocument): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          ...user,
          rwgps: toPersistedRwgpsSecrets(user.rwgps, this.secretContext),
          userId: user.userId,
        },
      }),
    );
  }
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function readObject<T extends Record<string, unknown>>(value: unknown, fallback: T = {} as T): T {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : fallback;
}

function readArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function createAppStateStoreFromEnv(env: NodeJS.ProcessEnv = process.env): AppStateStore {
  const tableName = env.DOMESTIQUE_APP_STATE_TABLE ?? env.APP_STATE_TABLE;
  if (!tableName) {
    return new InMemoryAppStateStore();
  }

  return new DynamoDbAppStateStore(tableName, {
    region: env.AWS_REGION ?? env.DOMESTIQUE_AWS_REGION ?? DEFAULT_REGION,
  });
}