import { snapToRoute } from '../../spatial/snap-to-route.js';
import type { Coord } from '../../spatial/types.js';
import type { RideContext } from '../../prep/types.js';

export interface PaceCheckResult {
  snappedKm: number;
  distanceFromRouteKm: number;
  expectedTimeIso: string;
  nowIso: string;
  timeInHandMinutes: number;
}

export function paceCheck(
  context: RideContext,
  position: Coord,
  nowIso: string = new Date().toISOString(),
): PaceCheckResult {
  const snapped = snapToRoute(position, context.route.points);
  const expected = findExpectedTimeAtKm(context, snapped.km);
  const now = new Date(nowIso);

  if (Number.isNaN(now.getTime())) {
    throw new TypeError(`Invalid current time: ${nowIso}`);
  }

  const timeInHandMinutes = Math.round((new Date(expected).getTime() - now.getTime()) / 60000);

  return {
    snappedKm: Number(snapped.km.toFixed(2)),
    distanceFromRouteKm: Number(snapped.distance.toFixed(3)),
    expectedTimeIso: expected,
    nowIso,
    timeInHandMinutes,
  };
}

function findExpectedTimeAtKm(context: RideContext, km: number): string {
  if (context.schedule.length === 0) {
    throw new Error('Ride context schedule is empty');
  }

  const next = context.schedule.find((entry) => entry.km >= km);
  const last = context.schedule.at(-1);

  if (!last) {
    throw new Error('Ride context schedule is empty');
  }

  return (next ?? last).expected_time;
}
