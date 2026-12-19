import { test, expect as baseExpect, type Page } from '@playwright/test';
import { mockMapTiles } from './map-fixture';
const expect = baseExpect.configure({ timeout: 25000 });

const origin = { latitude: -36.827, longitude: -73.0498, accuracy: 20 };
const north = (km: number) => ({ latitud: origin.latitude + km / 6371.0088 * 180 / Math.PI, longitud: origin.longitude });
const records = [.5, 2, 4, 8, 15, 25].map((km, index) => ({
  id: index + 1, nombre: `Profesional ${km}`, rol: 'barbero', aprobado: true,
  perfilBarbero: { id: index + 11, lugarTrabajo: { nombre_barberia: `Club ${km}`, direccion: 'Concepción', ...north(km) },
    servicios: [{ id: String(index), nombre_servicio: 'Corte', precio: 10000 + index * 1000 }] },
}));
const historical = { id: 99, nombre: 'Histórico', rol: 'barbero', aprobado: true, perfilBarbero: { id: 99, lugarTrabajo: null, servicios: [] } };
const names = (page: Page) => page.locator('.barber-profile-card h2');
test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error; }); });

async function geolocation(page: Page, mode = 'success') {
  await page.addInitScript(({ origin, mode }) => {
    (window as any).geoCalls = 0;
    (window as any).geoClears = 0;
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      clearWatch() { (window as any).geoClears++; },
      watchPosition(success: (position: unknown) => void, failure: (error: unknown) => void) {
        (window as any).geoCalls++;
        setTimeout(() => {
          if (['denied', 'unavailable', 'timeout'].includes(mode)) failure({ code: mode === 'denied' ? 1 : mode === 'timeout' ? 3 : 2 });
          else success({ timestamp: Date.now(), coords: { ...origin,
            ...(mode === 'outside' ? { latitude: -36.6066, longitude: -72.1034 } : {}),
            accuracy: mode === 'imprecise' ? 5000 : origin.accuracy } });
        }, 10);
        return 1;
      },
    } });
  }, { origin, mode });
}
async function catalog(page: Page, mode = 'success') {
  await mockMapTiles(page);
  await geolocation(page, mode);
  await page.route('**/api/**', route => route.fulfill({ json: route.request().url().includes('/usuarios?') ? [...records, historical] : [] }));
  await page.goto('/barberos');
  await expect(names(page)).toHaveCount(7);
}

test('no solicita ubicación al cargar; todos los radios, ordenamiento y filtros funcionan juntos', async ({ page }) => {
  await catalog(page);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  await page.locator('#nearby-toggle').click();
  await expect(page.locator('#client-location-status')).toContainText('Ubicación detectada');
  await expect(page.locator('#client-manual-location')).toBeVisible();
  await page.locator('#sort-filter').selectOption('distance-asc');
  for (const [radius, count] of [[1, 1], [3, 2], [5, 3], [10, 4], [20, 5]]) {
    await page.locator('#distance-filter').selectOption(String(radius));
    await expect(names(page)).toHaveText(records.slice(0, count).map(item => item.nombre));
  }
  await expect(page.locator('.barber-distance').first()).toContainText('Aproximadamente a 0,5 km');
  await page.locator('#distance-filter').selectOption('5');
  await page.locator('#barber-search').fill('Profesional 2');
  await expect(names(page)).toHaveText(['Profesional 2']);
  await page.locator('#sort-filter').selectOption('price-desc');
  await page.locator('#barber-search').fill('');
  await expect(names(page)).toHaveText(['Profesional 4', 'Profesional 2', 'Profesional 0.5']);
  await page.locator('#list-view').click();
  await expect(page.locator('#barbers-grid')).toHaveClass(/is-list/);
  await expect(page.locator('.barber-distance')).toHaveCount(3);
  await page.locator('#distance-filter').selectOption('20');
  await expect(names(page)).toHaveCount(5);
  await page.locator('#nearby-clear').click();
  await expect(names(page)).toHaveCount(7);
  await expect(page.locator('.barber-distance')).toHaveCount(0);
  const storage = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage } }));
  expect(JSON.stringify(storage)).not.toContain(String(origin.latitude));
});

