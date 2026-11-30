import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';

interface Service { id: string; nombre_servicio: string; descripcion: string | null; precio: number; activo: boolean }
const records: Service[] = [
  { id: 'cut', nombre_servicio: 'Corte de cabello', descripcion: 'Corte moderno y terminaciones.', precio: 12000, activo: true },
  { id: 'beard', nombre_servicio: 'Barba', descripcion: null, precio: 120, activo: false },
  { id: 'long', nombre_servicio: 'Corte completo y asesoría de imagen para ocasiones especiales', descripcion: 'Descripción extensa del servicio con todos los detalles de la atención. '.repeat(4).slice(0, 300), precio: 35000, activo: true },
  { id: 'word', nombre_servicio: 'Perfilado', descripcion: 'DetalleSinEspacios'.repeat(12), precio: 7000, activo: true },
];

async function fixture(page: Page, theme = 'original', data = records) {
  await protect(page.context());
  await qualityFixture(page, 'barbero', theme);
  const state = { items: structuredClone(data), writes: [] as { method: string; path: string; body: unknown }[], failLoad: false, failWrite: false };
  await page.route('**/api/servicios**', route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
    if (method === 'GET') return route.fulfill({ status: state.failLoad ? 503 : 200, json: state.failLoad ? { message: 'No se pudieron cargar los servicios.' } : state.items });
    const body: unknown = method === 'DELETE' ? null : request.postDataJSON();
    state.writes.push({ method, path, body });
    if (state.failWrite) return route.fulfill({ status: 409, json: { message: 'Este servicio tiene reservas asociadas.' } });
    if (method === 'POST') {
      const item = { ...(body as Omit<Service, 'id' | 'activo'>), id: 'new', activo: true };
      state.items.push(item);
      return route.fulfill({ status: 201, json: item });
    }
    const item = state.items.find(item => item.id === path.split('/').pop())!;
    if (method === 'DELETE') { item.activo = false; return route.fulfill({ status: 204 }); }
    Object.assign(item, body);
    return route.fulfill({ json: item });
  });
  return state;
}

