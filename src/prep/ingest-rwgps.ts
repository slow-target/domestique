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

interface RwgpsRoutePayload {
  track_points?: RwgpsTrackPoint[];
}

interface RwgpsRouteResponse {
  route?: RwgpsRoutePayload;
  track_points?: RwgpsTrackPoint[];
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
  const url = `https://ridewithgps.com/routes/${routeId}.json`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${authToken}` },
  });

  if (!res.ok) {
    throw new Error(
      `RWGPS API error: ${res.status} ${res.statusText} for route ${routeId}`,
    );
  }

  const data = (await res.json()) as RwgpsRouteResponse & {
    errors?: Array<{ error_code: string; error_message: string }>;
  };

  if (data.errors && data.errors.length > 0) {
    const firstError = data.errors[0];
    if (firstError?.error_code === 'not_public') {
      throw new Error(
        `Route ${routeId} is private on RWGPS. Authenticate with /link first to access your own routes.`,
      );
    }
    throw new Error(`RWGPS API error: ${firstError?.error_message ?? 'unknown error'} for route ${routeId}`);
  }

  const routePayload = data.route ?? data;
  const trackPoints = routePayload.track_points;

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
  return Number.parseInt(match[1], 10);
}
