import { test, expect as baseExpect, type Page } from '@playwright/test';
const expect = baseExpect.configure({ timeout: 25000 });
import AxeBuilder from '@axe-core/playwright';
import { fileURLToPath } from 'node:url';
import { qualityFixture, ready, profile } from './quality-fixture';
import { bookingAvailability } from './booking-fixture';
import { mockMapTiles } from './map-fixture';
import { groupNearby } from '../src/lib/professionalMap';

const origin = { latitude: -36.827, longitude: -73.0498, accuracy: 20 };
const north = (km: number) => ({ latitud: origin.latitude + km / 6371.0088 * 180 / Math.PI, longitud: origin.longitude });
const records = [
  { id: 101, nombre: 'Ana Centro', km: .5 },
  { id: 102, nombre: 'Bruno Centro', km: .5 },
  { id: 103, nombre: 'Carlos Norte', km: 2 },
  { id: 104, nombre: 'Daniela Lejana', km: 9 },
  { id: 105, nombre: 'Elena Configuración', km: 3 },
  { id: 106, nombre: 'Sin coordenadas', km: null },
  { id: 107, nombre: 'Coordenadas inválidas', km: null },
].map(item => ({ id: item.id, nombre: item.nombre, rol: 'barbero', aprobado: true,
  email: 'privado@test.invalid', telefono: '912345678',
  perfilBarbero: { ...profile, id: item.id - 90, usuario: { id: item.id, nombre: item.nombre },
    foto_perfil: item.id === 101 ? '/test-fixtures/map-profile.png' : null,
    lugarTrabajo: { nombre_barberia: item.id <= 102 ? 'Club Centro' : 'Club Norte', direccion: 'Dirección pública 123',
      ...(item.km !== null ? north(item.km) : { latitud: item.id === 107 ? 95 : null, longitud: null }) },
    servicios: item.id === 105 ? [] : [{ id: `cut-${item.id}`, nombre_servicio: 'Corte', precio: 12000, activo: true }],
  },
}));

async function fixture(page: Page, theme = 'original', data = records) {
  await qualityFixture(page, 'cliente', theme);
  await mockMapTiles(page);
  await page.route('**/test-fixtures/map-profile.png', route => route.fulfill({ path: fileURLToPath(new URL('./fixtures/profile.png', import.meta.url)) }));
  const state = { catalogRequests: 0 };
  await page.addInitScript(origin => {
    (window as any).geoCalls = 0;
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      clearWatch() {},
      watchPosition(success: (position: unknown) => void) {
        (window as any).geoCalls++; success({ timestamp: Date.now(), coords: origin });
      },
    } });
  }, origin);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path === '/api/usuarios') {
      state.catalogRequests++;
      return route.fulfill({ json: [...data, { ...data[0], id: 999, nombre: 'Pendiente oculto', aprobado: false }] });
    }
    if (path.endsWith('/calificaciones')) return route.fulfill({ json: data.map(barber => ({ barberoId: barber.perfilBarbero.id, total: 2, promedio: 4.5 })) });
    if (path.endsWith('/citas/barberos')) return route.fulfill({ json: data.filter(barber => barber.perfilBarbero.servicios.length).map(barber => barber.perfilBarbero) });
    if (path.includes('/citas/disponibilidad/')) return route.fulfill({ json: bookingAvailability(url.searchParams, [{ id: 'slot', fecha_hora: '2030-01-07T15:00:00Z' }]) });
    if (/\/usuarios\/barberos\/\d+\/perfil$/.test(path)) return route.fulfill({ json: data.find(barber => barber.perfilBarbero.id === Number(path.split('/')[4]))?.perfilBarbero });
    if (/\/usuarios\/barberos\/\d+\/resenas$/.test(path)) return route.fulfill({ json: { total: 0, totalComentarios: 0, promedio: null, items: [] } });
    return route.fallback();
  });
  return state;
}

const mappedIds = (page: Page) => page.locator('.professional-map-marker').evaluateAll(markers => markers
  .flatMap(marker => (marker as HTMLElement).dataset.professionalIds!.split(',').map(Number)).sort((a, b) => a - b));
