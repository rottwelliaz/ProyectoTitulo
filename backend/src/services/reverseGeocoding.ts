import { Coordinates, validCoordinates } from './geolocation';
import { ScheduleError } from './schedule';
import { createGeocodingGate, workplaceGeocodingGate } from './geocodingGate';

type Address = { direccion: string; tieneNumero: boolean } | null;
type Provider = { address?: Record<string, unknown>; error?: unknown };
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export function suggestedAddress(data: Provider): Address {
  const address = data.address;
  if (!address || typeof address !== 'object') return null;
  const street = text(address.road) || text(address.pedestrian) || text(address.residential) || text(address.footway);
  // A city/region alone is not a useful street address. Never invent a house number.
  if (!street) return null;
  const number = text(address.house_number);
  const city = text(address.city) || text(address.town) || text(address.village) || text(address.municipality);
  const district = text(address.suburb) || text(address.neighbourhood);
  const parts = [[street, number].filter(Boolean).join(' '), district, city].filter(Boolean);
  return { direccion: [...new Set(parts)].join(', ').slice(0, 180), tieneNumero: !!number };
}

// Application-wide limit for the existing single backend process. Multiple
// replicas must share a gateway/cache or use a separately hosted provider.
export function createReverseGeocoder(options: {
  fetcher?: typeof fetch; now?: () => number; endpoint?: () => string; userAgent?: () => string;
  gate?: ReturnType<typeof createGeocodingGate>;
} = {}) {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const gate = options.gate ?? createGeocodingGate(now);
  const cache = new Map<string, { address: Address; expires: number }>();
  let nextRequestAt = 0;
  let busy = false;
  return async (point: Coordinates): Promise<Address> => {
    if (!validCoordinates(point)) throw new ScheduleError(400, 'Coordenadas inválidas para buscar la dirección.');
    const latitude = point.latitud.toFixed(6), longitude = point.longitud.toFixed(6);
    const endpoint = new URL(options.endpoint?.() || process.env.GEOCODING_REVERSE_URL || 'https://nominatim.openstreetmap.org/reverse');
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(endpoint.hostname))) {
      throw new ScheduleError(503, 'El servicio de direcciones no está configurado correctamente. Escribe la dirección manualmente.');
    }
    const key = `${endpoint.origin}${endpoint.pathname}:${latitude},${longitude}`;
    const cached = cache.get(key);
    if (cached && cached.expires > now()) return cached.address;
    if (busy || now() < nextRequestAt) throw new ScheduleError(429, 'Espera un momento y pulsa Buscar dirección del punto, o escríbela manualmente.');
    const release = gate.enter();
    busy = true;
    nextRequestAt = now() + 1100;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      endpoint.search = new URLSearchParams({ format: 'jsonv2', lat: latitude, lon: longitude,
        addressdetails: '1', zoom: '18', layer: 'address', 'accept-language': 'es' }).toString();
      const result = await fetcher(endpoint, {
        headers: { 'User-Agent': options.userAgent?.() || process.env.GEOCODING_USER_AGENT || 'ConceBarberClub/1.0 (workplace address selection)', Accept: 'application/json' },
        signal: controller.signal,
      });
      if (result.status === 429 || result.status === 503) {
        const retryHeader = result.headers.get('retry-after') || '';
        const retryAfter = /^\d+$/.test(retryHeader) ? Number(retryHeader) * 1000 : (Date.parse(retryHeader) - now()) || 0;
        nextRequestAt = now() + Math.max(60000, retryAfter);
        gate.defer(nextRequestAt - now());
        throw new ScheduleError(503, 'El servicio de direcciones está ocupado. Puedes escribir la dirección manualmente.');
      }
      // Nominatim uses 404 for points without coverage.
      if (!result.ok && result.status !== 404) throw new Error('Provider unavailable');
      const address = result.status === 404 ? null : suggestedAddress(await result.json() as Provider);
      for (const [id, value] of cache) if (value.expires <= now()) cache.delete(id);
      if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
      cache.set(key, { address, expires: now() + 24 * 60 * 60 * 1000 });
      return address;
    } catch (error) {
      if (error instanceof ScheduleError) throw error;
      throw new ScheduleError(503, 'No se pudo obtener la dirección. Puedes escribirla manualmente y guardar el punto.');
    } finally { clearTimeout(timeout); busy = false; release(); }
  };
}

export const reverseGeocodeWorkplace = createReverseGeocoder({ gate: workplaceGeocodingGate });
