import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';

const service = { id: 'cut', nombre_servicio: 'Corte y perfilado de barba', precio: 12000 };
const place = { nombre_barberia: 'Club de prueba', direccion: 'Concepción Centro 123', latitud: -36.827, longitud: -73.0498 };
const coverPhoto = '/test-fixtures/homefoto.png';
const profileLogo = '/test-fixtures/logotesis.png';
const records = [
  { id: 20, nombre: 'A. Profesional con portada', perfilBarbero: { id: 10, lugarTrabajo: place, servicios: [service] } },
  { id: 21, nombre: 'B. Profesional con nombre extenso y asesoría de imagen', perfilBarbero: { id: 11, foto_perfil: coverPhoto, lugarTrabajo: { ...place, direccion: 'Camino Nonguén 123, local 2, sector Universidad del Biobío, Concepción' }, servicios: [service] } },
  { id: 22, nombre: 'C. Perfil con logotipo', perfilBarbero: { id: 12, foto_perfil: profileLogo, lugarTrabajo: null, servicios: [] } },
  { id: 23, nombre: 'D. Profesional sin servicios', perfilBarbero: { id: 13, lugarTrabajo: place, servicios: [] } },
  { id: 24, nombre: 'E. Servicios y evaluaciones válidos', perfilBarbero: { id: 14, lugarTrabajo: {}, servicios: [service] } },
  { id: 25, nombre: 'F. Servicios sin establecimiento', perfilBarbero: { id: 15, foto_perfil: profileLogo, lugarTrabajo: null, servicios: [service] } },
].map(record => ({ ...record, rol: 'barbero', aprobado: true }));

