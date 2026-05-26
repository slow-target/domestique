import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import type { RideContext } from '../../src/prep/types.js';

const CLI = resolve(import.meta.dirname, '..', 'prepare.ts');
const RIDES_DIR = resolve(import.meta.dirname, '..', '..', 'rides');
const VOR200_GPX = resolve(RIDES_DIR, 'vor200', 'rwgps-export.gpx');

function run(args: string[]): { stdout: string; exitCode: number } {
  try {
    const stdout = execFileSync('node', ['--import', 'tsx', CLI, ...args], {
      encoding: 'utf-8',
      cwd: resolve(import.meta.dirname, '..', '..'),
      timeout: 30_000,
    });
    return { stdout, exitCode: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; status?: number };
    return { stdout: e.stdout ?? '', exitCode: e.status ?? 1 };
  }
}

describe('CLI prepare', () => {
  it('--help prints usage and exits 0', () => {
    const { stdout, exitCode } = run(['--help']);
    expect(exitCode).toBe(0);
    expect(stdout).toContain('domestique prepare');
    expect(stdout).toContain('--pace');
  });

  it('missing required flags exits non-zero', () => {
    const { exitCode } = run([]);
    expect(exitCode).not.toBe(0);
  });

  const hasGpx = existsSync(VOR200_GPX);

  it.skipIf(!hasGpx)(
    'end-to-end: prepare VOR200 from GPX',
    () => {
      const testName = '_test-vor200';
      const outDir = resolve(RIDES_DIR, testName);
      const outFile = resolve(outDir, 'context.json');

      // Clean up from previous runs
      if (existsSync(outDir)) rmSync(outDir, { recursive: true });

      const { stdout, exitCode } = run([
        '--gpx', VOR200_GPX,
        '--pace', '25',
        '--start', '2026-04-19T08:00:00Z',
        '--name', testName,
      ]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain('Context written to');

      // Verify output
      expect(existsSync(outFile)).toBe(true);
      const ctx: RideContext = JSON.parse(readFileSync(outFile, 'utf-8'));
      expect(ctx.meta.name).toBe(testName);
      expect(ctx.meta.total_distance_km).toBeGreaterThan(150);
      expect(ctx.meta.total_distance_km).toBeLessThan(250);
      expect(ctx.route.points.length).toBeGreaterThan(10);
      expect(ctx.schedule.length).toBeGreaterThan(10);

      // Clean up
      rmSync(outDir, { recursive: true });
    },
  );
});
