import type * as Leaflet from 'leaflet';
import { validCoordinates, type Coordinates } from './geolocation';
import { safePhotoUrl } from './profilePhoto';
import { formatPrice } from './formatPrice';

export interface MapProfessional extends Coordinates {
  id: number;
  profileId: number | null;
  name: string;
  workplace: string;
  address: string;
  photo: string;
  rating: string;
  distanceKm: number | null;
  minimumPrice: number | null;
  bookable: boolean;
  canBook: boolean;
}

export interface ProfessionalMapState {
  professionals: MapProfessional[];
  origin: Coordinates | null;
  nearby: boolean;
  radiusKm: number | null;
  selectedId: number | null;
}

// Screen-space grouping works at every zoom, including identical coordinates.
// A spatial grid avoids comparing every professional with every other one.
export function groupNearby<T>(items: T[], project: (item: T) => { x: number; y: number }, radius = 48): T[][] {
  const parents = items.map((_, index) => index);
  const buckets = new Map<string, { index: number; x: number; y: number }[]>();
  const find = (index: number): number => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  };
  items.forEach((item, index) => {
    const point = project(item), column = Math.floor(point.x / radius), row = Math.floor(point.y / radius);
    for (let x = column - 1; x <= column + 1; x++) for (let y = row - 1; y <= row + 1; y++) {
      for (const neighbor of buckets.get(`${x}:${y}`) || []) {
        if (Math.hypot(neighbor.x - point.x, neighbor.y - point.y) <= radius) parents[find(index)] = find(neighbor.index);
      }
    }
    const key = `${column}:${row}`, bucket = buckets.get(key) || [];
    bucket.push({ index, ...point }); buckets.set(key, bucket);
  });
  const groups = new Map<number, T[]>();
  items.forEach((item, index) => {
    const key = find(index), group = groups.get(key) || [];
    group.push(item); groups.set(key, group);
  });
  return [...groups.values()];
}

const scissors = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.6 8.6 20 20M8.6 15.4 20 4"/></svg>';

