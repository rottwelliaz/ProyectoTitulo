import { CONCEPCION, currentPosition, validCoordinates, type Coordinates } from './geolocation';
import type * as Leaflet from 'leaflet';

interface LocationPickerOptions {
  onReady?: (leaflet: typeof Leaflet, map: Leaflet.Map) => void;
  recenterOnSelect?: boolean;
  clientMarker?: boolean;
}

export function createLocationPicker(root: HTMLElement, onChange: (point: Coordinates | null) => void = () => {}, options: LocationPickerOptions = {}) {
  const container = root.querySelector<HTMLElement>('[data-geo-map]')!;
  const status = root.querySelector<HTMLElement>('[data-geo-status]')!;
  const mapError = root.querySelector<HTMLElement>('[data-geo-map-error]')!;
  const locate = root.querySelector<HTMLButtonElement>('[data-geo-locate]')!;
  const clear = root.querySelector<HTMLButtonElement>('[data-geo-clear]');
  let point: Coordinates | null = null;
  let editable = true;
  let requestVersion = 0;
  let locationController: AbortController | undefined;
  let map: Leaflet.Map | undefined;
  let marker: Leaflet.Marker | undefined;
  let L: typeof Leaflet | undefined;

  const showPoint = () => {
    root.dataset.latitud = point ? String(point.latitud) : '';
    root.dataset.longitud = point ? String(point.longitud) : '';
    if (clear) clear.disabled = !editable || !point;
    if (!map || !L) return;
    if (point) {
      const latLng: Leaflet.LatLngTuple = [point.latitud, point.longitud];
      if (!marker) {
        marker = L.marker(latLng, {
          draggable: editable, autoPan: true, title: options.clientMarker ? 'Tu ubicación o punto de búsqueda' : 'Ubicación seleccionada',
          zIndexOffset: options.clientMarker ? 1000 : 0,
          // A CSS marker avoids broken default image paths in Astro/Vite builds.
          icon: L.divIcon({ className: `geo-marker${options.clientMarker ? ' geo-client-marker' : ''}`, html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 13] }),
        }).addTo(map);
        marker.on('dragend', () => {
          const position = marker!.getLatLng().wrap();
          select({ latitud: position.lat, longitud: position.lng }, 'Ubicación manual seleccionada');
        });
      }
      marker.setLatLng(latLng);
      if (editable) marker.dragging?.enable(); else marker.dragging?.disable();
      if (options.recenterOnSelect !== false) map.setView(latLng, Math.max(map.getZoom(), 15), { animate: false });
    } else if (marker) { marker.remove(); marker = undefined; }
  };

  const select = (value: Coordinates | null, message: string, emit = true) => {
    locationController?.abort();
    requestVersion++;
    locate.disabled = !editable;
    point = validCoordinates(value) ? { latitud: value.latitud, longitud: value.longitud } : null;
    status.textContent = point
      ? `${message}: ${point.latitud.toFixed(6)}, ${point.longitud.toFixed(6)}.`
      : 'Sin ubicación seleccionada. Puedes elegir un punto en el mapa.';
    status.classList.toggle('is-selected', !!point);
    showPoint();
    if (emit) onChange(point);
  };

  async function initialize() {
    try {
      // This module is invoked only by Astro browser scripts. Never evaluate Leaflet during SSR.
      L = await import('leaflet');
      const center = point || CONCEPCION;
      map = L.map(container, { scrollWheelZoom: false, fadeAnimation: !options.clientMarker, zoomControl: !options.clientMarker }).setView([center.latitud, center.longitud], point ? 16 : 13);
      if (options.clientMarker) {
        const zoom = L.control.zoom({ zoomInTitle: 'Acercar mapa', zoomOutTitle: 'Alejar mapa' }).addTo(map).getContainer();
        // A toolbar outside the canvas keeps zoom controls off the popup/photo.
        if (zoom) root.querySelector('.geo-actions')?.append(zoom);
      }
      const tiles = L.tileLayer(import.meta.env.PUBLIC_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
      }).on('tileerror', () => {
        mapError.hidden = false;
        mapError.textContent = 'No se pudo cargar parte del mapa. Revisa tu conexión; puedes conservar el punto seleccionado o usar tu ubicación.';
      });
      map.on('click', event => {
        if (editable) select({ latitud: event.latlng.lat, longitud: event.latlng.wrap().lng }, 'Ubicación manual seleccionada');
      });
      container.addEventListener('keydown', event => {
        if (editable && event.key === 'Enter' && event.target === container) {
          event.preventDefault();
          const center = map!.getCenter().wrap();
          select({ latitud: center.lat, longitud: center.lng }, 'Ubicación manual seleccionada');
        }
      });
      showPoint();
      // Mi negocio and the manual search map can start in hidden panels.
      const resize = new ResizeObserver(() => { if (container.clientWidth && container.clientHeight) map?.invalidateSize({ pan: false }); });
      resize.observe(container);
      options.onReady?.(L, map);
      // Let catalog overlays choose their initial bounds before requesting tiles.
      tiles.addTo(map);
    } catch {
      mapError.hidden = false;
      mapError.textContent = 'El mapa no está disponible. Intenta recargarlo; puedes continuar sin seleccionar ubicación.';
    }
  }

  // Load tiles only when the user opens the relevant panel/map.
  const visibility = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { visibility.disconnect(); void initialize(); }
  });
  visibility.observe(container);

  locate.addEventListener('click', async () => {
    if (!editable) return;
    locationController?.abort();
    locationController = new AbortController();
    const version = ++requestVersion;
    locate.disabled = true;
    status.textContent = 'Buscando tu ubicación…';
    try {
      const result = await currentPosition(locationController.signal);
      if (version !== requestVersion || !editable) return;
      select(result.coordinates, `Ubicación detectada (precisión aproximada: ${Math.round(result.accuracy)} m)`);
    } catch (error) {
      if (version === requestVersion) status.textContent = error instanceof Error ? error.message : 'Ubicación no disponible. Selecciona un punto en el mapa.';
    } finally { if (version === requestVersion) locate.disabled = !editable; }
  });
  clear?.addEventListener('click', () => { if (editable) select(null, ''); });
  showPoint();
  return {
    getValue: () => point ? { ...point } : null,
    setValue: (value: Coordinates | null, message = 'Ubicación registrada') => select(value, message, false),
    setEditable(value: boolean) {
      locationController?.abort();
      editable = value;
      requestVersion++;
      locate.disabled = !value;
      root.classList.toggle('is-readonly', !value);
      showPoint();
    },
  };
}