for (const theme of ['original', 'light', 'dark']) for (const width of [1920, 1366, 1024, 768, 390, 360]) {
  test(`tarjetas de servicios ${theme} a ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width >= 1024 ? 1080 : 844 });
    await fixture(page, theme);
    await ready(page, '/perfil-profesional#servicios-profesional');
    const panel = page.locator('#servicios-profesional');
    await expect(page.getByRole('tab', { name: 'Servicios', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('heading', { name: 'Mis servicios', exact: true })).toBeVisible();
    const cards = panel.locator('.pro-service-item');
    await expect(cards).toHaveCount(4);
    await expect(cards.first()).toHaveAccessibleName(records[0].nombre_servicio);
    await expect(cards.first().locator('.service-card-price')).toHaveText('Precio$12.000');
    await expect(cards.nth(1).locator('.service-card-price')).toHaveText('Precio$120');
    await expect(cards.nth(1).locator('.service-status')).toHaveText('Inactivo');
    await expect(cards.nth(1).getByRole('button', { name: 'Retirar', exact: true })).toBeDisabled();
    await expect(cards.nth(1)).toContainText('Sin descripción');
    await expect(cards.nth(2)).toContainText(records[2].descripcion!);
    await expect(panel).not.toContainText('Duración');
    const bounds = await cards.evaluateAll(elements => elements.map(el => ({
      x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y, width: el.getBoundingClientRect().width,
      fit: [...el.querySelectorAll<HTMLElement>('h3, p, button, b')].every(child => child.scrollWidth <= child.clientWidth + 1 && child.scrollHeight <= child.clientHeight + 1),
    })));
    expect(bounds.filter(b => Math.abs(b.y - bounds[0].y) < 1).length).toBe(width > 760 ? 2 : 1);
    expect(Math.max(...bounds.map(b => b.width)) - Math.min(...bounds.map(b => b.width))).toBeLessThan(1);
    expect(bounds.every(b => b.fit)).toBe(true);
    const actions = await panel.locator('.professional-inline-actions button').evaluateAll(elements => elements.map(el => el.getBoundingClientRect()));
    expect(actions.every(bounds => bounds.height >= 44)).toBe(true);
    await cards.first().getByRole('button', { name: 'Editar', exact: true }).focus();
    expect(await page.locator(':focus').evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo({ top: 0, behavior: 'instant' }); });
    const scan = await new AxeBuilder({ page }).include('#servicios-profesional').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(scan.violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('servicios.png'), fullPage: true });
    await page.getByRole('tab', { name: 'Semana laboral', exact: true }).click();
    await expect(panel).toBeHidden();
    await page.getByRole('tab', { name: 'Servicios', exact: true }).click();
    await expect(cards).toHaveCount(4);
  });
}

test('una tarjeta conserva el ancho de una columna; el listado vacío mantiene Agregar servicio', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const state = await fixture(page, 'original', [records[0]]);
  await ready(page, '/perfil-profesional#servicios-profesional');
  const card = (await page.locator('.pro-service-item').boundingBox())!;
  const grid = (await page.locator('#professional-services').boundingBox())!;
  expect(card.width).toBeLessThan(grid.width * .55);
  state.items = [];
  await page.reload();
  await expect(page.locator('.pro-service-item')).toHaveCount(0);
  await expect(page.getByText('Aún no tienes servicios registrados.')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Agregar servicio', exact: true })).toBeEnabled();
});

test('crear, editar, desactivar, activar y retirar conservan payloads y confirmación; cancelar no retira', async ({ page }) => {
  const state = await fixture(page);
  await ready(page, '/perfil-profesional#servicios-profesional');
  await page.getByRole('button', { name: '+ Agregar servicio', exact: true }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Agregar servicio', exact: true });
  await dialog.getByLabel('Nombre del servicio').fill('Corte nuevo');
  await dialog.getByLabel('Descripción', { exact: true }).fill('Descripción nueva');
  await dialog.getByLabel('Precio (CLP)').fill('18000');
  await dialog.getByRole('button', { name: 'Guardar servicio', exact: true }).click();
  const card = page.getByRole('article', { name: 'Corte nuevo', exact: true });
  await expect(card.locator('.service-card-price')).toHaveText('Precio$18.000');
  await card.getByRole('button', { name: 'Editar', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Editar servicio', exact: true });
  await edit.getByLabel('Precio (CLP)').fill('20000');
  await edit.getByRole('button', { name: 'Guardar servicio', exact: true }).click();
  await expect(card.locator('.service-card-price')).toHaveText('Precio$20.000');
  await card.getByRole('button', { name: 'Desactivar', exact: true }).click();
  await expect(card.locator('.service-status')).toHaveText('Inactivo');
  await expect(card.getByRole('button', { name: 'Retirar', exact: true })).toBeDisabled();
  await card.getByRole('button', { name: 'Activar', exact: true }).click();
  await expect(card.locator('.service-status')).toHaveText('Activo');
  await card.getByRole('button', { name: 'Retirar', exact: true }).click();
  await expect(page.locator('.swal2-popup')).toContainText('Se desactivará y se conservará el historial de reservas.');
  await page.locator('.swal2-cancel').click();
  expect(state.writes.filter(write => write.method === 'DELETE')).toHaveLength(0);
  await card.getByRole('button', { name: 'Retirar', exact: true }).click();
  await page.getByRole('button', { name: 'Sí, retirar servicio', exact: true }).click();
  await expect(card.locator('.service-status')).toHaveText('Inactivo');
  expect(state.writes).toEqual([
    { method: 'POST', path: '/api/servicios', body: { nombre_servicio: 'Corte nuevo', descripcion: 'Descripción nueva', precio: 18000 } },
    { method: 'PUT', path: '/api/servicios/new', body: { nombre_servicio: 'Corte nuevo', descripcion: 'Descripción nueva', precio: 20000 } },
    { method: 'PUT', path: '/api/servicios/new', body: { activo: false } },
    { method: 'PUT', path: '/api/servicios/new', body: { activo: true } },
    { method: 'DELETE', path: '/api/servicios/new', body: null },
  ]);
});

test('validaciones y errores de reserva o carga conservan los datos y permiten reintentar', async ({ page }) => {
  const state = await fixture(page);
  state.failLoad = true;
  await ready(page, '/perfil-profesional#servicios-profesional');
  await expect(page.getByRole('alert')).toContainText('No se pudieron cargar los servicios.');
  state.failLoad = false;
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await expect(page.locator('.pro-service-item')).toHaveCount(4);
  await page.getByRole('button', { name: '+ Agregar servicio', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Agregar servicio', exact: true });
  await dialog.getByLabel('Nombre del servicio').fill('Prueba');
  await dialog.getByLabel('Precio (CLP)').fill('120');
  await dialog.getByRole('button', { name: 'Guardar servicio', exact: true }).click();
  expect(state.writes).toHaveLength(0);
  await dialog.getByLabel('Precio (CLP)').fill('12000');
  state.failWrite = true;
  await dialog.getByRole('button', { name: 'Guardar servicio', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Este servicio tiene reservas asociadas.');
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await page.getByRole('article', { name: 'Corte de cabello', exact: true }).getByRole('button', { name: 'Desactivar', exact: true }).click();
  await expect(page.locator('.cbc-notification')).toContainText('No se pudo actualizar el servicio.');
  await page.locator('.cbc-notification').getByRole('button', { name: 'Entendido', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Corte de cabello', exact: true }).locator('.service-status')).toHaveText('Activo');
});
