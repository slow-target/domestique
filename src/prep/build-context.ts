import type { RoutePoint } from '../spatial/types.js';
import type { ScheduleResult, Control } from './calc-schedule.js';
import type { RideContext, ServicePoint } from './types.js';

export interface BuildContextOptions {
  name: string;
  rwgpsUrl?: string;
  gpxFile?: string;
  route: RoutePoint[];
  schedule: ScheduleResult;
  controls?: Control[];
  services?: {
    food: ServicePoint[];
    bike_shops: ServicePoint[];
    stations: ServicePoint[];
    water: ServicePoint[];
    toilets: ServicePoint[];
  };
}

/**
 * Bundle route, schedule, and services into a single RideContext.
 */
export function buildContext(opts: BuildContextOptions): RideContext {
  const totalElevation = computeTotalAscent(opts.route);

  return {
    meta: {
      name: opts.name,
      rwgps_url: opts.rwgpsUrl,
      gpx_file: opts.gpxFile,
      target_pace_kmh: opts.schedule.total_distance_km / opts.schedule.total_time_hours,
      start_time: opts.schedule.entries[0]?.expected_time ?? '',
      total_distance_km: opts.schedule.total_distance_km,
      total_elevation_m: totalElevation,
      total_time_hours: opts.schedule.total_time_hours,
      finish_time: opts.schedule.finish_time,
    },
    route: {
      points: opts.route,
    },
    schedule: opts.schedule.entries,
    controls: opts.controls ?? [],
    control_validations: opts.schedule.control_validations,
    services: opts.services ?? {
      food: [],
      bike_shops: [],
      stations: [],
      water: [],
      toilets: [],
    },
  };
}

function computeTotalAscent(route: RoutePoint[]): number {
  let ascent = 0;
  for (let i = 1; i < route.length; i++) {
    const diff = (route[i] as RoutePoint).ele - (route[i - 1] as RoutePoint).ele;
    if (diff > 0) ascent += diff;
  }
  return Math.round(ascent);
}
