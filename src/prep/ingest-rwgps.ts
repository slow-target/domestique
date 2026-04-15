interface Trackpoint {
  lat: number;
  lon: number;
  ele: number;
}

interface RwgpsTrackPoint {
  x: number; // lon
  y: number; // lat
  e: number; // elevation in metres
}

interface RwgpsRouteResponse {
  route: {
    track_points: RwgpsTrackPoint[];
  };
}

/**
 * Fetch a route from the RWGPS API and return trackpoints.
 *
 * @param routeId   - Numeric route ID (e.g. 54614936)
 * @param authToken - RWGPS auth token
 */
export async function ingestRwgps(
  routeId: number,
  authToken: string,
): Promise<Trackpoint[]> {
  const url = `https://ridewithgps.com/routes/${routeId}.json?auth_token=${encodeURIComponent(authToken)}`;

  const res = await fetch(url);

  if (!res.ok) {
    throw new Error(
      `RWGPS API error: ${res.status} ${res.statusText} for route ${routeId}`,
    );
  }

  const data = (await res.json()) as RwgpsRouteResponse;
  const trackPoints = data.route?.track_points;

  if (!trackPoints || trackPoints.length === 0) {
    throw new Error(`RWGPS route ${routeId} has no track points`);
  }

  return trackPoints.map((tp) => ({
    lat: tp.y,
    lon: tp.x,
    ele: tp.e ?? 0,
  }));
}

/**
 * Extract a numeric route ID from a RWGPS URL.
 * Accepts formats like:
 *   https://ridewithgps.com/routes/54614936
 *   ridewithgps.com/routes/54614936
 */
export function parseRwgpsUrl(url: string): number {
  const match = /ridewithgps\.com\/routes\/(\d+)/.exec(url);
  if (!match) {
    throw new Error(`Not a valid RWGPS route URL: ${url}`);
  }
  return parseInt(match[1] as string, 10);
}
