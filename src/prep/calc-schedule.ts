import type { RoutePoint } from '../spatial/types.js';

export interface ScheduleEntry {
  km: number;
  expected_time: string; // ISO 8601
  elevation_m: number;
}

export interface Control {
  name: string;
  km: number;
  opens?: string;  // ISO 8601
  closes?: string; // ISO 8601
  type: string;
}

export interface ControlValidation {
  control: Control;
  expected_arrival: string; // ISO 8601
  passes: boolean;
  margin_minutes: number; // positive = time in hand, negative = late
}

export interface ScheduleResult {
  entries: ScheduleEntry[];
  total_distance_km: number;
  total_time_hours: number;
  finish_time: string; // ISO 8601
  control_validations: ControlValidation[];
}

function normalizeStartTime(value: string): string {
  const trimmed = value.trim();

  // Accept shorthand UTC offsets often typed in shells, e.g. +0 / -0.
  if (/[+-]0$/.test(trimmed)) {
    return `${trimmed.slice(0, -2)}Z`;
  }

  // Accept compact numeric offsets, e.g. +0000 / -0530.
  const compactOffsetMatch = /([+-])(\d{2})(\d{2})$/.exec(trimmed);
  if (compactOffsetMatch) {
    const prefix = trimmed.slice(0, -5);
    const [, sign, hh, mm] = compactOffsetMatch;
    return `${prefix}${sign}${hh}:${mm}`;
  }

  return trimmed;
}

/**
 * Build a flat-pace schedule from a simplified route.
 *
 * @param route       - Simplified route with cumulative km.
 * @param paceKmh     - Target pace in km/h.
 * @param startTime   - Ride start time as ISO 8601 string.
 * @param controls    - Optional control points with closing times.
 * @returns Schedule with entries at each route point and control validations.
 */
export function calcSchedule(
  route: RoutePoint[],
  paceKmh: number,
  startTime: string,
  controls: Control[] = [],
): ScheduleResult {
  if (route.length === 0) {
    throw new Error('Cannot build schedule for an empty route');
  }
  if (paceKmh <= 0) {
    throw new Error('Pace must be positive');
  }

  const start = new Date(normalizeStartTime(startTime));
  if (Number.isNaN(start.getTime())) {
    throw new TypeError(`Invalid start time: ${startTime}`);
  }

  const entries: ScheduleEntry[] = route.map((pt) => {
    const hoursFromStart = pt.km / paceKmh;
    const expectedTime = new Date(
      start.getTime() + hoursFromStart * 3_600_000,
    );
    return {
      km: pt.km,
      expected_time: expectedTime.toISOString(),
      elevation_m: pt.ele,
    };
  });

  const lastPoint = route.at(-1) as RoutePoint;
  const totalTimeHours = lastPoint.km / paceKmh;
  const finishTime = new Date(start.getTime() + totalTimeHours * 3_600_000);

  const controlValidations = controls.map((control) => {
    const hoursToControl = control.km / paceKmh;
    const expectedArrival = new Date(
      start.getTime() + hoursToControl * 3_600_000,
    );

    let passes = true;
    let marginMinutes = Infinity;

    if (control.closes) {
      const closes = new Date(control.closes);
      marginMinutes =
        (closes.getTime() - expectedArrival.getTime()) / 60_000;
      passes = marginMinutes >= 0;
    }

    return {
      control,
      expected_arrival: expectedArrival.toISOString(),
      passes,
      margin_minutes: marginMinutes === Infinity ? Infinity : Math.round(marginMinutes),
    };
  });

  return {
    entries,
    total_distance_km: lastPoint.km,
    total_time_hours: totalTimeHours,
    finish_time: finishTime.toISOString(),
    control_validations: controlValidations,
  };
}
