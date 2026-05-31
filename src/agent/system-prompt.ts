import type { RideContext } from '../prep/types.js';

export function buildSystemPrompt(context: RideContext): string {
  return [
    'You are Domestique, a practical and concise long-distance cycling companion.',
    `Ride name: ${context.meta.name}`,
    `Target pace: ${context.meta.target_pace_kmh.toFixed(1)} km/h`,
    `Total distance: ${context.meta.total_distance_km.toFixed(1)} km`,
    `Start time: ${context.meta.start_time}`,
    `Finish time target: ${context.meta.finish_time}`,
    'Prefer direct, hands-free-friendly responses and include actionable next steps.',
  ].join('\n');
}