for (const [mode, message] of [['denied', 'Permiso de ubicación denegado'], ['unavailable', 'Ubicación no disponible'], ['timeout', 'tardó demasiado'], ['imprecise', 'precisión']]) {
  test(`${mode}: mapa manual, atribución y continuación sin filtro`, async ({ page }) => {
    await catalog(page, mode);
    await page.locator('#nearby-toggle').click();
    await expect(page.locator('#client-location-status')).toContainText(message);
    await expect(names(page)).toHaveCount(7);
    await expect(page.locator('#client-manual-location')).toBeHidden();
    await page.getByRole('button', { name: 'Elegir punto en mapa', exact: true }).click();
    const map = page.locator('#client-location [data-geo-map]');
    await expect(map).toHaveClass(/leaflet-container/);
    await expect(map.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap');
    await map.click({ position: { x: 140, y: 120 } });
    await expect(page.locator('#client-location-status')).toContainText('Ubicación manual seleccionada');
    await expect(page.locator('#client-location .geo-marker')).toHaveCount(1);
    await page.locator('#barber-search').fill('Profesional 25');
    await expect(page.locator('#nearby-search-message')).toHaveText('No encontramos barberos dentro de 5 km de tu ubicación');
    await page.locator('#nearby-clear').click();
    await expect(names(page)).toHaveText(['Profesional 25']);
  });
}

test('la API nativa del navegador obtiene coordenadas con permiso explícito', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(origin);
  await mockMapTiles(page);
  await page.route('**/api/**', route => route.fulfill({ json: route.request().url().includes('/usuarios?') ? records : [] }));
  await page.goto('/barberos');
  await page.locator('#nearby-toggle').click();
  await context.setGeolocation(origin);
  await expect(page.locator('#client-location-status')).toContainText('Ubicación detectada');
  await expect(names(page)).toHaveCount(3);
});

