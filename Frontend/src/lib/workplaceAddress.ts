import { API_URL, authFetch } from './session';
import { validCoordinates, type Coordinates } from './geolocation';

const serviceUnavailable = 'No se pudo consultar el servicio de direcciones. La dirección y el punto se conservan; puedes confirmar el punto manualmente.';
const addressControls = '.location-picker,#search-workplace-address,#confirm-workplace-point,#lookup-workplace-address,#save-workplace,#cancel-workplace-edit';
class AddressLookupError extends Error {}

async function readAddressResponse(response: Response) {
  let data;
  try { data = await response.json(); }
  catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new AddressLookupError(serviceUnavailable);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new AddressLookupError(serviceUnavailable);
  return data;
}

// Only the professional's establishment is geocoded, never a client's
// personal search origin. A later response must not replace manual corrections.
export function bindWorkplaceAddress(input: HTMLInputElement, status: HTMLElement,
  retry: HTMLButtonElement, save: HTMLButtonElement, searchUI?: {
    search: HTMLButtonElement; confirm: HTMLButtonElement; results: HTMLElement;
    setPoint: (value: Coordinates) => void;
  }) {
  let point: Coordinates | null = null;
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let resolving = false;
  let pointerOnAddressControl = false;
  let confirmedAddress = input.value.trim(), lastAttempt = '';
  const cancel = () => {
    version++;
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    if (resolving) save.disabled = false;
    resolving = false;
    retry.disabled = false;
    if (searchUI) {
      searchUI.search.disabled = false;
      searchUI.results.replaceChildren(); searchUI.results.hidden = true;
    }
  };
  async function lookup() {
    if (!point || input.readOnly || (save.disabled && !resolving)) return;
    cancel();
    const current = version;
    const valueBeforeLookup = input.value;
    const requestController = new AbortController();
    controller = requestController;
    const timeout = setTimeout(() => requestController.abort(), 10000);
    resolving = true;
    save.disabled = true;
    retry.disabled = true;
    status.textContent = 'Buscando la dirección del punto seleccionado…';
    try {
      const response = await authFetch(`${API_URL}/lugartrabajo/direccion`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
        body: JSON.stringify(point), signal: requestController.signal,
      });
      const data = await readAddressResponse(response);
      if (current !== version || input.readOnly || input.value !== valueBeforeLookup) return;
      if (!response.ok) throw new AddressLookupError(typeof data.message === 'string' ? data.message : serviceUnavailable);
      if (typeof data.direccion !== 'string' || !data.direccion.trim()) {
        status.textContent = 'No se encontró una dirección para ese punto. Escribe la dirección manualmente; la ubicación seleccionada se conserva.';
        return;
      }
      input.value = data.direccion.slice(0, input.maxLength > 0 ? input.maxLength : 180);
      confirmedAddress = input.value.trim();
      status.textContent = data.tieneNumero
        ? 'Dirección completada desde el mapa. Revísala y corrígela si es necesario antes de guardar.'
        : 'Dirección aproximada completada. No se encontró el número: agrégalo o corrígelo antes de guardar.';
    } catch (error) {
      if (current === version) status.textContent = error instanceof AddressLookupError ? error.message
        : error instanceof Error && error.name === 'AbortError'
          ? 'La búsqueda tardó demasiado. Puedes escribir la dirección manualmente.' : serviceUnavailable;
    } finally {
      clearTimeout(timeout);
      if (current === version) { resolving = false; save.disabled = false; retry.disabled = false; controller = undefined; }
    }
  }
  input.addEventListener('input', () => {
    cancel();
    status.textContent = point ? 'Dirección editada. Búscala en el mapa o confirma el punto manualmente antes de guardar.' : 'Busca la dirección en el mapa o selecciona un punto manualmente.';
  });
  async function search() {
    if (!searchUI || input.readOnly || resolving || save.disabled) return;
    const query = input.value.trim();
    if (point && query === confirmedAddress && lastAttempt === query) return;
    if (query.length < 3) { status.textContent = 'Escribe una dirección de al menos 3 caracteres.'; return; }
    cancel(); lastAttempt = query;
    const current = version, requestController = new AbortController(); controller = requestController;
    const timeout = setTimeout(() => requestController.abort(), 10000);
    resolving = true; save.disabled = true; searchUI.search.disabled = true;
    status.textContent = 'Buscando dirección en el mapa…';
    const choose = (result: Coordinates & { direccion: string }) => {
      if (current !== version || input.readOnly || input.value.trim() !== query) return;
      const restoreFocus = searchUI.results.contains(document.activeElement);
      point = {latitud:result.latitud,longitud:result.longitud}; searchUI.setPoint(point); confirmedAddress = query;
      searchUI.confirm.hidden = false; searchUI.results.replaceChildren(); searchUI.results.hidden = true;
      if (restoreFocus) searchUI.search.focus();
      status.textContent = `Ubicación encontrada: ${result.direccion}. Puedes ajustar el marcador antes de guardar.`;
    };
    try {
      const response = await authFetch(`${API_URL}/lugartrabajo/buscar-direccion`, {
        method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${localStorage.getItem('token') || ''}`},
        body:JSON.stringify({direccion:query}), signal:requestController.signal,
      });
      const data = await readAddressResponse(response);
      if (current !== version || input.readOnly || input.value.trim() !== query) return;
      if (!response.ok) throw new AddressLookupError(typeof data.message === 'string' ? data.message : serviceUnavailable);
      if (!Array.isArray(data.resultados)) throw new AddressLookupError(serviceUnavailable);
      const results = data.resultados.filter((r: any) => typeof r?.direccion === 'string' && validCoordinates(r)).slice(0,5) as Array<Coordinates & { direccion: string }>;
      if (!results.length) { status.textContent = 'No se encontró la dirección. El punto anterior se conserva; selecciona o confirma un punto manualmente.'; return; }
      if (results.length === 1) choose(results[0]);
      else {
        status.textContent = 'Hay varias coincidencias. Selecciona la dirección correcta; el punto anterior se conserva.';
        searchUI.results.hidden = false;
        for (const result of results) {
          const button = document.createElement('button'); button.type = 'button'; button.textContent = result.direccion;
          button.addEventListener('click', () => choose(result)); searchUI.results.append(button);
        }
      }
    } catch(error) {
      if (current === version) status.textContent = error instanceof AddressLookupError ? error.message
        : error instanceof Error && error.name === 'AbortError'
          ? 'La búsqueda tardó demasiado. Confirma un punto manualmente.' : serviceUnavailable;
    } finally {
      clearTimeout(timeout);
      if (current === version) { resolving = false; save.disabled = false; searchUI.search.disabled = false; controller = undefined; }
    }
  }
  searchUI?.search.addEventListener('click', () => void search());
  searchUI?.confirm.addEventListener('click', () => {
    if (input.readOnly || !point) return;
    cancel(); confirmedAddress = input.value.trim(); status.textContent = 'Punto confirmado manualmente para esta dirección.';
  });
  input.addEventListener('keydown', event => {
    if (searchUI && event.key === 'Enter' && !input.readOnly) { event.preventDefault(); void search(); }
    if (searchUI && event.key === 'Tab' && !input.readOnly && input.value.trim() !== confirmedAddress && input.value.trim() !== lastAttempt) void search();
  });
  input.form?.addEventListener('pointerdown', event => {
    if (document.activeElement !== input || !(event.target instanceof Element) || !event.target.closest(addressControls)) return;
    // WebKit can blur the input without exposing the clicked button as relatedTarget.
    pointerOnAddressControl = true;
    setTimeout(() => { pointerOnAddressControl = false; }, 0);
  }, { capture: true });
  input.addEventListener('blur', event => {
    if (!searchUI || input.readOnly || input.value.trim() === confirmedAddress || input.value.trim() === lastAttempt) return;
    const target = event.relatedTarget as HTMLElement | null;
    if (pointerOnAddressControl || target?.closest(addressControls)) return;
    void search();
  });
  retry.addEventListener('click', () => void lookup());
  return {
    select(value: Coordinates | null) {
      cancel();
      point = value;
      confirmedAddress = input.value.trim();
      if (searchUI) searchUI.confirm.hidden = !point || input.readOnly;
      retry.hidden = !point || input.readOnly;
      if (!point) { status.textContent = 'Puedes escribir la dirección manualmente.'; return; }
      save.disabled = true;
      resolving = true;
      status.textContent = 'Buscando la dirección del punto seleccionado…';
      // A click/drag burst performs only the final user-selected lookup.
      timer = setTimeout(() => void lookup(), 1100);
    },
    reset(value: Coordinates | null) {
      cancel();
      point = value;
      confirmedAddress = input.value.trim(); lastAttempt = '';
      if (searchUI) { searchUI.search.hidden = input.readOnly; searchUI.confirm.hidden = !point || input.readOnly; }
      retry.hidden = !point || input.readOnly;
      status.textContent = 'Al seleccionar un punto, se completará una dirección aproximada. Puedes corregirla antes de guardar.';
    },
    cancel,
    canSave() {
      if (resolving) { status.textContent = 'Espera a que termine la búsqueda antes de guardar.'; return false; }
      if (searchUI && point && input.value.trim() !== confirmedAddress) {
        status.textContent = 'La dirección cambió: búscala en el mapa o confirma el punto manualmente antes de guardar.'; return false;
      }
      return true;
    },
  };
}
