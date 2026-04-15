import { describe, it, expect } from 'vitest';
import { name } from '../index.js';

describe('domestique', () => {
  it('exports project name', () => {
    expect(name).toBe('domestique');
  });
});
