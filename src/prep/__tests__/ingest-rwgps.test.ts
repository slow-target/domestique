import { describe, it, expect, vi } from 'vitest';
import { ingestRwgps, parseRwgpsUrl } from '../ingest-rwgps.js';

describe('parseRwgpsUrl', () => {
  it('extracts route ID from full URL', () => {
    expect(parseRwgpsUrl('https://ridewithgps.com/routes/54614936')).toBe(
      54614936,
    );
  });

  it('extracts route ID from URL without protocol', () => {
    expect(parseRwgpsUrl('ridewithgps.com/routes/12345')).toBe(12345);
  });

  it('throws on invalid URL', () => {
    expect(() => parseRwgpsUrl('https://example.com/123')).toThrow(
      'Not a valid RWGPS route URL',
    );
  });
});

describe('ingestRwgps', () => {
  it('parses RWGPS API response into trackpoints', async () => {
    const mockResponse = {
      route: {
        track_points: [
          { x: -0.1278, y: 51.5074, e: 11 },
          { x: -0.126, y: 51.508, e: 15 },
        ],
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      }),
    );

    const pts = await ingestRwgps(54614936, 'test-token');
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({ lat: 51.5074, lon: -0.1278, ele: 11 });
    expect(pts[1]).toEqual({ lat: 51.508, lon: -0.126, ele: 15 });

    vi.unstubAllGlobals();
  });

  it('throws on API error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      }),
    );

    await expect(ingestRwgps(99999, 'bad-token')).rejects.toThrow(
      'RWGPS API error: 404',
    );

    vi.unstubAllGlobals();
  });

  it('throws with helpful message for private routes', async () => {
    const mockResponse = {
      errors: [
        {
          error_code: 'not_public',
          error_message: 'This asset is private. Login or contact the owner about making it public.',
        },
      ],
      meta: { api_version: 3 },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      }),
    );

    await expect(ingestRwgps(55448567, 'public-token')).rejects.toThrow(
      'Route 55448567 is private on RWGPS. Authenticate with /link first to access your own routes.',
    );

    vi.unstubAllGlobals();
  });
});
