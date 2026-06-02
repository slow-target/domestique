import { describe, expect, it } from 'vitest';
import {
  createSecretKeyContextFromEnv,
  fromPersistedRwgpsSecrets,
  toPersistedRwgpsSecrets,
} from '../secrets.js';

describe('secrets protection', () => {
  it('encrypts and decrypts RWGPS tokens with APP_DATA_ENCRYPTION_KEY', () => {
    const keyContext = createSecretKeyContextFromEnv({ APP_DATA_ENCRYPTION_KEY: 'test-key' });

    const stored = toPersistedRwgpsSecrets(
      {
        accessToken: 'access-1',
        refreshToken: 'refresh-1',
        accountId: '42',
      },
      keyContext,
    );

    expect(stored.accessToken).toBeUndefined();
    expect(stored.refreshToken).toBeUndefined();
    expect(stored.accessTokenEncrypted?.startsWith('enc:v1:')).toBe(true);

    const runtime = fromPersistedRwgpsSecrets(stored, keyContext);
    expect(runtime.accessToken).toBe('access-1');
    expect(runtime.refreshToken).toBe('refresh-1');
    expect(runtime.accountId).toBe('42');
  });

  it('throws when encrypted values exist but key is missing', () => {
    expect(() =>
      fromPersistedRwgpsSecrets(
        {
          accessTokenEncrypted: 'enc:v1:x:y:z',
        },
      ),
    ).toThrow('APP_DATA_ENCRYPTION_KEY');
  });
});