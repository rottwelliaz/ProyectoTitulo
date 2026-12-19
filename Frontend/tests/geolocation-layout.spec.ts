import { test, expect as baseExpect, type Page } from '@playwright/test';
const expect = baseExpect.configure({ timeout: 25000 });
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { mockMapTiles } from './map-fixture';
import { protect } from './audit-20261127-safety';

const origin = { latitude: -36.827, longitude: -73.0498, accuracy: 20 };
const professionals = [.5, 2, 4, 8, 15].map((km, index) => ({
  id: index + 20, nombre: `Profesional ${km}`, rol: 'barbero', aprobado: true,
  perfilBarbero: { id: index + 10,
    lugarTrabajo: { nombre_barberia: 'Conce Barber Club', direccion: 'Concepción', latitud: origin.latitude + km / 6371.0088 * 180 / Math.PI, longitud: origin.longitude },
    servicios: [{ id: `s${index}`, nombre_servicio: 'Corte y barba', precio: 12000 }],
  },
}));
const historical = { id: 99, nombre: 'Profesional sin coordenadas', rol: 'barbero', aprobado: true, perfilBarbero: { id: 99, lugarTrabajo: null, servicios: [] } };

async function catalog(page: Page, theme = 'original', authenticated = true) {
  await protect(page.context());
  await mockMapTiles(page);
  await qualityFixture(page, 'cliente', theme);
  if (!authenticated) await page.addInitScript(() => { localStorage.removeItem('token'); localStorage.removeItem('user'); });
  await page.route('**/api/usuarios?*', route => route.fulfill({ json: [...professionals, historical] }));
  await page.route('**/api/usuarios/barberos/calificaciones', route => route.fulfill({ json: professionals.map(item => ({ barberoId: item.perfilBarbero.id, total: 3, promedio: 4.67 })) }));
  await ready(page, '/barberos');
  await expect(page.locator('.barber-profile-card')).toHaveCount(6);
  if (authenticated) await expect(page.locator('[data-client-panel]')).toBeVisible();
}

async function screenshot(page: Page, path: string) {
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo({ top: 0, behavior: 'instant' }); });
  await page.screenshot({ path, fullPage: true });
}

