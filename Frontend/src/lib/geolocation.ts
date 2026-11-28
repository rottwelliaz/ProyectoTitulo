export type Coordinates = { latitud: number; longitud: number };
export const CONCEPCION: Coordinates = { latitud: -36.827, longitud: -73.0498 };

export function validCoordinates(value: { latitud?: unknown; longitud?: unknown } | null | undefined): value is Coordinates {
  return !!value && typeof value.latitud === 'number' && Number.isFinite(value.latitud) && Math.abs(value.latitud) <= 90
    && typeof value.longitud === 'number' && Number.isFinite(value.longitud) && Math.abs(value.longitud) <= 180;
}

// Great-circle distance, not a route or a travel-time estimate.
export function haversineKm(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const a = Math.sin(radians(to.latitud - from.latitud) / 2) ** 2
    + Math.cos(radians(from.latitud)) * Math.cos(radians(to.latitud))
    * Math.sin(radians(to.longitud - from.longitud) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

export function currentPosition(): Promise<{ coordinates: Coordinates; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(new Error('Para usar tu ubicación abre el sitio con HTTPS o desde localhost. Puedes seleccionar un punto en el mapa.'));
    if (!navigator.geolocation) return reject(new Error('Ubicación no disponible en este navegador. Selecciona un punto en el mapa.'));
    navigator.geolocation.getCurrentPosition(position => {
      const coordinates = { latitud: position.coords.latitude, longitud: position.coords.longitude };
      if (!validCoordinates(coordinates) || !Number.isFinite(position.coords.accuracy) || position.coords.accuracy < 0 || position.coords.accuracy > 1000) {
        reject(new Error('La precisión de tu ubicación es insuficiente (más de 1 km). Selecciona un punto de referencia en el mapa.'));
      } else resolve({ coordinates, accuracy: position.coords.accuracy });
    }, error => reject(new Error(error.code === 1
      ? 'Permiso de ubicación denegado. Puedes seleccionar un punto en el mapa o continuar sin filtro geográfico.'
      : error.code === 3
        ? 'La ubicación tardó demasiado. Intenta nuevamente o selecciona un punto en el mapa.'
        : 'Ubicación no disponible. Selecciona un punto en el mapa o continúa sin filtro geográfico.')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}