const map = (page: Page) => page.locator('#client-location [data-geo-map]');
async function openMap(page: Page) {
  await page.getByRole('button', { name: 'Elegir punto en mapa', exact: true }).click();
  await map(page).scrollIntoViewIfNeeded();
  await expect(map(page)).toHaveClass(/leaflet-container/);
  await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
  await map(page).press('Enter');
  await expect.poll(() => mappedIds(page)).not.toEqual([]);
}
async function selectFromCard(page: Page, name: string) {
  if (!(await page.locator('#client-location').getAttribute('data-latitud'))) await openMap(page);
  await page.getByRole('button', { name: `Ver a ${name} en el mapa`, exact: true }).click();
  await expect(page.getByRole('group', { name: `Información de ${name}`, exact: true })).toBeVisible();
}

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error; }); });

test('agrupa puntos idénticos, próximos y cadenas entre celdas; separa ubicaciones distantes', () => {
  const points = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 47, y: 0 }, { x: 94, y: 0 }, { x: 300, y: 0 }];
  expect(groupNearby(points, point => point).map(group => group.length)).toEqual([4, 1]);
  expect(groupNearby([], point => point)).toEqual([]);
});

test('inicio sin mapa y selección manual automática; filtros y vistas comparten resultados dentro del radio', async ({ page }) => {
  const state = await fixture(page); await ready(page, '/barberos');
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
  await expect(page.locator('#client-manual-location')).toBeHidden();
  await expect(page.locator('#nearby-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Ver mapa de profesionales', exact: true })).toHaveCount(0);
  await expect(page.locator('#client-location [data-geo-clear]')).toHaveCount(0);
  await expect(page.locator('.barber-profile-card')).toHaveCount(7);
  await openMap(page);
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
  // A page retained by the browser's history cache keeps its working map.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
  await expect(page.locator('.barber-profile-card')).toHaveCount(4);
  await expect(page.locator('.geo-client-marker, .professional-search-radius')).toHaveCount(2);
  await page.evaluate(() => { (window as any).mapPane = document.querySelector('.leaflet-map-pane'); });
  await page.locator('#barber-search').fill('Carlos');
  await expect.poll(() => mappedIds(page)).toEqual([103]);
  await expect(page.locator('.barber-profile-card h2')).toHaveText('Carlos Norte');
  await page.locator('#list-view').click();
  await expect.poll(() => mappedIds(page)).toEqual([103]);
  expect(await page.evaluate(() => (window as any).mapPane === document.querySelector('.leaflet-map-pane'))).toBe(true);
  await page.locator('#cards-view').click();
  await page.locator('#barber-search').fill('Sin coincidencias');
  await expect(page.locator('.professional-map-marker')).toHaveCount(0);
  await expect(page.locator('#professional-map-status')).toContainText('No hay profesionales');
  expect(state.catalogRequests).toBe(1);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
});

test('GPS abre el mapa con origen azul y radio; cambiar distancia no repite solicitudes ni reemplaza el mapa', async ({ page }) => {
  const state = await fixture(page); await ready(page, '/barberos');
  await page.locator('#nearby-toggle').click();
  await expect(page.locator('#client-manual-location')).toBeVisible();
  await map(page).scrollIntoViewIfNeeded();
  await expect(page.locator('.geo-client-marker')).toHaveCount(1);
  await expect(page.locator('.professional-search-radius')).toHaveCount(1);
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
  await page.evaluate(() => { (window as any).mapPane = document.querySelector('.leaflet-map-pane'); (window as any).clientPin = document.querySelector('.geo-client-marker'); });
  const radius = await page.locator('.professional-search-radius').getAttribute('d');
  await page.locator('#distance-filter').selectOption('1');
  await expect.poll(() => mappedIds(page)).toEqual([101, 102]);
  await expect(page.locator('.barber-profile-card')).toHaveCount(2);
  await expect(page.locator('#barbers-count')).toContainText('2');
  // The radius changes in meters even though the fitted circle can have a similar pixel size.
  await page.locator('#distance-filter').selectOption('10');
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 104, 105]);
  await expect(page.locator('.barber-profile-card')).toHaveCount(5);
  expect(radius).toBeTruthy();
  expect(await page.evaluate(() => (window as any).mapPane === document.querySelector('.leaflet-map-pane'))).toBe(true);
  expect(await page.evaluate(() => (window as any).clientPin === document.querySelector('.geo-client-marker'))).toBe(true);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(1);
  expect(state.catalogRequests).toBe(1);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain(String(origin.latitude));
});

