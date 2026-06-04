export type MaybePromise<T> = T | Promise<T>;

export interface UserPreferenceDocument {
  responseStyle?: string;
  voiceMode?: 'on' | 'off' | 'both';
  instructionNotes: string[];
}

export interface FavoriteLocationDocument {
  name: string;
  lat: number;
  lon: number;
  notes?: string;
}

export interface RideContextDocument {
  [key: string]: unknown;
}

export interface RideDocument {
  rideName: string;
  status: 'active' | 'completed' | 'archived';
  createdAtIso: string;
  updatedAtIso: string;
  activeUntilIso?: string;
  context?: RideContextDocument;
}

export interface ConversationEntryDocument {
  actorId: string;
  channel: 'telegram' | 'api';
  direction: 'inbound' | 'outbound';
  chatId?: string;
  rideName?: string;
  text?: string;
  timestampIso: string;
}

export interface LastKnownLocationDocument {
  lat: number;
  lon: number;
  updatedAtIso: string;
}

export interface UserDocument {
  userId: string;
  createdAtIso: string;
  updatedAtIso: string;
  activeRideName?: string;
  activeRideExpiresAtIso?: string;
  lastKnownLocation?: LastKnownLocationDocument;
  telegramChatIds: string[];
  rwgps: {
    apiKey?: string;
    accessToken?: string;
    refreshToken?: string;
    accountId?: string;
    displayName?: string;
    metricUnits?: boolean;
    timeZone?: string;
    favouriteRouteIds?: number[];
  };
  preferences: UserPreferenceDocument;
  favoriteLocations: FavoriteLocationDocument[];
  rides: RideDocument[];
  conversationHistory: ConversationEntryDocument[];
}

export interface AppStateStore {
  getUser(userId: string): MaybePromise<UserDocument | undefined>;
  getOrCreateUser(userId: string, nowIso?: string): MaybePromise<UserDocument>;
  recordUtterance(entry: ConversationEntryDocument): MaybePromise<void>;
  setTelegramChat(userId: string, chatId: string, nowIso?: string): MaybePromise<void>;
  setRwgpsToken(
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
    nowIso?: string,
  ): MaybePromise<void>;
  updatePreferences(userId: string, updater: (preferences: UserPreferenceDocument) => UserPreferenceDocument, nowIso?: string): MaybePromise<void>;
  upsertFavoriteLocation(userId: string, location: FavoriteLocationDocument, nowIso?: string): MaybePromise<void>;
  setActiveRide(userId: string, ride: RideDocument, nowIso?: string): MaybePromise<void>;
  clearActiveRide(userId: string, rideName: string, nowIso?: string): MaybePromise<void>;
  saveRideContext(userId: string, rideName: string, context: RideContextDocument, nowIso?: string): MaybePromise<void>;
  getRideContext(userId: string, rideName: string): MaybePromise<RideContextDocument | undefined>;
  updateLocation(userId: string, lat: number, lon: number, nowIso?: string): MaybePromise<void>;
}

export class InMemoryAppStateStore implements AppStateStore {
  private readonly users = new Map<string, UserDocument>();

  public getUser(userId: string): UserDocument | undefined {
    return this.users.get(userId);
  }

  public getOrCreateUser(userId: string, nowIso = new Date().toISOString()): UserDocument {
    const existing = this.users.get(userId);
    if (existing) {
      return existing;
    }

    const user = createEmptyUserDocument(userId, nowIso);

    this.users.set(userId, user);
    return user;
  }

  public recordUtterance(entry: ConversationEntryDocument): void {
    const user = this.getOrCreateUser(entry.actorId, entry.timestampIso);
    user.updatedAtIso = entry.timestampIso;
    user.conversationHistory = [...user.conversationHistory.slice(-99), entry];
  }