for (const theme of ['original', 'light', 'dark']) for (const width of [1920, 1366, 1024, 768, 390, 360]) {
  test(`acabado del catálogo en ${theme} a ${width}px`, async ({ page, context }, info) => {
    test.setTimeout(90000); // Two accessibility scans, two captures and persistence checks share the case.
    await page.setViewportSize({ width, height: width > 1000 ? 1080 : 844 });
    await protect(context);
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: place.latitud, longitude: place.longitud, accuracy: 20 });
    await qualityFixture(page, 'cliente', theme);
    for (const photo of [coverPhoto, profileLogo]) {
      const path = fileURLToPath(new URL(`../src/assets/${photo.split('/').at(-1)}`, import.meta.url));
      await page.route(`**${photo}`, route => route.fulfill({ path }));
    }
    await page.route('**/api/usuarios?*', route => route.fulfill({ json: records }));
    await page.route('**/api/usuarios/barberos/calificaciones', route => route.fulfill({ json: [10, 11, 14, 15].map(barberoId => ({ barberoId, total: 3, promedio: 14 / 3 })) }));
    await ready(page, '/barberos');
    const cards = page.locator('.barber-profile-card');
    await expect(cards).toHaveCount(6);
    await expect(page.locator('#sort-filter')).toHaveValue('bookable-first');
    const captionFits = await page.locator('#sort-filter').evaluate(select => {
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = getComputedStyle(select).font;
      return context.measureText('Disponibles para reservar primero').width <= select.clientWidth;
    });
    expect(captionFits).toBe(true);
    await expect(page.locator('.barbers-group-heading h2')).toHaveText(['Profesionales disponibles para reservar', 'Profesionales en configuración']);
    await expect(page.locator('.barbers-group .barber-profile-card').evaluateAll(elements => elements.map(el => el.getAttribute('data-barber-id')))).resolves.toEqual(['20', '21', '24', '22', '23', '25']);
    await expect(page.locator('#barbers-count')).toHaveText('Mostrando 6 profesionales');
    await expect(page.locator('.barber-book-button')).toHaveCount(3);
    await expect(page.locator('.message-button')).toHaveCount(6);
    await expect(page.locator('[data-barber-id="20"] .profile-button').first()).toHaveAttribute('href', '/barbero?barbero=10');
    await expect(page.locator('[data-barber-id="20"] .message-button')).toHaveAttribute('href', '/mensajes?barbero=20');
    await expect(page.locator('[data-barber-id="20"] .barber-book-button')).toHaveAttribute('href', '/booking?barbero=10#servicios');
    await expect(page.locator('.availability.is-configuring')).toHaveCount(3);
    await expect(page.locator('.barber-profile-note')).toHaveCount(0);
    await expect(page.locator('[data-barber-id="22"] .availability')).toHaveText('Perfil en configuración');
    const incomplete = page.locator('[data-barber-id="22"]');
    await expect(incomplete.getByText('Perfil en configuración', { exact: true })).toHaveCount(1);
    await expect(incomplete).not.toContainText('Sin servicios');
    await expect(incomplete).not.toContainText(/Barbería no informada|Sin evaluaciones|Sin servicios registrados|Dirección no informada/);
    await expect(incomplete.locator('.barber-book-button')).toHaveCount(0);
    await expect(page.locator('[data-barber-id="23"]')).toContainText(place.nombre_barberia);
    await expect(page.locator('[data-barber-id="23"]')).toContainText(place.direccion);
    await expect(page.locator('[data-barber-id="24"] .availability')).toHaveText('Con servicios');
    await expect(page.locator('[data-barber-id="20"] .availability')).toHaveText('Con servicios');
    await expect(page.locator('[data-barber-id="24"]')).toContainText('4,67 estrellas (3 evaluaciones)');
    await expect(page.locator('[data-barber-id="24"]')).toContainText(service.nombre_servicio);
    await expect(page.locator('[data-barber-id="25"] .barber-book-button')).toHaveCount(0);

    const alignment = await cards.evaluateAll(elements => elements.map(card => {
      const bounds = card.getBoundingClientRect();
      const action = card.querySelector('.barber-card-actions > a')!.getBoundingClientRect();
      const info = card.querySelector('.barber-profile-info')!.getBoundingClientRect();
      return { id: card.getAttribute('data-barber-id'), compact: card.classList.contains('is-configuring'), row: bounds.top, height: bounds.height, actionsTop: action.top, gap: action.top - info.bottom, photoHeight: card.querySelector('.barber-profile-photo')!.getBoundingClientRect().height, contained: [...card.querySelectorAll<HTMLElement>('.barber-profile-info, .barber-card-actions, a, h2')].every(element => element.scrollWidth <= element.clientWidth + 1) };
    }));
    for (const card of alignment.filter(card => card.compact)) {
      expect(card.gap).toBeGreaterThanOrEqual(12);
      expect(card.gap).toBeLessThanOrEqual(16);
    }
    for (const card of alignment.filter(card => !card.compact)) {
      const row = alignment.filter(peer => !peer.compact && Math.abs(peer.row - card.row) < 1);
      expect(Math.max(...row.map(peer => peer.height)) - Math.min(...row.map(peer => peer.height))).toBeLessThan(1);
      expect(Math.max(...row.map(peer => peer.actionsTop)) - Math.min(...row.map(peer => peer.actionsTop))).toBeLessThan(1);
    }
    expect(alignment.find(card => card.id === '22')!.height).toBeLessThan(alignment.find(card => card.id === '21')!.height - 60);
    expect(alignment.every(card => card.photoHeight === 180 && card.contained)).toBe(true);
    const images = page.locator('.barber-profile-photo img');
    await expect(images).toHaveCount(6);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
      await expect(image).toHaveCSS('object-fit', 'contain');
    }
    const placeholder = page.locator('[data-barber-id="20"] .barber-profile-photo');
    await expect(placeholder).toHaveClass(/is-placeholder/);
    await expect(placeholder).toHaveCSS('background-image', 'none');
    await expect(placeholder.locator('img')).toHaveAttribute('src', /logotesis/);
    await expect(placeholder.locator('img')).toHaveAttribute('alt', '');
    const mark = (await placeholder.locator('img').boundingBox())!;
    expect(mark.width).toBeLessThanOrEqual(96);
    expect(mark.height).toBeLessThanOrEqual(96);
    const cover = (await placeholder.boundingBox())!;
    expect(Math.abs(mark.x + mark.width / 2 - cover.x - cover.width / 2)).toBeLessThan(1);
    await expect(page.locator('[data-barber-id="21"] .barber-profile-photo img')).toHaveAttribute('src', coverPhoto);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const gridScan = await new AxeBuilder({ page }).include('#barbers-grid').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(gridScan.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath('tarjetas.png'), fullPage: true });

    await expect(page.locator('.nearby-radius')).toContainText('Radio:');
    await expect(page.locator('#nearby-filter-state')).toHaveText('Filtro desactivado');
    await page.clock.setFixedTime(new Date());
    await page.locator('#nearby-toggle').click();
    await context.setGeolocation({ latitude: place.latitud, longitude: place.longitud, accuracy: 20 });
    await expect(page.locator('#nearby-filter-state')).toHaveText('Filtro activo', { timeout: 25000 });
    await expect(cards).toHaveCount(3); // Includes the professional without services.
    await expect(page.locator('#barbers-count')).toHaveText('Mostrando 3 profesionales');
    await expect(page.locator('[data-barber-id="23"]')).toBeVisible();
    await page.locator('#distance-filter').selectOption('20');
    await expect(cards).toHaveCount(3);
    await page.locator('#nearby-clear').click();
    await expect(page.locator('#nearby-filter-state')).toHaveText('Filtro desactivado');
    await expect(cards).toHaveCount(6);
    await expect(page.locator('#distance-filter')).toHaveValue('20');

    await page.locator('#list-view').click();
    await expect(page.locator('#barbers-grid')).toHaveClass(/is-list/);
    for (const image of await images.all()) await image.scrollIntoViewIfNeeded();
    const badgesFit = await page.locator('.availability').evaluateAll(elements => elements.every(el => el.scrollWidth <= el.clientWidth + 1));
    expect(badgesFit).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const scan = await new AxeBuilder({ page }).include('.barbers-filters').include('#barbers-grid')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(scan.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.screenshot({ path: info.outputPath('lista.png'), fullPage: true });
    await page.locator('#barber-search').fill('A. Profesional con portada');
    await expect(cards).toHaveCount(1);
    await expect(page.locator('#barbers-count')).toHaveText('Mostrando 1 profesional');
    const favorite = page.getByRole('button', { name: 'Guardar a A. Profesional con portada', exact: true });
    await favorite.focus();
    await page.keyboard.press('Enter');
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Guardar a A. Profesional con portada', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
}
