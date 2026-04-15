import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseGpx } from '../parse-gpx.js';
import { simplifyRoute } from '../simplify-route.js';

/* eslint-disable @typescript-eslint/no-non-null-assertion */

const VOR200_GPX = resolve(
  new URL('.', import.meta.url).pathname,
  '../../..',
  'rides/vor200/rwgps-export.gpx',
);

const hasFixture = existsSync(VOR200_GPX);

describe.skipIf(!hasFixture)('integration: VOR200 GPX → simplified route', () => {
  it('parses and simplifies to a sane distance (~200 km)', () => {
    const xml = readFileSync(VOR200_GPX, 'utf-8');
    const raw = parseGpx(xml);
    expect(raw.length).toBeGreaterThan(100);

    const simplified = simplifyRoute(raw, 0.02);
    expect(simplified.length).toBeLessThan(raw.length);
    expect(simplified.length).toBeGreaterThan(10);

    const totalKm = simplified[simplified.length - 1]!.km;
    // VOR200 is roughly 200 km
    expect(totalKm).toBeGreaterThan(150);
    expect(totalKm).toBeLessThan(250);
  });
});
