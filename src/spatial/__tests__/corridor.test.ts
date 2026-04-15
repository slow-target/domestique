import { describe, it, expect } from 'vitest';
import { filterWithinCorridor } from '../corridor.js';
import type { Coord, RoutePoint } from '../types.js';

describe('filterWithinCorridor', () => {
  // Simple route: straight line from (51, -1) to (51, 1)
  const route: RoutePoint[] = [
    { lat: 51.0, lon: -1.0, ele: 0, km: 0 },
    { lat: 51.0, lon: 0.0, ele: 0, km: 69.4 },
    { lat: 51.0, lon: 1.0, ele: 0, km: 138.8 },
  ];

  it('includes points inside the corridor', () => {
    const points: Coord[] = [
      { lat: 51.01, lon: 0.0 }, // ~1.1 km north — inside 5 km corridor
    ];
    const result = filterWithinCorridor(points, route, 5);
    expect(result).toHaveLength(1);
  });

  it('excludes points outside the corridor', () => {
    const points: Coord[] = [
      { lat: 52.0, lon: 0.0 }, // ~111 km north — way outside
    ];
    const result = filterWithinCorridor(points, route, 5);
    expect(result).toHaveLength(0);
  });

  it('handles mixed in/out points', () => {
    const points: Coord[] = [
      { lat: 51.01, lon: 0.0 },  // ~1.1 km — inside
      { lat: 52.0, lon: 0.0 },   // ~111 km — outside
      { lat: 51.03, lon: 0.0 },  // ~3.3 km — inside
    ];
    const result = filterWithinCorridor(points, route, 5);
    expect(result).toHaveLength(2);
  });

  it('preserves original point type', () => {
    interface NamedPoint extends Coord {
      name: string;
    }
    const points: NamedPoint[] = [
      { lat: 51.01, lon: 0.0, name: 'café' },
    ];
    const result = filterWithinCorridor(points, route, 5);
    expect(result[0]?.name).toBe('café');
  });

  it('empty route returns empty', () => {
    const result = filterWithinCorridor([{ lat: 51, lon: 0 }], [], 5);
    expect(result).toHaveLength(0);
  });

  it('empty points returns empty', () => {
    const result = filterWithinCorridor([], route, 5);
    expect(result).toHaveLength(0);
  });
});
