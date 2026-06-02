import { describe, expect, it } from 'vitest';
import { InMemoryAppStateStore } from '../../app/user-store.js';
import { applyDetectedPreferenceUpdate, detectPreferenceUpdate } from '../preferences.js';

describe('preferences detection', () => {
  it('detects concise and detailed style preferences', () => {
    expect(detectPreferenceUpdate('please keep responses concise')?.responseStyle).toBe('concise');
    expect(detectPreferenceUpdate('give me a detailed explanation')?.responseStyle).toBe('detailed');
  });

  it('detects sticky instruction notes', () => {
    const detected = detectPreferenceUpdate('remember include distance in km');
    expect(detected?.instructionNote).toBe('remember include distance in km');
  });

  it('updates user preferences in the app state store', async () => {
    const store = new InMemoryAppStateStore();

    const updated = await applyDetectedPreferenceUpdate(
      store,
      'user-1',
      'please always include ETA in every answer',
      '2026-07-01T08:00:00Z',
    );

    expect(updated?.instructionNote).toContain('include ETA');
    const user = store.getUser('user-1');
    expect(user?.preferences.instructionNotes).toContain('please always include ETA in every answer');
  });
});