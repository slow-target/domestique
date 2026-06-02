import { describe, expect, it, vi } from 'vitest';

describe('lambda-entrypoint', () => {
  it('exports a handler when TELEGRAM_BOT_TOKEN is set', async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = 'entrypoint-token';
    vi.resetModules();

    try {
      const mod = await import('../lambda-entrypoint.js');
      expect(typeof mod.handler).toBe('function');
    } finally {
      if (previous === undefined) {
        delete process.env.TELEGRAM_BOT_TOKEN;
      } else {
        process.env.TELEGRAM_BOT_TOKEN = previous;
      }
    }
  });

  it('fails fast when TELEGRAM_BOT_TOKEN is missing', async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    vi.resetModules();

    try {
      await expect(import('../lambda-entrypoint.js')).rejects.toThrow('TELEGRAM_BOT_TOKEN is required');
    } finally {
      if (previous === undefined) {
        delete process.env.TELEGRAM_BOT_TOKEN;
      } else {
        process.env.TELEGRAM_BOT_TOKEN = previous;
      }
    }
  });
});