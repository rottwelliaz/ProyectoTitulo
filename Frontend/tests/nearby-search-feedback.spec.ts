import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';
import { mockMapTiles } from './map-fixture';

const origin = { latitude: -36.827, longitude: -73.0498, accuracy: 20 };
const records = (distances: number[]) => distances.map((km, index) => ({ id: index + 20, nombre: `Profesional ${km}`, rol: 'barbero', aprobado: true,
  perfilBarbero: { id: index + 10, lugarTrabajo: { nombre_barberia: 'Conce Barber Club', direccion: 'Concepción',
    latitud: origin.latitude + km / 6371.0088 * 180 / Math.PI, longitud: origin.longitude },
    servicios: [{ id: `s${index}`, nombre_servicio: 'Corte', precio: 10000 }] } }));
const feedback = (page: Page) => page.locator('#nearby-search-feedback');
const cards = (page: Page) => page.locator('.barber-profile-card');

async function catalog(page: Page, options: { distances?: number[]; theme?: string; catalogGate?: Promise<void> } = {}) {
  await protect(page.context()); await mockMapTiles(page); await qualityFixture(page, 'cliente', options.theme || 'original');
  await page.addInitScript(() => {
    const state: { calls: number; clears: number; success: unknown; failure: unknown } = (window as any).nearbyGeo = { calls: 0, clears: 0, success: null, failure: null };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      clearWatch() { state.clears++; },
      watchPosition(success: unknown, failure: unknown) { state.calls++; state.success = success; state.failure = failure; return state.calls; },
    } });
  });
  const data = records(options.distances || [.5, 2, 4, 8, 15, 25]);
  await page.route('**/api/usuarios?*', async route => { if (options.catalogGate) await options.catalogGate; await route.fulfill({ json: data }); });
  await ready(page, '/barberos');
  if (!options.catalogGate) await expect(cards(page)).toHaveCount(data.length);
  await page.clock.install({ time: new Date('2026-12-18T15:00:00Z') });
}
async function position(page: Page, accuracy = 20) {
  await page.evaluate(({ origin, accuracy }) => (window as any).nearbyGeo.success({ timestamp: Date.now(), coords: { ...origin, accuracy } }), { origin, accuracy });
  await page.clock.runFor(20000);
}
async function locate(page: Page) { await page.locator('#nearby-toggle').click(); await position(page); }