test('quitar filtro limpia todas las capas, conserva búsqueda y reutiliza el mapa vacío', async ({ page }) => {
  const state = await fixture(page); await ready(page, '/barberos');
  await page.locator('#barber-search').fill('Carlos');
  await page.locator('#client-map-toggle').click();
  await map(page).scrollIntoViewIfNeeded();
  await expect(map(page)).toHaveClass(/leaflet-container/);
  await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
  await expect(page.locator('.barber-profile-card')).toHaveCount(1);
  await page.locator('#distance-filter').selectOption('1');
  await expect(page.locator('.professional-map-marker, .professional-search-radius')).toHaveCount(0);
  await page.evaluate(() => { (window as any).sameSearchMap = document.querySelector('.leaflet-map-pane'); });
  await map(page).press('Enter');
  await expect(page.locator('.professional-search-radius')).toHaveCount(1);
  await expect(page.locator('.barber-profile-card')).toHaveCount(0);
  await expect(page.locator('#barbers-count')).toContainText('0');
  await expect(page.locator('#professional-map-status')).toContainText('dentro del radio');
  await page.locator('#distance-filter').selectOption('3');
  await expect.poll(() => mappedIds(page)).toEqual([103]);
  await expect(page.locator('.barber-profile-card')).toHaveCount(1);
  const latitude = await page.locator('#client-location').getAttribute('data-latitud');
  await map(page).click({ position: { x: 20, y: 20 } });
  await expect(page.locator('#client-location')).not.toHaveAttribute('data-latitud', latitude!);
  await expect.poll(() => mappedIds(page)).toEqual(await page.locator('.barber-profile-card').evaluateAll(cards => cards.map(card => Number((card as HTMLElement).dataset.barberId)).sort((a, b) => a - b)));
  await page.locator('#nearby-clear').click();
  await expect(page.locator('#client-manual-location')).toBeHidden();
  await expect(page.locator('#nearby-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', '');
  await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
  await expect(page.locator('#barber-search')).toHaveValue('Carlos');
  await expect(page.locator('.barber-profile-card h2')).toHaveText('Carlos Norte');
  await page.locator('#client-map-toggle').click();
  await expect(page.locator('#client-manual-location')).toBeVisible();
  await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).sameSearchMap === document.querySelector('.leaflet-map-pane'))).toBe(true);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  expect(state.catalogRequests).toBe(1);
});

test('la selección manual cancela un GPS pendiente y no necesita una segunda acción para mostrar resultados', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    clearWatch() {},
    watchPosition(success: (position: unknown) => void) { (window as any).geoCalls++; (window as any).pendingGPS = success; return 1; },
  } }));
  await ready(page, '/barberos');
  await page.locator('#nearby-toggle').click();
  await page.locator('#nearby-toggle').click();
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(1);
  await expect(page.locator('#client-manual-location')).toBeHidden();
  await page.locator('#client-map-toggle').click();
  await map(page).scrollIntoViewIfNeeded(); await expect(map(page)).toHaveClass(/leaflet-container/);
  await expect(page.locator('.professional-map-marker, .professional-search-radius')).toHaveCount(0);
  await map(page).press('Enter');
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
  const point = await page.locator('#client-location').getAttribute('data-latitud');
  await page.evaluate(origin => (window as any).pendingGPS({ timestamp: Date.now(), coords: { ...origin, latitude: origin.latitude + .5 } }), origin);
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', point!);
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
});

test('un grupo permite consultar cada profesional por teclado sin cambiar el punto de búsqueda', async ({ page }) => {
  await fixture(page); await ready(page, '/barberos'); await openMap(page);
  const latitude = await page.locator('#client-location').getAttribute('data-latitud');
  const cluster = page.locator('.professional-map-marker.is-cluster').filter({ has: page.locator('.professional-map-cluster-count') }).first();
  await cluster.press('Space');
  await expect(page.locator('.map-professional-choices')).toBeVisible();
  await page.locator('[data-map-professional="102"]').press('Enter');
  const popup = page.getByRole('group', { name: 'Información de Bruno Centro', exact: true });
  await expect(popup).toBeVisible();
  await expect(popup).toContainText('Club Centro');
  await expect(popup).toContainText('Dirección pública 123');
  await expect(popup).toContainText('4,5 estrellas (2 evaluaciones)');
  await expect(popup).toContainText('Desde $12.000');
  await expect(popup).not.toContainText('privado@test.invalid');
  await expect(popup.getByRole('link', { name: 'Ver perfil', exact: true })).toHaveAttribute('href', '/barbero?barbero=12');
  await expect(page.locator('[data-barber-id="102"]')).toHaveClass(/is-map-selected/);
  await expect(page.locator('.professional-map-marker.is-selected')).toHaveAttribute('data-professional-ids', /102/);
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', latitude!);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  await popup.getByRole('link', { name: 'Ver perfil', exact: true }).click();
  await expect(page.locator('.public-identity')).toContainText('Bruno Centro');
});

