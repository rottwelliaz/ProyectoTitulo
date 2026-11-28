import { validCoordinates } from './geolocation';
import { ScheduleError } from './schedule';
import { createGeocodingGate, workplaceGeocodingGate } from './geocodingGate';

export type AddressMatch = { direccion: string; latitud: number; longitud: number };
export function createForwardGeocoder(options: { fetcher?: typeof fetch; now?: () => number; endpoint?: () => string;
  userAgent?: () => string; gate?: ReturnType<typeof createGeocodingGate> } = {}) {
  const now = options.now ?? Date.now, gate = options.gate ?? createGeocodingGate(now);
  const cache = new Map<string, { results: AddressMatch[]; expires: number }>();
  return async (query: unknown): Promise<AddressMatch[]> => {
    if (typeof query !== 'string' || query.trim().length < 3 || query.trim().length > 180 || /[\u0000-\u001f]/.test(query))
      throw new ScheduleError(400, 'Escribe una dirección de entre 3 y 180 caracteres.');
    const endpoint = new URL(options.endpoint?.() || process.env.GEOCODING_SEARCH_URL || 'https://nominatim.openstreetmap.org/search');
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost','127.0.0.1'].includes(endpoint.hostname)))
      throw new ScheduleError(503, 'El servicio de búsqueda no está configurado correctamente.');
    const key = `${endpoint.origin}${endpoint.pathname}:${query.trim().toLocaleLowerCase('es').replace(/\s+/g,' ')}`;
    const cached = cache.get(key); if (cached && cached.expires > now()) return cached.results;
    const release = gate.enter(), controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
    try {
      // A soft regional preference, never a country/city restriction.
      endpoint.search = new URLSearchParams({ q: query.trim(), format:'jsonv2', limit:'5', addressdetails:'1',
        'accept-language':'es', viewbox:'-73.25,-36.65,-72.8,-37.05', bounded:'0' }).toString();
      const response = await (options.fetcher ?? globalThis.fetch)(endpoint, { signal:controller.signal,
        headers:{'User-Agent':options.userAgent?.() || process.env.GEOCODING_USER_AGENT || 'ConceBarberClub/1.0 (workplace address selection)', Accept:'application/json'} });
      if (response.status === 429 || response.status === 503) {
        const retry = response.headers.get('retry-after') || '';
        gate.defer(Math.max(60000, /^\d+$/.test(retry) ? Number(retry)*1000 : (Date.parse(retry)-now()) || 0));
        throw new ScheduleError(503, 'El servicio de direcciones está ocupado. Intenta más tarde o confirma un punto manualmente.');
      }
      if (!response.ok) throw new Error('Provider unavailable');
      const data: unknown = await response.json(); if (!Array.isArray(data)) throw new Error('Invalid provider response');
      const results: AddressMatch[] = [];
      for (const item of data.slice(0,5)) {
        if (!item || typeof item !== 'object') continue;
        const point = {latitud:Number(item.lat),longitud:Number(item.lon)};
        if (typeof item.lat !== 'string' || !item.lat.trim() || typeof item.lon !== 'string' || !item.lon.trim() ||
            !validCoordinates(point) || typeof item.display_name !== 'string' || !item.display_name.trim()) continue;
        if (!results.some(r=>r.latitud===point.latitud && r.longitud===point.longitud)) results.push({...point,direccion:item.display_name.slice(0,500)});
      }
      for (const [id,value] of cache) if (value.expires <= now()) cache.delete(id);
      if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
      cache.set(key,{results,expires:now()+86400000}); return results;
    } catch(error) {
      if (error instanceof ScheduleError) throw error;
      throw new ScheduleError(503, 'No se pudo buscar la dirección. Reintenta o confirma un punto manualmente.');
    } finally {clearTimeout(timer);release();}
  };
}
export const searchWorkplaceAddress = createForwardGeocoder({gate:workplaceGeocodingGate});