for (const theme of ['original', 'light', 'dark']) for (const width of [1920, 1366, 1024, 768, 390, 360]) {
  test(`geolocalización compacta ${theme} a ${width}px`, async ({ page, context }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: width > 1000 ? 1080 : 844 });
    await context.grantPermissions(['geolocation']); await context.setGeolocation(origin);
    await catalog(page, theme);
    const cards = page.locator('.barber-profile-card');
    const originalCard = (await cards.first().boundingBox())!;
    const originalPhoto = (await cards.first().locator('.barber-profile-photo').boundingBox())!;
    const mapPanel = page.locator('#client-manual-location');
    const mapToggle = page.getByRole('button', { name: 'Elegir punto en mapa', exact: true });
    await expect(mapPanel).toBeHidden();
    await expect(page.locator('.leaflet-container')).toHaveCount(0);
    await expect(page.locator('#nearby-toggle')).toHaveAttribute('aria-pressed', 'false');
    const controls = await page.locator('.nearby-controls > button:visible, #distance-filter').evaluateAll(nodes => nodes.map(element => {
      const bounds = element.getBoundingClientRect();
      return { width: bounds.width, height: bounds.height, left: bounds.left, right: bounds.right };
    }));
    expect(controls.every(control => control.height >= 44 && control.left >= 0 && control.right <= width)).toBe(true);
    expect(Math.max(...controls.map(control => control.height)) - Math.min(...controls.map(control => control.height))).toBeLessThan(1);
    expect(controls[0].width).toBeLessThan(180);
    await screenshot(page, info.outputPath('varios-resultados.png'));

    // The shared fixture freezes 2030 for booking; native fixes use the real device date.
    await page.clock.setFixedTime(new Date());
    await page.locator('#nearby-toggle').click();
    // Emit a fresh device reading after observation starts; the initial emulated fix is older.
    await context.setGeolocation(origin);
    await expect(page.locator('#client-location-status')).toContainText('Ubicación detectada');
    await expect(cards).toHaveCount(3);
    await expect(mapPanel).toBeVisible();
    await page.locator('#distance-filter').selectOption('1');
    await expect(cards).toHaveCount(1);
    expect((await cards.boundingBox())!.width).toBeCloseTo(originalCard.width, 0);
    expect((await cards.boundingBox())!.x).toBeCloseTo(originalCard.x, 0);
    expect((await cards.locator('.barber-profile-photo').boundingBox())!.height).toBeCloseTo(originalPhoto.height, 2);
    await expect(cards.locator('.barber-distance')).toContainText('0,5 km');
    await screenshot(page, info.outputPath('una-tarjeta.png'));

    await page.locator('#list-view').click();
    await expect(page.locator('#barbers-grid')).toHaveClass(/is-list/);
    expect((await cards.locator('.barber-profile-photo').boundingBox())!.height).toBeCloseTo(width <= 720 ? 80 : 160, 2);
    const actions = await cards.locator('.barber-card-actions > a').evaluateAll(nodes => nodes.map(element => element.getBoundingClientRect().width));
    expect(actions.every(size => size <= 220)).toBe(true);
    await expect(cards.locator('.barber-distance')).toContainText('0,5 km');
    await screenshot(page, info.outputPath('una-fila.png'));
    await page.locator('#cards-view').click();

    await mapToggle.click();
    await expect(mapPanel).toBeVisible();
    await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
    await expect(cards).toHaveCount(6);
    await expect(mapToggle).toHaveAttribute('aria-expanded', 'true');
    const map = page.locator('#client-location [data-geo-map]');
    await map.scrollIntoViewIfNeeded();
    await expect(map).toHaveClass(/leaflet-container/);
    await expect.poll(() => map.locator('.leaflet-tile-loaded').count()).toBeGreaterThan(0);
    const mapBounds = (await map.boundingBox())!;
    expect(mapBounds.height).toBeGreaterThanOrEqual(320); expect(mapBounds.height).toBeLessThanOrEqual(400);
    expect(mapBounds.width).toBeLessThanOrEqual((await mapPanel.boundingBox())!.width);
    await expect(map.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap');
    await map.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
    await expect(page.locator('#client-location-status')).toHaveText('Ubicación manual seleccionada.');
    const marker = map.locator('.geo-marker');
    await expect(marker).toHaveCount(1);
    const latitude = await page.locator('#client-location').getAttribute('data-latitud');
    const markerBounds = (await marker.boundingBox())!;
    await page.mouse.move(markerBounds.x + 13, markerBounds.y + 13);
    await page.mouse.down(); await page.mouse.move(markerBounds.x + 40, markerBounds.y + 35, { steps: 8 }); await page.mouse.up();
    await expect(page.locator('#client-location')).not.toHaveAttribute('data-latitud', latitude!);
    await page.locator('#client-location .leaflet-control-zoom-in').click();
    await screenshot(page, info.outputPath('mapa-abierto.png'));

    const scan = await new AxeBuilder({ page }).include('.barbers-filters').include('#barbers-grid')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(scan.violations).toEqual([]);
    await mapToggle.click(); await expect(mapPanel).toBeVisible();
    await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', '');
    await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
    await page.locator('#distance-filter').focus();
    await page.keyboard.press('Tab');
    await expect(mapToggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(mapPanel).toBeVisible();
    await expect(map.locator('.leaflet-tile-loaded').first()).toBeVisible();
    await expect(mapToggle).toBeFocused();
    expect(await mapToggle.evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe('none');
    await page.locator('#nearby-clear').click();
    await expect(mapPanel).toBeHidden(); await expect(cards).toHaveCount(6);
    await expect(page.locator('#distance-filter')).toHaveValue('1');
    await expect(page.locator('.barber-distance')).toHaveCount(0);
    await expect(page.locator('#client-location-status')).toHaveText('Filtro geográfico desactivado.');
    await page.locator('#barber-search').fill('Sin coincidencias');
    await expect(cards).toHaveCount(0);
    await expect(page.locator('#barbers-grid')).toContainText('No hay barberos que coincidan');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('selección manual directa no solicita permiso; puede elegir otro punto y quitar el filtro', async ({ page }) => {
  await page.addInitScript(() => { (window as any).geoCalls = 0; Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { clearWatch() {}, watchPosition() { (window as any).geoCalls++; } } }); });
  await catalog(page);
  await page.locator('#client-map-toggle').click();
  const map = page.locator('#client-location [data-geo-map]'); await map.scrollIntoViewIfNeeded();
  await expect(map).toHaveClass(/leaflet-container/);
  await map.focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#client-location-status')).toHaveText('Ubicación manual seleccionada.');
  await page.locator('#client-map-toggle').click();
  await expect(page.locator('#client-manual-location')).toBeVisible();
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', '');
  await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
  await expect(page.locator('.barber-profile-card')).toHaveCount(6);
  await map.press('Enter');
  await expect(page.locator('.barber-distance')).toHaveCount(3);
  await page.locator('#nearby-clear').click();
  await expect(page.locator('#client-manual-location')).toBeHidden();
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', '');
  await expect(page.locator('.professional-map-marker, .professional-search-radius, .geo-client-marker')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).geoCalls)).toBe(0);
});

test('puede desactivar durante la solicitud e ignora su respuesta tardía', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { clearWatch() { (window as any).geoCleared = true; }, watchPosition(success: (position: unknown) => void) { (window as any).resolveGeo = success; return 1; } } }));
  await catalog(page);
  await page.locator('#nearby-toggle').click();
  await expect(page.locator('#nearby-toggle')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#nearby-search-message')).toHaveText('Buscando barberos cerca de ti...');
  await page.locator('#nearby-clear').click();
  expect(await page.evaluate(() => (window as any).geoCleared)).toBe(true);
  await page.evaluate(origin => (window as any).resolveGeo({ timestamp: Date.now(), coords: origin }), origin);
  await expect(page.locator('#nearby-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#nearby-toggle')).not.toHaveAttribute('aria-busy');
  await expect(page.locator('.barber-distance')).toHaveCount(0);
  await expect(page.locator('.barber-profile-card')).toHaveCount(6);
});

test('tarjeta única de invitado conserva el ancho de la cuadrícula', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await catalog(page, 'light', false);
  const width = (await page.locator('.barber-profile-card').first().boundingBox())!.width;
  await page.locator('#barber-search').fill('Profesional 0.5');
  const card = page.locator('.barber-profile-card'); await expect(card).toHaveCount(1);
  expect((await card.boundingBox())!.width).toBeCloseTo(width, 0);
});