test('tarjeta selecciona marcador, reserva conserva el perfil y configuración impide agendar', async ({ page }) => {
  await fixture(page); await ready(page, '/barberos');
  await page.locator('#barber-search').fill('Elena');
  await selectFromCard(page, 'Elena Configuración');
  const configuring = page.getByRole('group', { name: 'Información de Elena Configuración', exact: true });
  await expect(configuring).toContainText('Reservas no habilitadas');
  await expect(configuring.getByRole('link', { name: 'Reservar hora', exact: true })).toHaveCount(0);
  await expect(page.locator('.professional-map-marker.is-configuring .professional-map-pin')).toHaveCSS('background-color', 'rgb(203, 213, 225)');
  await expect.poll(() => page.evaluate(() => {
    const close = document.querySelector('.leaflet-popup-close-button')!.getBoundingClientRect();
    const bounds = document.querySelector('#client-location [data-geo-map]')!.getBoundingClientRect();
    return close.top >= bounds.top && close.bottom <= bounds.bottom;
  })).toBe(true);
  await page.getByRole('button', { name: 'Cerrar información del mapa' }).click();
  await page.locator('#barber-search').fill('');
  await selectFromCard(page, 'Ana Centro');
  const popup = page.getByRole('group', { name: 'Información de Ana Centro', exact: true });
  await expect(popup.locator('img')).toHaveAttribute('src', '/test-fixtures/map-profile.png');
  await popup.getByRole('link', { name: 'Reservar hora', exact: true }).click();
  await expect(page).toHaveURL(/\/booking\?barbero=11#servicios$/);
  await expect(page.locator('.booking-barber-card')).toContainText('Ana Centro');
  await expect(page.locator('.booking-service-card')).toHaveCount(1);
});

test('el mapa incluye otras páginas y seleccionar un profesional muestra su tarjeta', async ({ page }) => {
  const data = Array.from({ length: 12 }, (_, index) => ({ ...records[0], id: 200 + index, nombre: `Profesional ${String(index).padStart(2, '0')}`,
    perfilBarbero: { ...records[0].perfilBarbero, id: 50 + index, lugarTrabajo: { ...records[0].perfilBarbero.lugarTrabajo, ...north(.5) } } }));
  await fixture(page, 'original', data); await ready(page, '/barberos'); await openMap(page);
  await expect(page.locator('.barber-profile-card')).toHaveCount(8);
  await expect.poll(() => mappedIds(page)).toEqual(data.map(item => item.id));
  await page.locator('.professional-map-marker').click();
  await page.locator('[data-map-professional="211"]').press('Enter');
  await expect(page.locator('[data-barber-id="211"]')).toHaveClass(/is-map-selected/);
  await expect(page.locator('.barber-profile-card')).toHaveCount(4);
});

test('selección manual funciona en un origen HTTP no seguro sin solicitar GPS', async ({ page, baseURL }) => {
  await fixture(page);
  await page.route('http://cbc-map.test/**', async route => {
    const url = new URL(route.request().url());
    const response = await page.request.get(`${baseURL}${url.pathname}${url.search}`);
    return route.fulfill({ response });
  });
  await page.goto('http://cbc-map.test/barberos');
  expect(await page.evaluate(() => isSecureContext)).toBe(false);
  await page.locator('#client-map-toggle').click();
  await map(page).scrollIntoViewIfNeeded(); await expect(map(page)).toHaveClass(/leaflet-container/);
  await map(page).press('Enter');
  await expect(page.locator('#client-location-status')).toHaveText('Ubicación manual seleccionada.');
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  await page.locator('#nearby-clear').click(); await page.locator('#nearby-toggle').click();
  await expect(page.locator('#client-location-status')).toContainText('HTTPS');
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
  // Drain forwarded HTTP assets before Playwright disposes the request context.
  await page.unrouteAll({ behavior: 'wait' });
});

test('un error de teselas mantiene la selección manual y los marcadores; los textos no ejecutan HTML', async ({ page }) => {
  const data = [{ ...records[0], nombre: '<img src=x onerror="window.mapInjected=1">', perfilBarbero: { ...records[0].perfilBarbero, foto_perfil: 'javascript:alert(1)' } }];
  await fixture(page, 'original', data);
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await ready(page, '/barberos'); await openMap(page);
  await expect(page.locator('[data-geo-map-error]')).toBeVisible();
  await page.locator('.professional-map-marker').press('Enter');
  await expect(page.locator('.map-professional-detail h3')).toHaveText(data[0].nombre);
  await expect(page.locator('.map-professional-detail h3 img')).toHaveCount(0);
  await expect(page.locator('.map-professional-photo')).not.toHaveAttribute('src', /javascript:/);
  expect(await page.evaluate(() => (window as any).mapInjected)).toBeUndefined();
  await page.getByRole('button', { name: 'Cerrar información del mapa' }).click();
  await map(page).press('Enter');
  await expect(page.locator('.geo-client-marker')).toHaveCount(1);
});

for (const theme of ['original', 'light', 'dark']) for (const width of [320, 390, 768, 1366]) {
  test(`mapa, popup y teclado en ${theme} a ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page, theme); await ready(page, '/barberos');
    await page.locator('#nearby-toggle').click();
    await selectFromCard(page, 'Ana Centro');
    const popup = page.getByRole('group', { name: 'Información de Ana Centro', exact: true });
    await expect(popup).toContainText('0,5 km');
    await expect(page.locator('.geo-client-marker span')).toHaveCSS('background-color', 'rgb(18, 97, 216)');
    await expect(page.locator('.professional-map-pin').first()).toHaveCSS('background-color', 'rgb(255, 201, 40)');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const scan = await new AxeBuilder({ page }).include('#nearby-filters').include('#barbers-grid')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(scan.violations).toEqual([]);
    await map(page).scrollIntoViewIfNeeded();
    if (width <= 1180) {
      const navigation = (await page.locator('.panel-sidebar').boundingBox())!;
      expect(navigation.y + navigation.height).toBeLessThanOrEqual((await map(page).boundingBox())!.y);
    }
    await page.locator('#client-manual-location').screenshot({ path: info.outputPath('detalle-mapa.png') });
    await page.screenshot({ path: info.outputPath('mapa-profesionales.png'), fullPage: true });
    await popup.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(page.locator('.professional-map-marker.is-selected')).toBeFocused();
  });
}

test('encuadra antes de pedir teselas y no carga un zoom inicial que luego descarta', async ({ page }) => {
  await fixture(page);
  const zooms = new Set<string>();
  await page.route('https://tile.openstreetmap.org/**', route => {
    zooms.add(new URL(route.request().url()).pathname.split('/')[1]);
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#062544"/></svg>' });
  });
  await ready(page, '/barberos');
  await expect(page.locator('.barber-profile-card')).toHaveCount(7);
  expect(zooms.size).toBe(0);
  await page.locator('#nearby-toggle').click();
  await map(page).scrollIntoViewIfNeeded();
  await expect.poll(() => mappedIds(page)).toEqual([101, 102, 103, 105]);
  await expect(map(page).locator('.leaflet-tile-loaded').first()).toBeVisible();
  expect(zooms.size).toBe(1);
});

test('la ficha abierta sincroniza el permiso de reserva cuando termina de validarse la sesión', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ id: 1, rol: 'barbero' })));
  let release!: () => void;
  const validation = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/me', async route => {
    await validation;
    return route.fulfill({ json: { id: 1, nombre: 'Cliente', rol: 'cliente', aprobado: true } });
  });
  await ready(page, '/barberos');
  await selectFromCard(page, 'Ana Centro');
  const popup = page.getByRole('group', { name: 'Información de Ana Centro', exact: true });
  await expect(popup.getByRole('link', { name: 'Reservar hora', exact: true })).toHaveCount(0);
  release();
  await expect(popup.getByRole('link', { name: 'Reservar hora', exact: true })).toHaveAttribute('href', '/booking?barbero=11#servicios');
});