test('carga animada durante la obtención de ubicación, cinco radios conservados y resultados sin nuevas solicitudes GPS', async ({ page }) => {
  await catalog(page);
  await expect(page.locator('#distance-filter option')).toHaveText(['1 km', '3 km', '5 km', '10 km', '20 km']);
  expect(await page.evaluate(() => (window as any).nearbyGeo.calls)).toBe(0);
  await page.locator('#nearby-toggle').click();
  await expect(feedback(page)).toHaveAttribute('data-state', 'loading');
  await expect(page.locator('#nearby-search-message')).toHaveText('Buscando barberos cerca de ti...');
  await expect(page.locator('[data-nearby-spinner]')).toBeVisible();
  expect(await page.locator('[data-nearby-spinner]').evaluate(element => getComputedStyle(element).animationName)).toBe('nearby-spin');
  await expect(page.locator('#barbers-grid')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#barbers-grid')).toBeHidden();
  await expect(feedback(page)).not.toContainText('No encontramos');
  await page.evaluate(origin => (window as any).nearbyGeo.success({ timestamp: Date.now(), coords: origin }), origin);
  await page.clock.runFor(19000);
  await expect(feedback(page)).toHaveAttribute('data-state', 'loading');
  await page.clock.runFor(1000);
  await expect(feedback(page)).toBeHidden();
  for (const [radius, count] of [[1, 1], [3, 2], [5, 3], [10, 4], [20, 5]]) {
    await page.locator('#distance-filter').selectOption(String(radius));
    await expect(cards(page)).toHaveCount(count);
    await expect(feedback(page)).toBeHidden();
  }
  expect(await page.evaluate(() => (window as any).nearbyGeo.calls)).toBe(1);
});

test('la carga continúa hasta disponer del catálogo filtrado sin anticipar un estado vacío', async ({ page }) => {
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  await catalog(page, { catalogGate: gate });
  await locate(page);
  await expect(feedback(page)).toHaveAttribute('data-state', 'loading');
  await expect(page.locator('#barbers-grid')).toBeHidden();
  await expect(feedback(page)).not.toContainText('No encontramos');
  release();
  await expect(cards(page)).toHaveCount(3);
  await expect(feedback(page)).toBeHidden();
  await expect(page.locator('#barbers-grid')).toHaveAttribute('aria-busy', 'false');
});

test('amplía solo por petición 1→3→5→10→20, reutiliza coordenadas y permite quitar el filtro', async ({ page }) => {
  await catalog(page, { distances: [25] });
  await page.locator('#distance-filter').selectOption('1'); await locate(page);
  for (const [radius, next] of [[1, 3], [3, 5], [5, 10], [10, 20], [20, null]]) {
    await expect(feedback(page)).toHaveAttribute('data-state', 'empty');
    await expect(page.locator('#nearby-search-message')).toHaveText(`No encontramos barberos dentro de ${radius} km de tu ubicación`);
    await expect(page.locator('#distance-filter')).toHaveValue(String(radius));
    await page.clock.runFor(30000);
    await expect(page.locator('#distance-filter')).toHaveValue(String(radius));
    await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', String(origin.latitude));
    if (next) {
      await expect(page.locator('#nearby-expand')).toHaveText(`Ampliar búsqueda a ${next} km`);
      await page.locator('#nearby-expand').click();
    }
  }
  await expect(page.locator('#nearby-expand')).toBeHidden();
  await expect(feedback(page).getByRole('button')).toHaveCount(2);
  expect(await page.evaluate(() => (window as any).nearbyGeo.calls)).toBe(1);
  await page.locator('#nearby-remove-filter').click();
  await expect(cards(page)).toHaveCount(1);
  await expect(feedback(page)).toBeHidden();
  await expect(page.locator('#nearby-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#client-location')).toHaveAttribute('data-latitud', '');
});

for (const [radius, next, distance] of [[1, 3, 2], [3, 5, 4], [5, 10, 8], [10, 20, 15]]) {
  test(`ampliar ${radius}→${next} km actualiza el selector y encuentra profesionales`, async ({ page }) => {
    await catalog(page, { distances: [distance] });
    await page.locator('#distance-filter').selectOption(String(radius)); await locate(page);
    await expect(feedback(page)).toHaveAttribute('data-state', 'empty');
    await page.locator('#nearby-expand').click();
    await expect(page.locator('#distance-filter')).toHaveValue(String(next));
    await expect(cards(page)).toHaveCount(1); await expect(feedback(page)).toBeHidden();
    await expect(page.locator('#distance-filter')).toBeFocused();
    expect(await page.evaluate(() => (window as any).nearbyGeo.calls)).toBe(1);
  });
}

for (const code of [1, 2, 3, 'imprecise']) {
  test(`error ${code}: mensaje diferenciado, tres alternativas y reintento exitoso`, async ({ page }) => {
    await catalog(page); await page.locator('#nearby-toggle').click();
    if (code === 'imprecise') await position(page, 5000);
    else {
      await page.evaluate(code => (window as any).nearbyGeo.failure({ code }), code);
      await page.clock.runFor(20000);
    }
    await expect(feedback(page)).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#nearby-search-message')).toHaveText('No pudimos obtener tu ubicación');
    await expect(page.locator('#nearby-expand')).toBeHidden();
    await expect(feedback(page).getByRole('button')).toHaveCount(3);
    await expect(page.locator('#barbers-grid')).toBeVisible();
    await expect(feedback(page)).not.toContainText('No encontramos');
    await page.locator('#nearby-retry').click();
    await expect(feedback(page)).toHaveAttribute('data-state', 'loading');
    await position(page);
    await expect(feedback(page)).toBeHidden(); await expect(cards(page)).toHaveCount(3);
    expect(await page.evaluate(() => (window as any).nearbyGeo.calls)).toBe(2);
  });
}

for (const state of ['empty', 'error']) test(`selección manual y eliminación del filtro desde estado ${state}`, async ({ page }) => {
  await catalog(page, { distances: state === 'empty' ? [25] : [.5, 2, 4] });
  await page.locator('#nearby-toggle').click();
  if (state === 'empty') await position(page);
  else await page.evaluate(() => (window as any).nearbyGeo.failure({ code: 1 }));
  await expect(feedback(page)).toHaveAttribute('data-state', state);
  await page.locator('#nearby-select-manually').click();
  const map = page.locator('#client-location [data-geo-map]');
  await expect(map).toHaveClass(/leaflet-container/);
  await expect(page.locator('#client-manual-location')).toBeVisible();
  await expect(map).toBeFocused();
  await map.press('Enter');
  await expect(page.locator('#client-location-status')).toHaveText('Ubicación manual seleccionada.');
  await expect(page.locator('#client-location')).not.toHaveAttribute('data-latitud', '');
  expect(await page.evaluate(() => (window as any).nearbyGeo.calls)).toBe(1);
  await page.locator('#nearby-clear').click();
  await expect(feedback(page)).toBeHidden();
  await expect(cards(page)).toHaveCount(state === 'empty' ? 1 : 3);
});

test('quitar filtro desde error restaura el catálogo y cancelar GPS ignora respuestas tardías', async ({ page }) => {
  await catalog(page); await page.locator('#nearby-toggle').click();
  await page.evaluate(() => (window as any).nearbyGeo.failure({ code: 1 }));
  await page.locator('#nearby-remove-filter').click();
  await expect(feedback(page)).toBeHidden(); await expect(cards(page)).toHaveCount(6);
  await page.locator('#nearby-toggle').click();
  await expect(feedback(page)).toHaveAttribute('data-state', 'loading');
  await page.locator('#nearby-clear').click();
  await position(page);
  await expect(feedback(page)).toBeHidden(); await expect(cards(page)).toHaveCount(6);
  await expect(page.locator('#nearby-toggle')).not.toHaveAttribute('aria-busy');
});

test('no confunde ausencia por texto con falta de barberos dentro del radio', async ({ page }) => {
  await catalog(page); await locate(page);
  await page.locator('#barber-search').fill('Sin coincidencias');
  await expect(feedback(page)).toBeHidden();
  await expect(page.locator('#barbers-grid')).toContainText('No hay barberos que coincidan con los filtros.');
});

for (const theme of ['original', 'light', 'dark']) test(`estados accesibles y responsivos en tema ${theme}`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await catalog(page, { distances: [25], theme });
  await page.locator('#nearby-toggle').click();
  for (const state of ['loading', 'empty', 'error']) {
    if (state === 'empty') await position(page);
    if (state === 'error') { await page.locator('#nearby-toggle').click(); await page.evaluate(() => (window as any).nearbyGeo.failure({ code: 1 })); }
    await expect(feedback(page)).toHaveAttribute('data-state', state);
    const audit = await new AxeBuilder({ page }).include('#nearby-search-feedback').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(audit.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await feedback(page).screenshot({ path: testInfo.outputPath(`nearby-${theme}-${state}.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#nearby-retry').click();
  expect(await page.locator('[data-nearby-spinner]').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
});
