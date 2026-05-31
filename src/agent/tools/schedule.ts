import { snapToRoute } from '../../spatial/snap-to-route.js';
import type { Coord } from '../../spatial/types.js';
import type { RideContext } from '../../prep/types.js';

export interface ScheduleLookupResult {
  name: string;
  km: number;
  expectedArrivalIso: string;
  closesIso?: string;
  marginMinutes?: number;
}

export function upcomingControls(
  context: RideContext,
  position: Coord,
  limit: number = 3,
): ScheduleLookupResult[] {
  const snapped = snapToRoute(position, context.route.points);

  const validations = context.control_validations
    .filter((validation) => validation.control.km >= snapped.km)
    .sort((a, b) => a.control.km - b.control.km)
    .slice(0, limit)
    .map((validation) => ({
      name: validation.control.name,
      km: Number(validation.control.km.toFixed(2)),
      expectedArrivalIso: validation.expected_arrival,
      closesIso: validation.control.closes,
      marginMinutes:
        Number.isFinite(validation.margin_minutes) ? validation.margin_minutes : undefined,
    }));

  if (validations.length > 0) {
    return validations;
  }

  return context.controls
    .filter((control) => control.km >= snapped.km)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit)
    .map((control) => ({
      name: control.name,
      km: Number(control.km.toFixed(2)),
      expectedArrivalIso: estimateArrival(context, control.km),
      closesIso: control.closes,
    }));
}

function estimateArrival(context: RideContext, km: number): string {
  const next = context.schedule.find((entry) => entry.km >= km);
  const last = context.schedule.at(-1);

  if (!last) {
    throw new Error('Ride context schedule is empty');
  }

  return (next ?? last).expected_time;
}
