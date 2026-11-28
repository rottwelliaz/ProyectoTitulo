import { ScheduleError } from './schedule';

export type Coordinates = { latitud: number; longitud: number };
export const distanceRanges = [1, 3, 5, 10, 20] as const;

export function validCoordinates(value: { latitud?: unknown; longitud?: unknown }): value is Coordinates {
  return typeof value.latitud === 'number' && Number.isFinite(value.latitud) && Math.abs(value.latitud) <= 90
    && typeof value.longitud === 'number' && Number.isFinite(value.longitud) && Math.abs(value.longitud) <= 180;
}

// Omission preserves stored coordinates on PUT; a pair of nulls clears them.
export function workplaceCoordinates(body: Record<string, unknown>) {
  if (body.latitud === undefined && body.longitud === undefined) return {};
  if (body.latitud === null && body.longitud === null) return { latitud: null, longitud: null };
  if (!validCoordinates(body)) throw new ScheduleError(400, 'Indica ambas coordenadas: latitud entre -90 y 90 y longitud entre -180 y 180.');
  return { latitud: body.latitud, longitud: body.longitud };
}

export function haversineKm(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const a = Math.sin(radians(to.latitud - from.latitud) / 2) ** 2
    + Math.cos(radians(from.latitud)) * Math.cos(radians(to.latitud))
    * Math.sin(radians(to.longitud - from.longitud) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

export function nearbyQuery(query: Record<string, unknown>) {
  const { latitud, longitud, radioKm, ordenar } = query;
  if ([latitud, longitud, radioKm, ordenar].every(value => value === undefined)) return null;
  const numeric = (value: unknown) => typeof value === 'string' && value.trim() ? Number(value) : NaN;
  const origin = { latitud: numeric(latitud), longitud: numeric(longitud) };
  const radius = radioKm === undefined || radioKm === 'todos' ? null : numeric(radioKm);
  if (!validCoordinates(origin) || (radius !== null && !distanceRanges.some(value => value === radius))
    || (ordenar !== undefined && ordenar !== 'cercania')) {
    throw new ScheduleError(400, 'Filtro geográfico inválido. Indica latitud, longitud y un radio de 1, 3, 5, 10, 20 km o todos.');
  }
  return { origin, radius, nearest: ordenar === 'cercania' };
}

export function nearbyBarbers<T extends { nombre: string; perfilBarbero: { lugarTrabajo: { latitud?: unknown; longitud?: unknown } | null } | null }>(
  barbers: T[], filter: NonNullable<ReturnType<typeof nearbyQuery>>,
) {
  const located = barbers.map(barber => {
    const place = barber.perfilBarbero?.lugarTrabajo;
    return { ...barber, distanciaKm: place && validCoordinates(place) ? haversineKm(filter.origin, place) : null };
  }).filter(barber => filter.radius === null || (barber.distanciaKm !== null && barber.distanciaKm <= filter.radius));
  return filter.nearest ? located.sort((a, b) => {
    if (a.distanciaKm === null) return b.distanciaKm === null ? a.nombre.localeCompare(b.nombre, 'es') : 1;
    if (b.distanciaKm === null) return -1;
    return a.distanciaKm - b.distanciaKm || a.nombre.localeCompare(b.nombre, 'es');
  }) : located;
}