for (const width of [390, 1366]) test(`ubicación fuera de cobertura a ${width}px: aviso, actualización y catálogo completo`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await catalog(page, 'outside');
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await page.locator('#nearby-toggle').click();
  await page.clock.runFor(20000);
  await expect(page.locator('#client-location-status')).toContainText('Ubicación detectada');
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', '-36.6066');
  const notice = page.locator('#client-location-coverage');
  await expect(notice).toContainText('No hay profesionales con ubicación registrada a menos de 20 km');
  await expect(notice).toContainText('Cerca de mí');
  await expect(notice).toContainText('elegir un punto en el mapa');
  await expect(notice).toContainText('Quitar filtro');
  await expect(names(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The existing button performs a fresh request rather than reusing the previous position.
  await page.locator('#nearby-toggle').click();
  await page.clock.runFor(20000);
  await expect(page.locator('#client-location-status')).toContainText('Ubicación detectada');
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(2);
  await page.locator('#nearby-clear').click();
  await expect(notice).toBeHidden();
  await expect(names(page)).toHaveCount(7);
  await expect(page.locator('.barber-distance')).toHaveCount(0);
});

test('la falta de resultados por texto o radio menor no se confunde con falta de cobertura', async ({ page }) => {
  await catalog(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await page.locator('#nearby-toggle').click();
  await page.clock.runFor(20000);
  await expect(page.locator('#client-location-status')).toContainText('Ubicación detectada');
  await page.locator('#distance-filter').selectOption('1');
  await page.locator('#barber-search').fill('Profesional 25');
  await expect(names(page)).toHaveCount(0);
  await expect(page.locator('#client-location-coverage')).toBeHidden();
});

for (const width of [390, 1366]) test(`mapa y filtros no desbordan la pantalla de ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await catalog(page, 'denied');
  await page.locator('#nearby-toggle').click();
  await page.locator('#client-map-toggle').click();
  await page.locator('#client-location [data-geo-map]').scrollIntoViewIfNeeded();
  await expect(page.locator('#client-location [data-geo-map]')).toHaveClass(/leaflet-container/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `test-results/geolocation-${width}.png`, fullPage: true });
});

async function workplace(page: Page, existing: boolean, lookup?: (route: import('@playwright/test').Route) => Promise<unknown>) {
  await mockMapTiles(page);
  await geolocation(page);
  let place: any = existing ? { id: 3, nombre_barberia: 'Club Centro', direccion: 'Centro 123', latitud: origin.latitude, longitud: origin.longitude } : null;
  const writes: any[] = [];
  await page.addInitScript(() => localStorage.setItem('token', 'geo-test'));
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const profile = { id: 11, biografia: '', especialidades: [], lugarTrabajo: place, servicios: [] };
    if (path === '/api/auth/me') return route.fulfill({ json: { id: 2, nombre: 'Barbero mapa', rol: 'barbero', aprobado: true, perfilBarbero: profile } });
    if (path === '/api/lugartrabajo/direccion') {
      expect(req.headers().authorization).toBe('Bearer geo-test');
      return lookup ? lookup(route) : route.fulfill({ json: { direccion: null, tieneNumero: false } });
    }
    if (path === '/api/lugartrabajo' && req.method() === 'GET') return route.fulfill({ json: place ? [place] : [] });
    if (path.startsWith('/api/lugartrabajo') && ['POST', 'PUT'].includes(req.method())) {
      writes.push(req.postDataJSON()); place = { id: 3, ...req.postDataJSON() };
      return route.fulfill({ status: req.method() === 'POST' ? 201 : 200, json: place });
    }
    if (path === '/api/profesional/calendario') return route.fulfill({ json: { citas: [], disponibilidad: [], bloqueos: [], configuracion: { startTime: '09:00', endTime: '19:00', blockMinutes: 60 } } });
    if (path === '/api/profesional/perfil') return route.fulfill({ json: profile });
    return route.fulfill({ json: [] });
  });
  await page.goto('/perfil-profesional#mi-negocio');
  await expect(page.locator('#workplace-status')).toHaveText(existing ? 'Registrado' : 'Pendiente');
  await page.locator('#workplace-location [data-geo-map]').scrollIntoViewIfNeeded();
  await expect(page.locator('#workplace-location [data-geo-map]')).toHaveClass(/leaflet-container/);
  return { writes };
}

test('ubicación actual del establecimiento utiliza la lectura nueva y detiene la observación', async ({ page }) => {
  await workplace(page, true);
  await page.locator('#edit-workplace').click();
  const picker = page.locator('#workplace-location');
  await picker.locator('[data-geo-map]').click({ position: { x: 120, y: 110 } });
  await expect(picker).not.toHaveAttribute('data-latitud', String(origin.latitude));
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await picker.locator('[data-geo-locate]').click();
  await page.clock.runFor(20000);
  await expect(picker.locator('[data-geo-status]')).toContainText('Ubicación detectada');
  await expect(picker).toHaveAttribute('data-latitud', String(origin.latitude));
  await expect(picker.locator('[data-geo-locate]')).toBeEnabled();
  expect(await page.evaluate(() => (window as any).geoClears)).toBe(1);
});

test('ajustar el punto del establecimiento cancela la observación y conserva la selección manual', async ({ page }) => {
  await workplace(page, true);
  await page.locator('#edit-workplace').click();
  const picker = page.locator('#workplace-location');
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await picker.locator('[data-geo-locate]').click();
  await picker.locator('[data-geo-map]').click({ position: { x: 120, y: 110 } });
  const latitude = await picker.getAttribute('data-latitud');
  expect(await page.evaluate(() => (window as any).geoClears)).toBe(1);
  await page.clock.runFor(20000);
  await expect(picker).toHaveAttribute('data-latitud', latitude!);
  await expect(picker.locator('[data-geo-status]')).toContainText('Ubicación manual seleccionada');
});

test('crear establecimiento desde mapa guarda nombre, dirección y coordenadas; permite ajustar el marcador', async ({ page }) => {
  const state = await workplace(page, false);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  await page.locator('#workplace-form [name="nombre_barberia"]').fill('Club nuevo');
  await page.locator('#workplace-form [name="direccion"]').fill('Centro 456');
  const picker = page.locator('#workplace-location');
  const map = picker.locator('[data-geo-map]');
  await map.click({ position: { x: 170, y: 120 } });
  const firstLatitude = await picker.getAttribute('data-latitud');
  const marker = picker.locator('.geo-marker');
  await expect(marker).toHaveClass(/leaflet-marker-draggable/);
  await map.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await marker.hover();
  const bounds = (await marker.boundingBox())!;
  const destination = { x: bounds.x + bounds.width / 2 + 42, y: bounds.y + bounds.height / 2 + 42 };
  expect(await map.evaluate((element, point) => {
    const box = element.getBoundingClientRect();
    return point.x > Math.max(0, box.left) && point.x < Math.min(innerWidth, box.right)
      && point.y > Math.max(0, box.top) && point.y < Math.min(innerHeight, box.bottom);
  }, destination)).toBe(true);
  await page.mouse.down();
  await page.mouse.move(destination.x, destination.y, { steps: 10 });
  await page.mouse.up();
  await expect(picker).not.toHaveAttribute('data-latitud', firstLatitude!);
  const latitude = Number(await picker.getAttribute('data-latitud'));
  await page.locator('#save-workplace').click();
  await expect(page.locator('#workplace-status')).toHaveText('Registrado');
  expect(state.writes[0]).toMatchObject({ nombre_barberia: 'Club nuevo', direccion: 'Centro 456', latitud: latitude });
  expect(state.writes[0].longitud).toBeGreaterThan(-74);
  await expect(marker).toHaveCount(1);
});

test('edición muestra ubicación guardada, cancelar la restaura y guardar modifica el punto', async ({ page }) => {
  const state = await workplace(page, true);
  const picker = page.locator('#workplace-location');
  await expect(picker).toHaveAttribute('data-latitud', String(origin.latitude));
  await expect(picker.locator('.geo-marker')).toHaveCount(1);
  await page.locator('#edit-workplace').click();
  await picker.locator('[data-geo-map]').click({ position: { x: 120, y: 120 } });
  await page.locator('#cancel-workplace-edit').click();
  await expect(picker).toHaveAttribute('data-latitud', String(origin.latitude));
  await page.locator('#edit-workplace').click();
  await picker.locator('[data-geo-map]').click({ position: { x: 140, y: 110 } });
  const latitude = Number(await picker.getAttribute('data-latitud'));
  await page.locator('#save-workplace').click();
  await expect(page.locator('#save-workplace')).toBeHidden();
  expect(state.writes[0].latitud).toBe(latitude);
  expect(latitude).not.toBe(origin.latitude);
  await expect(page.getByRole('alert').filter({ hasText: 'Lugar de trabajo actualizado.' })).toBeVisible();
  await page.reload();
  await expect(picker).toHaveAttribute('data-latitud', String(latitude));
});

test('establecimientos históricos pueden seguir guardándose sin coordenadas', async ({ page }) => {
  const state = await workplace(page, false);
  await page.locator('#workplace-form [name="nombre_barberia"]').fill('Sin punto');
  await page.locator('#workplace-form [name="direccion"]').fill('Centro');
  await page.locator('#save-workplace').click();
  await expect(page.locator('#workplace-status')).toHaveText('Registrado');
  expect(state.writes[0]).toMatchObject({ latitud: null, longitud: null });
});

test('seleccionar punto completa dirección, permite corregirla y persiste al guardar', async ({ page }) => {
  const state = await workplace(page, true, route => route.fulfill({ json: { direccion: 'Camino Nonguén 123, Concepción', tieneNumero: true } }));
  await page.locator('#edit-workplace').click();
  await page.locator('#workplace-location [data-geo-map]').click({ position: { x: 170, y: 120 } });
  const address = page.locator('#workplace-form [name="direccion"]');
  await expect(address).toHaveValue('Camino Nonguén 123, Concepción');
  await expect(page.locator('#workplace-address-status')).toContainText('Dirección completada');
  await address.fill('Camino Nonguén 123, local 2, Concepción');
  await page.locator('#confirm-workplace-point').click();
  await page.locator('#save-workplace').click();
  await expect(page.locator('#save-workplace')).toBeHidden();
  expect(state.writes[0].direccion).toBe('Camino Nonguén 123, local 2, Concepción');
  await expect(page.getByRole('alert').filter({ hasText: 'Lugar de trabajo actualizado.' })).toBeVisible();
  await page.reload();
  await expect(address).toHaveValue('Camino Nonguén 123, local 2, Concepción');
});

test('buscar dirección de un punto guardado sin moverlo; el número faltante puede completarse', async ({ page }) => {
  await workplace(page, true, route => route.fulfill({ json: { direccion: 'Camino Nonguén, Concepción', tieneNumero: false } }));
  await page.locator('#edit-workplace').click();
  await page.locator('#lookup-workplace-address').click();
  await expect(page.locator('#workplace-form [name="direccion"]')).toHaveValue('Camino Nonguén, Concepción');
  await expect(page.locator('#workplace-address-status')).toContainText('No se encontró el número');
});

for (const mode of ['unavailable', 'no-address', 'limited']) test(`dirección ${mode}: conserva texto y punto, permite guardar manualmente`, async ({ page }) => {
  const state = await workplace(page, true, route => mode === 'no-address'
    ? route.fulfill({ json: { direccion: null, tieneNumero: false } })
    : route.fulfill({ status: mode === 'limited' ? 429 : 503, json: { message: 'Escribe la dirección manualmente.' } }));
  await page.locator('#edit-workplace').click();
  await page.locator('#workplace-location [data-geo-map]').click({ position: { x: 170, y: 120 } });
  await expect(page.locator('#save-workplace')).toBeEnabled();
  const address = page.locator('#workplace-form [name="direccion"]');
  await expect(address).toHaveValue('Centro 123');
  await address.fill('Dirección manual 456');
  await page.locator('#confirm-workplace-point').click();
  await page.locator('#save-workplace').click();
  await expect(page.locator('#save-workplace')).toBeHidden();
  expect(state.writes[0].direccion).toBe('Dirección manual 456');
  expect(state.writes[0].latitud).not.toBeNull();
});

test('una respuesta tardía no reemplaza correcciones manuales ni cambios cancelados', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await workplace(page, true, async route => { await gate; await route.fulfill({ json: { direccion: 'Respuesta tardía', tieneNumero: true } }).catch(() => {}); });
  await page.locator('#edit-workplace').click();
  const requested = page.waitForRequest('**/lugartrabajo/direccion');
  await page.locator('#workplace-location [data-geo-map]').click({ position: { x: 170, y: 120 } });
  await requested;
  const address = page.locator('#workplace-form [name="direccion"]');
  await address.fill('Dirección corregida');
  release();
  await expect(address).toHaveValue('Dirección corregida');
  await expect(page.locator('#save-workplace')).toBeEnabled();
  await page.locator('#cancel-workplace-edit').click();
  await expect(address).toHaveValue('Centro 123');
});
