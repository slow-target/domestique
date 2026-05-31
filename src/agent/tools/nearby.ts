import { haversine } from '../../spatial/haversine.js';
import { snapToRoute } from '../../spatial/snap-to-route.js';
import type { Coord } from '../../spatial/types.js';
import type { RideContext, ServicePoint } from '../../prep/types.js';

export interface NearbyQuery {
  position: Coord;
  categories?: string[];
  aheadOnly?: boolean;
  limit?: number;
}

export interface NearbyResult {
  name: string;
  category: string;
  km: number;
  kmAhead: number;
  distanceKm: number;
  openingHours?: string;
}

export function nearby(context: RideContext, query: NearbyQuery): NearbyResult[] {
  const snapped = snapToRoute(query.position, context.route.points);
  const categories = query.categories && query.categories.length > 0
    ? new Set(query.categories)
    : null;
  const aheadOnly = query.aheadOnly ?? true;
  const limit = query.limit ?? 5;

  const allServices = flattenServices(context);
  const filtered = allServices
    .filter((service) => (categories ? categories.has(service.category) : true))
    .map((service) => {
      const kmAhead = service.km - snapped.km;
      return {
        name: service.name,
        category: service.category,
        km: Number(service.km.toFixed(2)),
        kmAhead: Number(kmAhead.toFixed(2)),
        distanceKm: Number(haversine(query.position, service).toFixed(2)),
        openingHours: service.opening_hours,
      };
    })
    .filter((service) => (aheadOnly ? service.kmAhead >= 0 : true))
    .sort((a, b) => {
      if (aheadOnly) {
        return a.kmAhead - b.kmAhead;
      }

      return Math.abs(a.kmAhead) - Math.abs(b.kmAhead);
    });

  return filtered.slice(0, limit);
}

function flattenServices(context: RideContext): Array<ServicePoint & { category: string }> {
  return [
    ...context.services.food.map((service) => ({ ...service, category: 'food' })),
    ...context.services.bike_shops.map((service) => ({ ...service, category: 'bike_shops' })),
    ...context.services.stations.map((service) => ({ ...service, category: 'stations' })),
    ...context.services.water.map((service) => ({ ...service, category: 'water' })),
    ...context.services.toilets.map((service) => ({ ...service, category: 'toilets' })),
  ];
}
