/** A geographic coordinate (WGS84). */
export interface Coord {
  lat: number;
  lon: number;
}

/** A point on a route with elevation and cumulative distance. */
export interface RoutePoint extends Coord {
  ele: number;
  km: number;
}

/** Result of snapping a coordinate to a route. */
export interface SnapResult {
  /** Nearest point on the route polyline. */
  point: Coord;
  /** Cumulative distance along the route in km. */
  km: number;
  /** Perpendicular distance from the input point to the route in km. */
  distance: number;
  /** Index of the route segment the point snapped to. */
  segmentIndex: number;
}
