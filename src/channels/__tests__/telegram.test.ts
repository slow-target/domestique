import { describe, expect, it } from 'vitest';
import { normalizeTelegramUpdate, parseRideName } from '../telegram.js';

describe('telegram helpers', () => {
  it('normalizes message text and location', () => {
    const normalized = normalizeTelegramUpdate({
      update_id: 1,
      message: {
        date: 1_717_000_000,
        chat: { id: 12345 },
        text: 'ride:club-100k how am i doing?',
        location: { latitude: 51.2, longitude: -2.5 },
      },
    });

    expect(normalized).not.toBeNull();
    expect(normalized?.chatId).toBe('12345');
    expect(normalized?.lat).toBe(51.2);
    expect(normalized?.lon).toBe(-2.5);
  });

  it('extracts ride token from text', () => {
    expect(parseRideName('please check ride:vor200')).toBe('vor200');
    expect(parseRideName('route=club-100k status')).toBe('club-100k');
    expect(parseRideName('no tag here')).toBeUndefined();
  });
});
