import type { RoutePoint } from '../spatial/types.js';
import type { ScheduleEntry, Control, ControlValidation } from './calc-schedule.js';

export interface ServicePoint {
  name: string;
  type: string;
  lat: number;
  lon: number;
  km: number;
  distance_from_route_m: number;
  opening_hours?: string;
  phone?: string;
  website?: string;
  notes?: string;
}

export interface RideContext {
  meta: {
    name: string;
    rwgps_url?: string;
    gpx_file?: string;
    target_pace_kmh: number;
    start_time: string;
    total_distance_km: number;
    total_elevation_m: number;
    total_time_hours: number;
    finish_time: string;
  };
  route: {
    points: RoutePoint[];
  };
  schedule: ScheduleEntry[];
  controls: Control[];
  control_validations: ControlValidation[];
  services: {
    food: ServicePoint[];
    bike_shops: ServicePoint[];
    stations: ServicePoint[];
    water: ServicePoint[];
    toilets: ServicePoint[];
  };
}
