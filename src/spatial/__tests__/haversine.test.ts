import { describe, it, expect } from 'vitest';
import { haversine } from '../haversine.js';

describe('haversine', () => {
  it('London to Paris ≈ 343 km', () => {
    const london = { lat: 51.5074, lon: -0.1278 };
    const paris = { lat: 48.8566, lon: 2.3522 };
    const dist = haversine(london, paris);
    expect(dist).toBeCloseTo(343, -1); // within ±5 km
  });

  it('same point → 0', () => {
    const p = { lat: 51.5074, lon: -0.1278 };
    expect(haversine(p, p)).toBe(0);
  });

  it('antipodal points ≈ 20015 km (half circumference)', () => {
    const a = { lat: 0, lon: 0 };
    const b = { lat: 0, lon: 180 };
    const dist = haversine(a, b);
    expect(dist).toBeCloseTo(20015, -2); // within ±50 km
  });

  it('short distance: 1 degree latitude ≈ 111 km', () => {
    const a = { lat: 0, lon: 0 };
    const b = { lat: 1, lon: 0 };
    const dist = haversine(a, b);
    expect(dist).toBeCloseTo(111.2, 0); // within ±0.5 km
  });
});
