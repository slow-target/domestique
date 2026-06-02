import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export interface SecretKeyContext {
  key: Buffer;
}

export interface PersistedRwgpsSecrets {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  accountId?: string;
  apiKeyEncrypted?: string;
  accessTokenEncrypted?: string;
  refreshTokenEncrypted?: string;
}

export interface RuntimeRwgpsSecrets {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  accountId?: string;
}

const ENCRYPTED_PREFIX = 'enc:v1';

export function createSecretKeyContextFromEnv(env: NodeJS.ProcessEnv = process.env): SecretKeyContext | undefined {
  const input = env.APP_DATA_ENCRYPTION_KEY;
  if (!input) {
    return undefined;
  }

  const key = createHash('sha256').update(input, 'utf8').digest();
  return { key };
}

export function toPersistedRwgpsSecrets(
  runtime: RuntimeRwgpsSecrets,
  keyContext?: SecretKeyContext,
): PersistedRwgpsSecrets {
  if (!keyContext) {
    return {
      apiKey: runtime.apiKey,
      accessToken: runtime.accessToken,
      refreshToken: runtime.refreshToken,
      accountId: runtime.accountId,
    };
  }

  return {
    apiKeyEncrypted: encryptSecret(runtime.apiKey, keyContext),
    accessTokenEncrypted: encryptSecret(runtime.accessToken, keyContext),
    refreshTokenEncrypted: encryptSecret(runtime.refreshToken, keyContext),
    accountId: runtime.accountId,
  };
}

export function fromPersistedRwgpsSecrets(
  persisted: PersistedRwgpsSecrets | undefined,
  keyContext?: SecretKeyContext,
): RuntimeRwgpsSecrets {
  if (!persisted) {
    return {};
  }

  return {
    apiKey: resolveSecretValue(persisted.apiKey, persisted.apiKeyEncrypted, keyContext, 'apiKey'),
    accessToken: resolveSecretValue(persisted.accessToken, persisted.accessTokenEncrypted, keyContext, 'accessToken'),
    refreshToken: resolveSecretValue(persisted.refreshToken, persisted.refreshTokenEncrypted, keyContext, 'refreshToken'),
    accountId: persisted.accountId,
  };
}

function resolveSecretValue(
  plain: string | undefined,
  encrypted: string | undefined,
  keyContext: SecretKeyContext | undefined,
  field: string,
): string | undefined {
  if (encrypted) {
    if (!keyContext) {
      throw new Error(`Encrypted ${field} is present, but APP_DATA_ENCRYPTION_KEY is not configured`);
    }

    return decryptSecret(encrypted, keyContext);
  }

  return plain;
}

function encryptSecret(value: string | undefined, keyContext: SecretKeyContext): string | undefined {
  if (!value) {
    return undefined;
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyContext.key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    ENCRYPTED_PREFIX,
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

function decryptSecret(payload: string, keyContext: SecretKeyContext): string {
  const parts = payload.split(':');
  if (parts.length !== 5 || `${parts[0]}:${parts[1]}` !== ENCRYPTED_PREFIX) {
    throw new Error('Unsupported encrypted secret format');
  }

  const iv = Buffer.from(parts[2], 'base64url');
  const tag = Buffer.from(parts[3], 'base64url');
  const encrypted = Buffer.from(parts[4], 'base64url');

  const decipher = createDecipheriv('aes-256-gcm', keyContext.key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}