import { snapToRoute } from '../../spatial/snap-to-route.js';
import type { Coord } from '../../spatial/types.js';
import type { RideContext } from '../../prep/types.js';

const MAX_PACE_DISTANCE_FROM_ROUTE_KM = 2;

export interface PaceCheckResult {
  snappedKm: number;
  distanceFromRouteKm: number;
  expectedTimeIso: string;
  nowIso: string;
  timeInHandMinutes: number;
  isOffRoute: boolean;
  guardrailReason?: string;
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
  const distanceFromRouteKm = Number(snapped.distance.toFixed(3));
  const isOffRoute = snapped.distance > MAX_PACE_DISTANCE_FROM_ROUTE_KM;

  return {
    snappedKm: Number(snapped.km.toFixed(2)),
    distanceFromRouteKm,
    expectedTimeIso: expected,
    nowIso,
    timeInHandMinutes,
    isOffRoute,
    guardrailReason: isOffRoute
      ? `Position is ${distanceFromRouteKm.toFixed(1)} km from route; pace estimate may be unreliable.`
      : undefined,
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