  public setTelegramChat(userId: string, chatId: string, nowIso = new Date().toISOString()): void {
    const user = this.getOrCreateUser(userId, nowIso);
    user.updatedAtIso = nowIso;
    if (!user.telegramChatIds.includes(chatId)) {
      user.telegramChatIds = [...user.telegramChatIds, chatId];
    }
  }

  public setRwgpsToken(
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
  ): void {
    const user = this.getOrCreateUser(userId, nowIso);
    user.updatedAtIso = nowIso;
    user.rwgps = {
      ...user.rwgps,
      ...input,
    };
  }

  public updatePreferences(
    userId: string,
    updater: (preferences: UserPreferenceDocument) => UserPreferenceDocument,
    nowIso = new Date().toISOString(),
  ): void {
    const user = this.getOrCreateUser(userId, nowIso);
    user.preferences = updater(user.preferences);
    user.updatedAtIso = nowIso;
  }

  public upsertFavoriteLocation(
    userId: string,
    location: FavoriteLocationDocument,
    nowIso = new Date().toISOString(),
  ): void {
    const user = this.getOrCreateUser(userId, nowIso);
    const existingIndex = user.favoriteLocations.findIndex((entry) => entry.name === location.name);
    if (existingIndex >= 0) {
      user.favoriteLocations = user.favoriteLocations.map((entry, index) => (index === existingIndex ? location : entry));
    } else {
      user.favoriteLocations = [...user.favoriteLocations, location];
    }
    user.updatedAtIso = nowIso;
  }

  public setActiveRide(userId: string, ride: RideDocument, nowIso = new Date().toISOString()): void {
    const user = this.getOrCreateUser(userId, nowIso);
    // Deactivate any previously active ride
    user.rides = user.rides.map((r) => (r.status === 'active' ? { ...r, status: 'archived' as const, updatedAtIso: nowIso } : r));
    user.rides = [ride, ...user.rides.filter((entry) => entry.rideName !== ride.rideName)];
    user.activeRideName = ride.rideName;
    user.activeRideExpiresAtIso = ride.activeUntilIso;
    user.updatedAtIso = nowIso;
  }

  public clearActiveRide(userId: string, rideName: string, nowIso = new Date().toISOString()): void {
    const user = this.getOrCreateUser(userId, nowIso);
    user.rides = user.rides.map((ride) => (ride.rideName === rideName ? { ...ride, status: 'archived', updatedAtIso: nowIso } : ride));
    if (user.activeRideName === rideName) {
      user.activeRideName = undefined;
      user.activeRideExpiresAtIso = undefined;
    }
    user.updatedAtIso = nowIso;
  }

  public saveRideContext(userId: string, rideName: string, context: RideContextDocument, nowIso = new Date().toISOString()): void {
    const user = this.getOrCreateUser(userId, nowIso);
    const existing = user.rides.find((r) => r.rideName === rideName);
    if (existing) {
      existing.context = context;
      existing.updatedAtIso = nowIso;
    } else {
      user.rides = [{ rideName, status: 'active', createdAtIso: nowIso, updatedAtIso: nowIso, context }, ...user.rides];
    }
    user.updatedAtIso = nowIso;
  }

  public getRideContext(userId: string, rideName: string): RideContextDocument | undefined {
    const user = this.users.get(userId);
    const ride = user?.rides.find((r) => r.rideName === rideName);
    return ride?.context;
  }

  public updateLocation(userId: string, lat: number, lon: number, nowIso = new Date().toISOString()): void {
    const user = this.getOrCreateUser(userId, nowIso);
    user.lastKnownLocation = { lat, lon, updatedAtIso: nowIso };
    user.updatedAtIso = nowIso;
  }
}

export function createEmptyUserDocument(userId: string, nowIso = new Date().toISOString()): UserDocument {
  return {
    userId,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    telegramChatIds: [],
    rwgps: {},
    preferences: {
      instructionNotes: [],
    },
    favoriteLocations: [],
    rides: [],
    conversationHistory: [],
  };
}