import type { AskRideQuestionInput } from './types.js';

export interface AskApiRequest {
  ride: string;
  text: string;
  lat: number;
  lon: number;
  nowIso?: string;
}

export interface AskApiResponse {
  answer: string;
}

export async function handleAskApi(
  body: AskApiRequest,
  askRideQuestion: (input: AskRideQuestionInput) => Promise<string>,
): Promise<AskApiResponse> {
  if (!body.ride || !body.text) {
    throw new Error('ride and text are required');
  }

  if (!Number.isFinite(body.lat) || !Number.isFinite(body.lon)) {
    throw new TypeError('lat and lon must be finite numbers');
  }

  const answer = await askRideQuestion({
    rideName: body.ride,
    text: body.text,
    lat: body.lat,
    lon: body.lon,
    nowIso: body.nowIso,
  });

  return { answer };
}
