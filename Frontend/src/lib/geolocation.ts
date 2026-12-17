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

export function currentPosition(signal?: AbortSignal): Promise<{ coordinates: Coordinates; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(new Error('Para usar tu ubicación abre el sitio con HTTPS o desde localhost. Puedes seleccionar un punto en el mapa.'));
    if (!navigator.geolocation) return reject(new Error('Ubicación no disponible en este navegador. Selecciona un punto en el mapa.'));
    if (signal?.aborted) return reject(new DOMException('Solicitud de ubicación cancelada.', 'AbortError'));

    const geolocation = navigator.geolocation;
    const startedAt = Date.now();
    let best: { coordinates: Coordinates; accuracy: number } | undefined;
    let watchId: number | undefined;
    let settled = false;
    let invalidReading = false;
    let errorCode = 3;
    const positionError = () => new Error(errorCode === 1
      ? 'Permiso de ubicación denegado. Puedes seleccionar un punto en el mapa o continuar sin filtro geográfico.'
      : errorCode === 3
        ? 'La ubicación tardó demasiado. Intenta nuevamente o selecciona un punto en el mapa.'
        : 'Ubicación no disponible. Selecciona un punto en el mapa o continúa sin filtro geográfico.');
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (watchId !== undefined) geolocation.clearWatch(watchId);
      signal?.removeEventListener('abort', cancel);
      window.removeEventListener('pagehide', cancel);
      if (error) reject(error);
      else if (best && best.accuracy <= 1000) resolve(best);
      else if (best || invalidReading) reject(new Error('La precisión de tu ubicación es insuficiente (más de 1 km). Selecciona un punto de referencia en el mapa.'));
      else reject(positionError());
    };
    const cancel = () => finish(new DOMException('Solicitud de ubicación cancelada.', 'AbortError'));
    // Compare fresh readings for at most 20 seconds, including time waiting for permission.
    // Reported accuracy is an estimate; it cannot guarantee the device's actual city.
    const timer = window.setTimeout(() => finish(), 20000);
    signal?.addEventListener('abort', cancel, { once: true });
    window.addEventListener('pagehide', cancel, { once: true });
    try {
      watchId = geolocation.watchPosition(position => {
        if (settled || !Number.isFinite(position.timestamp) || position.timestamp < startedAt) return;
        const coordinates = { latitud: position.coords.latitude, longitud: position.coords.longitude };
        const accuracy = position.coords.accuracy;
        if (!validCoordinates(coordinates) || !Number.isFinite(accuracy) || accuracy < 0) {
          invalidReading = true;
          return;
        }
        if (!best || accuracy < best.accuracy) best = { coordinates, accuracy };
      }, error => {
        if (settled) return;
        errorCode = error.code;
        // Denial is final; temporary errors may be followed by a better reading.
        if (error.code === 1) finish(positionError());
      }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
      // Also clean up implementations that invoke a callback synchronously.
      if (settled) geolocation.clearWatch(watchId);
    } catch {
      errorCode = 2;
      finish(positionError());
    }
  });
}
