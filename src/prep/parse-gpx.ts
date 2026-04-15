import { XMLParser } from 'fast-xml-parser';

interface Trackpoint {
  lat: number;
  lon: number;
  ele: number;
}

/**
 * Parse a GPX XML string into an array of trackpoints.
 *
 * Supports GPX 1.0 and 1.1 with `<trk>/<trkseg>/<trkpt>` structure.
 * Also supports `<rte>/<rtept>` for route-type GPX files.
 */
export function parseGpx(xml: string): Trackpoint[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseAttributeValue: true,
    isArray: (_name, jpath) =>
      typeof jpath === 'string' &&
      ['gpx.trk', 'gpx.trk.trkseg', 'gpx.trk.trkseg.trkpt', 'gpx.rte', 'gpx.rte.rtept'].includes(jpath),
  });

  const doc = parser.parse(xml) as Record<string, unknown>;
  const gpx = doc['gpx'] as Record<string, unknown> | undefined;

  if (!gpx) {
    throw new Error('Invalid GPX: missing <gpx> root element');
  }

  // Try track points first, then route points
  const trackpoints = extractTrackpoints(gpx) ?? extractRoutepoints(gpx);

  if (!trackpoints || trackpoints.length === 0) {
    throw new Error('Invalid GPX: no trackpoints or routepoints found');
  }

  return trackpoints;
}

interface GpxTrkpt {
  '@_lat': number;
  '@_lon': number;
  ele?: number;
}

function extractTrackpoints(gpx: Record<string, unknown>): Trackpoint[] | null {
  const trks = gpx['trk'] as Record<string, unknown>[] | undefined;
  if (!trks) return null;

  const points: Trackpoint[] = [];

  for (const trk of trks) {
    const segs = trk['trkseg'] as Record<string, unknown>[] | undefined;
    if (!segs) continue;

    for (const seg of segs) {
      const trkpts = seg['trkpt'] as GpxTrkpt[] | undefined;
      if (!trkpts) continue;

      for (const pt of trkpts) {
        points.push({
          lat: pt['@_lat'],
          lon: pt['@_lon'],
          ele: typeof pt.ele === 'number' ? pt.ele : 0,
        });
      }
    }
  }

  return points.length > 0 ? points : null;
}

function extractRoutepoints(gpx: Record<string, unknown>): Trackpoint[] | null {
  const rtes = gpx['rte'] as Record<string, unknown>[] | undefined;
  if (!rtes) return null;

  const points: Trackpoint[] = [];

  for (const rte of rtes) {
    const rtepts = rte['rtept'] as GpxTrkpt[] | undefined;
    if (!rtepts) continue;

    for (const pt of rtepts) {
      points.push({
        lat: pt['@_lat'],
        lon: pt['@_lon'],
        ele: typeof pt.ele === 'number' ? pt.ele : 0,
      });
    }
  }

  return points.length > 0 ? points : null;
}
