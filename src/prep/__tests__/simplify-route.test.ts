import { describe, it, expect } from 'vitest';
import { simplifyRoute } from '../simplify-route.js';

/* eslint-disable @typescript-eslint/no-non-null-assertion */

describe('simplifyRoute', () => {
  /** Generate a straight-line route with some noise. */
  function makeStraightLine(n: number) {
    const points = [];
    for (let i = 0; i < n; i++) {
      points.push({
        lat: 51.0,
        lon: -1.0 + (i / n) * 2, // -1 to +1 degrees
        ele: 0,
      });
    }
    return points;
  }

  it('reduces point count on a straight line', () => {
    const raw = makeStraightLine(1000);
    const simplified = simplifyRoute(raw, 0.02);
    // A straight line should simplify to just 2 points (start + end)
    expect(simplified.length).toBeLessThan(raw.length);
    expect(simplified.length).toBe(2);
  });

  it('cumulative km is monotonically increasing', () => {
    // Add some variation so points are retained
    const points = [];
    for (let i = 0; i < 100; i++) {
      points.push({
        lat: 51.0 + Math.sin(i / 5) * 0.01,
        lon: -1.0 + (i / 100) * 2,
        ele: i * 3,
      });
    }
    const simplified = simplifyRoute(points, 0.01);

    for (let i = 1; i < simplified.length; i++) {
      expect(simplified[i]!.km).toBeGreaterThan(simplified[i - 1]!.km);
    }
  });

  it('first point km=0, last point km ≈ total distance', () => {
    const raw = makeStraightLine(100);
    const simplified = simplifyRoute(raw, 0.02);
    expect(simplified[0]?.km).toBe(0);
    // 2 degrees of longitude at lat 51 ≈ 139 km
    const last = simplified[simplified.length - 1];
    expect(last?.km).toBeGreaterThan(100);
    expect(last?.km).toBeLessThan(200);
  });

  it('handles single-point input', () => {
    const result = simplifyRoute([{ lat: 51, lon: 0, ele: 100 }]);
    expect(result).toHaveLength(1);
    expect(result[0]?.km).toBe(0);
  });

  it('handles two-point input', () => {
    const result = simplifyRoute([
      { lat: 51, lon: 0, ele: 0 },
      { lat: 51, lon: 1, ele: 50 },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0]?.km).toBe(0);
    expect(result[1]?.km).toBeGreaterThan(0);
  });
});
