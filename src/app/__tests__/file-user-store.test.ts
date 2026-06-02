import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileAppStateStore } from '../file-user-store.js';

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
});