export function createProfessionalMap(L: typeof Leaflet, map: Leaflet.Map, onSelect: (id: number) => void) {
  let state: ProfessionalMapState = { professionals: [], origin: null, nearby: false, radiusKm: null, selectedId: null };
  const entries = new Map<string, { marker: Leaflet.Marker; members: MapProfessional[]; appearance: string }>();
  let circle: Leaflet.Circle | undefined;
  let geometry = '';
  let needsFit = false;
  let fitting = false;
  let activePopup: Leaflet.Popup | undefined;
  let disposed = false;
  const popupWidth = () => Math.max(140, Math.min(320, map.getSize().x - 64));
  const coordinate = (item: Coordinates): Leaflet.LatLngTuple => [item.latitud, item.longitud];
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag); node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const selectedMarker = () => [...entries.values()].find(entry => entry.members.some(item => item.id === state.selectedId))?.marker;

  function keepPopupVisible(popup: Leaflet.Popup) {
    const container = map.getContainer(), node = popup.getElement();
    if (!container.clientWidth || !container.clientHeight || !node) return;
    const bounds = container.getBoundingClientRect(), box = node.getBoundingClientRect(), padding = 14;
    const dx = box.right > bounds.right - padding ? box.right - bounds.right + padding
      : box.left < bounds.left + padding ? box.left - bounds.left - padding : 0;
    const dy = box.top < bounds.top + padding ? box.top - bounds.top - padding
      : box.bottom > bounds.bottom - padding ? box.bottom - bounds.bottom + padding : 0;
    // Fit synchronously: a hidden-panel resize can interrupt Leaflet's animated
    // autopan and leave the close button clipped above the map.
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) map.panBy([dx, dy], { animate: false });
  }

  function openContent(content: HTMLElement, point: Coordinates, focus = true) {
    L.DomEvent.disableClickPropagation(content);
    L.DomEvent.disableScrollPropagation(content);
    const popup = L.popup({
      className: 'professional-popup', maxWidth: popupWidth(),
      minWidth: Math.min(180, popupWidth()), maxHeight: Math.max(110, map.getSize().y - 150), offset: [0, -40], autoPan: false,
    }).setLatLng(coordinate(point)).setContent(content).openOn(map);
    activePopup = popup;
    keepPopupVisible(popup);
    const close = popup.getElement()?.querySelector<HTMLElement>('.leaflet-popup-close-button');
    close?.setAttribute('aria-label', 'Cerrar información del mapa');
    close?.setAttribute('title', 'Cerrar información del mapa');
    if (close) close.onkeydown = event => {
      if (event.key === ' ') { event.preventDefault(); event.stopPropagation(); map.closePopup(); }
    };
    content.onkeydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); map.closePopup(); }
    };
    if (focus) requestAnimationFrame(() => { if (content.isConnected) content.focus({ preventScroll: true }); });
  }

  function openProfessional(id: number, focus: boolean) {
    const professional = state.professionals.find(item => item.id === id);
    if (!professional) return;
    const content = element('section', 'map-professional-detail');
    content.tabIndex = -1;
    content.setAttribute('role', 'group');
    content.setAttribute('aria-label', `Información de ${professional.name}`);
    const summary = element('div', 'map-professional-summary');
    summary.tabIndex = 0; summary.setAttribute('role', 'region'); summary.setAttribute('aria-label', 'Datos del profesional');
    const header = element('div', 'map-professional-header');
    const photo = element('img', 'map-professional-photo');
    photo.src = safePhotoUrl(professional.photo) || '';
    photo.alt = ''; photo.width = 56; photo.height = 56;
    photo.referrerPolicy = 'no-referrer';
    const identity = element('div', 'map-professional-identity');
    identity.append(element('h3', '', professional.name), element('p', '', professional.workplace));
    header.append(photo, identity);
    summary.append(header, element('p', 'map-professional-address', professional.address), element('p', 'map-professional-rating', professional.rating));
    if (professional.distanceKm !== null) summary.append(element('p', 'map-professional-distance',
      `Aproximadamente a ${professional.distanceKm.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km del punto de búsqueda`));
    summary.append(element('p', 'map-professional-price', professional.minimumPrice !== null ? `Desde ${formatPrice(professional.minimumPrice)}` : 'Precio no informado'));
    if (!professional.bookable) summary.append(element('p', 'map-professional-configuration', 'Perfil en configuración. Reservas no habilitadas.'));
    const actions = element('div', 'map-professional-actions');
    if (professional.profileId) {
      const profile = element('a', 'map-profile-link', 'Ver perfil');
      profile.href = `/barbero?barbero=${professional.profileId}`; actions.append(profile);
      if (professional.canBook) {
        const booking = element('a', 'map-book-link', 'Reservar hora');
        booking.href = `/booking?barbero=${professional.profileId}#servicios`; actions.append(booking);
      }
    }
    content.append(summary, actions);
    openContent(content, professional, focus);
  }

  function openGroup(members: MapProfessional[]) {
    const content = element('section', 'map-professional-group');
    content.tabIndex = -1; content.setAttribute('role', 'group');
    content.setAttribute('aria-label', `${members.length} profesionales próximos`);
    content.append(element('h3', '', `${members.length} profesionales próximos`), element('p', '', 'Selecciona un profesional para consultar sus datos.'));
    const list = element('ul', 'map-professional-choices');
    for (const professional of members) {
      const row = element('li', '');
      const button = element('button', 'map-professional-choice');
      button.type = 'button'; button.dataset.mapProfessional = String(professional.id);
      button.append(element('strong', '', professional.name), element('span', '', professional.workplace),
        element('small', '', professional.bookable ? 'Disponible para reservar' : 'Perfil en configuración'));
      button.addEventListener('click', () => onSelect(professional.id));
      row.append(button); list.append(row);
    }
    content.append(list); openContent(content, members[0]);
  }

  function refreshMarkers() {
    if (disposed) return;
    const groups = groupNearby(state.professionals, item => map.project(coordinate(item), map.getZoom()));
    const retained = new Set<string>();
    for (const members of groups) {
      const key = members.map(item => item.id).sort((a, b) => a - b).join(',');
      retained.add(key);
      const bookable = members.some(item => item.bookable);
      const configuring = members.some(item => !item.bookable);
      const appearance = `${members.length}:${bookable}:${configuring}`;
      const className = `professional-map-marker${members.length > 1 ? ' is-cluster' : ''}${bookable ? '' : ' is-configuring'}${bookable && configuring ? ' has-configuring' : ''}`;
      const icon = () => L.divIcon({ className, iconSize: [40, 48], iconAnchor: [20, 46], popupAnchor: [0, -38],
        html: `<span class="professional-map-pin">${scissors}</span>${members.length > 1 ? `<span class="professional-map-cluster-count">${members.length}</span>` : ''}` });
      const title = members.length > 1 ? `${members.length} profesionales próximos${bookable && configuring ? ', disponibles y en configuración' : ''}. Seleccionar profesional`
        : `${members[0].name}. ${bookable ? 'Disponible para reservar' : 'Perfil en configuración'}`;
      let entry = entries.get(key);
      if (!entry) {
        const marker = L.marker(coordinate(members[0]), { icon: icon(), keyboard: true, title, alt: title, bubblingMouseEvents: false }).addTo(map);
        entry = { marker, members, appearance }; entries.set(key, entry);
        marker.on('click', () => {
          const current = entries.get(key)?.members;
          if (current?.length === 1) onSelect(current[0].id);
          else if (current?.length) openGroup(current);
        });
      } else {
        entry.members = members;
        entry.marker.setLatLng(coordinate(members[0]));
        if (entry.appearance !== appearance) { entry.marker.setIcon(icon()); entry.appearance = appearance; }
      }
      const node = entry.marker.getElement();
      if (node) {
        node.setAttribute('role', 'button'); node.setAttribute('aria-label', title); node.setAttribute('title', title);
        node.dataset.professionalIds = key;
        node.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); event.stopPropagation(); entry!.marker.fire('click');
          }
        };
        const selected = members.some(item => item.id === state.selectedId);
        node.classList.toggle('is-selected', selected);
        node.setAttribute('aria-pressed', String(selected));
        entry.marker.setZIndexOffset(selected ? 500 : 0);
      }
    }
    for (const [key, entry] of entries) if (!retained.has(key)) { entry.marker.remove(); entries.delete(key); }
  }

  function fitResults() {
    if (!needsFit || fitting || !map.getContainer().clientWidth || !map.getContainer().clientHeight) return;
    needsFit = false;
    // When choosing an initial manual point, keep the existing Concepción view.
    if (state.nearby && !state.origin) return;
    const bounds = L.latLngBounds(state.professionals.map(coordinate));
    if (state.origin) bounds.extend(coordinate(state.origin));
    if (circle) bounds.extend(circle.getBounds());
    if (!bounds.isValid()) return;
    fitting = true;
    try { map.fitBounds(bounds, { padding: [36, 48], maxZoom: 15, animate: false }); }
    finally { fitting = false; }
  }

  const resize = () => {
    fitResults(); refreshMarkers();
    if (activePopup?.isOpen() && map.getContainer().clientWidth) {
      activePopup.options.maxWidth = popupWidth();
      activePopup.options.minWidth = Math.min(180, popupWidth());
      activePopup.options.maxHeight = Math.max(110, map.getSize().y - 150);
      activePopup.update(); keepPopupVisible(activePopup);
    }
  };
  map.on('zoomend resize', resize);
  const visibility = new ResizeObserver(resize);
  visibility.observe(map.getContainer());
  const restoreFocus = (event: Leaflet.PopupEvent) => {
    if (event.popup.getElement()?.contains(document.activeElement) || document.activeElement === document.body) (selectedMarker()?.getElement() || map.getContainer()).focus({ preventScroll: true });
  };
  map.on('popupclose', restoreFocus);

  return {
    update(next: ProfessionalMapState) {
      const previous = state;
      state = { ...next, professionals: next.professionals.filter(validCoordinates), origin: validCoordinates(next.origin) ? next.origin : null };
      const nextGeometry = JSON.stringify([state.nearby, state.origin, state.radiusKm,
        state.professionals.map(item => [item.id, item.latitud, item.longitud]).sort((a, b) => a[0] - b[0])]);
      const changed = geometry !== nextGeometry;
      const selectedDetailsChanged = state.selectedId !== null && JSON.stringify(previous.professionals.find(item => item.id === state.selectedId))
        !== JSON.stringify(state.professionals.find(item => item.id === state.selectedId));
      const showingDetails = Boolean(activePopup?.isOpen() && activePopup.getElement()?.querySelector('.map-professional-detail'));
      if (changed) { geometry = nextGeometry; needsFit = true; map.closePopup(); }
      if (state.nearby && state.origin && state.radiusKm !== null) {
        if (!circle) circle = L.circle(coordinate(state.origin), { radius: state.radiusKm * 1000, color: '#438fff', weight: 2, dashArray: '8 6', fillColor: '#1261d8', fillOpacity: 0.15, interactive: false, className: 'professional-search-radius' }).addTo(map);
        else circle.setLatLng(coordinate(state.origin)).setRadius(state.radiusKm * 1000);
        circle.getElement()?.setAttribute('aria-hidden', 'true');
      } else if (circle) { circle.remove(); circle = undefined; }
      fitResults(); refreshMarkers();
      if (state.selectedId !== null && (previous.selectedId !== state.selectedId || changed || (selectedDetailsChanged && showingDetails))) openProfessional(state.selectedId, previous.selectedId !== state.selectedId);
      else if (previous.selectedId !== null && state.selectedId === null) map.closePopup();
    },
    destroy() {
      disposed = true; map.off('zoomend resize', resize); map.off('popupclose', restoreFocus);
      visibility.disconnect();
      for (const entry of entries.values()) entry.marker.remove();
      entries.clear(); circle?.remove(); map.closePopup();
    },
  };
}
