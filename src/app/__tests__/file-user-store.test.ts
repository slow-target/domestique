import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAppStateStoreFromEnv, FileAppStateStore } from '../file-user-store.js';
import { createSecretKeyContextFromEnv } from '../../security/secrets.js';

describe('FileAppStateStore', () => {
  it('persists user documents across instances', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'domestique-state-'));
    const filePath = join(dir, 'state.json');

    try {
      const store1 = new FileAppStateStore(filePath);
      await store1.setTelegramChat('user-1', 'chat-1', '2026-07-01T08:00:00Z');
      await store1.setRwgpsToken('user-1', { refreshToken: 'refresh-1' }, '2026-07-01T08:01:00Z');
      await store1.recordUtterance({
        actorId: 'user-1',
        channel: 'telegram',
        chatId: 'chat-1',
        direction: 'inbound',
        text: 'hello',
        timestampIso: '2026-07-01T08:02:00Z',
      });

      const store2 = new FileAppStateStore(filePath);
      const user = await store2.getUser('user-1');

      expect(user?.telegramChatIds).toEqual(['chat-1']);
      expect(user?.rwgps.refreshToken).toBe('refresh-1');
      expect(user?.conversationHistory).toHaveLength(1);

      const raw = JSON.parse(await readFile(filePath, 'utf8')) as { users: Record<string, unknown> };
      expect(raw.users['user-1']).toBeDefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('encrypts RWGPS secrets at rest when encryption key is set', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'domestique-state-'));
    const filePath = join(dir, 'state.json');

    try {
      const keyContext = createSecretKeyContextFromEnv({ APP_DATA_ENCRYPTION_KEY: 'at-rest-key' });
      const store = new FileAppStateStore(filePath, keyContext);
      await store.setRwgpsToken(
        'user-1',
        {
          accessToken: 'access-plaintext',
          refreshToken: 'refresh-plaintext',
          accountId: '42',
        },
        '2026-07-01T08:01:00Z',
      );

      const rawText = await readFile(filePath, 'utf8');
      expect(rawText.includes('access-plaintext')).toBe(false);
      expect(rawText.includes('refresh-plaintext')).toBe(false);
      expect(rawText.includes('accessTokenEncrypted')).toBe(true);

      const hydrated = await store.getUser('user-1');
      expect(hydrated?.rwgps.accessToken).toBe('access-plaintext');
      expect(hydrated?.rwgps.refreshToken).toBe('refresh-plaintext');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('createAppStateStoreFromEnv', () => {
  it('fails fast in Lambda when no app state backend is configured', async () => {
    await expect(
      createAppStateStoreFromEnv({
        AWS_EXECUTION_ENV: 'AWS_Lambda_nodejs22.x',
      }),
    ).rejects.toThrow(
      'No app state backend configured for Lambda. Set DOMESTIQUE_APP_STATE_TABLE (preferred) or DOMESTIQUE_APP_STATE_FILE.',
    );
  });

  it('allows explicit file backend in Lambda when DOMESTIQUE_APP_STATE_FILE is set', async () => {
    const store = await createAppStateStoreFromEnv({
      AWS_EXECUTION_ENV: 'AWS_Lambda_nodejs22.x',
      DOMESTIQUE_APP_STATE_FILE: './tmp/state.json',
    });

    expect(store).toBeInstanceOf(FileAppStateStore);
  });
});