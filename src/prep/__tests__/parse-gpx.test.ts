import { describe, it, expect } from 'vitest';
import { parseGpx } from '../parse-gpx.js';

describe('parseGpx', () => {
  it('parses a minimal GPX track', () => {
    const gpx = `<?xml version="1.0"?>
<gpx version="1.1">
  <trk><trkseg>
    <trkpt lat="51.5074" lon="-0.1278"><ele>11</ele></trkpt>
    <trkpt lat="51.5080" lon="-0.1260"><ele>15</ele></trkpt>
  </trkseg></trk>
</gpx>`;
    const pts = parseGpx(gpx);
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({ lat: 51.5074, lon: -0.1278, ele: 11 });
    expect(pts[1]).toEqual({ lat: 51.508, lon: -0.126, ele: 15 });
  });

  it('handles missing elevation (defaults to 0)', () => {
    const gpx = `<?xml version="1.0"?>
<gpx version="1.1">
  <trk><trkseg>
    <trkpt lat="51.5" lon="-0.1"/>
    <trkpt lat="51.6" lon="-0.2"><ele>50</ele></trkpt>
  </trkseg></trk>
</gpx>`;
    const pts = parseGpx(gpx);
    expect(pts[0]?.ele).toBe(0);
    expect(pts[1]?.ele).toBe(50);
  });

  it('parses route points (rte/rtept)', () => {
    const gpx = `<?xml version="1.0"?>
<gpx version="1.1">
  <rte>
    <rtept lat="51.5" lon="-0.1"><ele>10</ele></rtept>
    <rtept lat="51.6" lon="-0.2"><ele>20</ele></rtept>
  </rte>
</gpx>`;
    const pts = parseGpx(gpx);
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({ lat: 51.5, lon: -0.1, ele: 10 });
  });

  it('rejects invalid XML', () => {
    expect(() => parseGpx('not xml at all')).toThrow();
  });

  it('rejects GPX with no points', () => {
    const gpx = `<?xml version="1.0"?><gpx version="1.1"></gpx>`;
    expect(() => parseGpx(gpx)).toThrow('no trackpoints or routepoints found');
  });
});
