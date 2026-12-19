import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { fulfillDataTable } from './datatable-fixture';
import { protect } from './audit-20261127-safety';

async function fixture(page: Page, theme = 'original') {
  await protect(page.context()); await qualityFixture(page, 'admin', theme);
  await page.clock.setFixedTime(new Date('2026-09-01T02:30:00Z'));
  const state = { requests: [] as string[], empty: false, fail: false, delay: null as Promise<void> | null };
  const barbers = [11, 22].map((id, index) => ({ id, nombre: index ? 'Segundo barbero' : 'Examen Final', email: `barbero${id}@test.invalid`, telefono: '912345678', rol: 'barbero', aprobado: true,
    fecha_creacion: '2026-01-01T12:00:00Z', perfilBarbero: { id: id + 100, biografia: 'Biografía administrativa', servicios: [{ id: 'cut', nombre_servicio: 'Corte clásico', precio: 25000 }],
      lugarTrabajo: { nombre_barberia: 'Barbería de prueba', direccion: 'Dirección administrativa' }, _count: { citas: 15, servicios: 1 } } }));
  await page.route('**/api/usuarios/admin/dashboard**', route => fulfillDataTable(route, { json: { stats: { totalUsuarios: 2, clientes: 0, barberos: 2, barberosAprobados: 2, barberosPendientes: 0, admins: 1 }, barberos: barbers, clientes: [], admins: [], barberosPendientes: [] } }));
  await page.route('**/api/usuarios/*/atenciones?**', async route => {
    const url = new URL(route.request().url()); state.requests.push(url.pathname + url.search);
    const empty = state.empty, fail = state.fail;
    if (state.delay) await state.delay;
    if (fail) return route.fulfill({ status: 503, json: { message: 'No se pudieron cargar las atenciones del barbero' } });
    const barber = barbers.find(item => url.pathname.includes(`/${item.id}/`))!;
    const second = barber.id === 22;
    return route.fulfill({ json: { barbero: barber, desde: url.searchParams.get('desde'), hasta: url.searchParams.get('hasta'), zonaHoraria: 'America/Santiago', agrupacion: 'dia',
      resumen: { totalAtenciones: empty ? 0 : second ? 1 : 3, montoTotal: empty ? 0 : second ? 5000 : 17000, comisionTotal: empty ? 0 : second ? 100 : 340, atencionesSinPrecio: empty || second ? 0 : 1 },
      servicios: empty ? [] : second ? [{ id: 'beard', nombre: 'Barba', atenciones: 1, ingresosReferenciales: 5000, comision: 100, atencionesSinPrecio: 0, masSolicitado: false }] : [
        { id: 'cut', nombre: 'Corte clásico', atenciones: 2, ingresosReferenciales: 10000, comision: 200, atencionesSinPrecio: 1, masSolicitado: false },
        { id: 'beard', nombre: 'Barba', atenciones: 1, ingresosReferenciales: 7000, comision: 140, atencionesSinPrecio: 0, masSolicitado: false }],
      evolucion: [{ inicio: '2026-08-15', etiqueta: '15 ago', atenciones: empty ? 0 : second ? 1 : 3 }],
      atenciones: empty ? [] : second ? [{ fecha: '2026-08-15T14:00:00Z', servicio: 'Barba', precio: 5000, comision: 100 }] : [
        { fecha: '2026-08-15T14:00:00Z', servicio: 'Corte clásico', precio: 10000, comision: 200 },
        { fecha: '2026-08-15T15:00:00Z', servicio: 'Barba', precio: 7000, comision: 140 },
        { fecha: '2026-08-15T16:00:00Z', servicio: 'Corte clásico', precio: null, comision: null }] } });
  });
  await ready(page, '/admin'); await page.locator('[data-admin-tab="barberos"]').click();
  await expect(page.locator('#admin-barberos-list .admin-user-card')).toHaveCount(2);
  return state;
}
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Atenciones del profesional', exact: true });
async function open(page: Page, id = 11) { await page.locator(`[data-attentions-id="${id}"]`).click(); await expect(dialog(page).locator('[data-stat="attentions"]')).toBeVisible(); }

test('tarjeta simplificada y datos adicionales disponibles en edición administrativa', async ({ page }) => {
  const state = await fixture(page);
  const card = page.locator('#admin-barberos-list [data-user-id="11"]');
  await expect(card.getByRole('button')).toHaveCount(3);
  for (const name of ['Ver atenciones', 'Editar', 'Eliminar cuenta']) await expect(card.getByRole('button', { name, exact: true })).toBeVisible();
  for (const text of ['Teléfono:', 'Creado:', 'Citas:', 'Barbería:', 'Dirección:', 'Servicios:']) await expect(card).not.toContainText(text);
  await card.getByRole('button', { name: 'Editar', exact: true }).click();
  const edit = page.locator('#admin-edit-modal');
  await expect(edit.locator('[name="telefono"]')).toHaveValue('912345678');
  for (const text of ['Barbería de prueba', 'Dirección administrativa', 'Corte clásico', '$25.000', 'Citas: 15']) await expect(edit).toContainText(text);
  await edit.getByRole('button', { name: 'Cancelar', exact: true }).click();
  expect(state.requests).toHaveLength(0);
});

test('panel del barbero elegido, tres indicadores, gráficos y detalle sin información de clientes', async ({ page }) => {
  const state = await fixture(page); await open(page); const panel = dialog(page);
  await expect(panel).toContainText('Examen Final · barbero11@test.invalid');
  await expect(panel.locator('.statistics-kpi')).toHaveCount(3);
  await expect(panel.locator('[data-stat="attentions"]')).toHaveText('3');
  await expect(panel.locator('[data-stat="revenue"]')).toHaveText('$17.000');
  await expect(panel.locator('[data-stat="commission"]')).toHaveText('$340');
  await expect(panel.locator('.service-pie-sector')).toHaveCount(2);
  await expect(panel.getByRole('heading', { name: 'Evolución de atenciones', exact: true })).toBeVisible();
  await expect(panel.locator('.statistics-price-notice')).toContainText('parciales');
  await expect(panel.locator('.statistics-revenue-notice')).toContainText('No representa una deuda confirmada ni un pago realizado');
  await panel.getByText('Ver detalle de atenciones realizadas (3)', { exact: true }).click();
  const table = panel.getByRole('table', { name: 'Precios registrados y comisiones individuales · Hora de Santiago' });
  await expect(table.getByRole('columnheader')).toHaveText(['Fecha', 'Servicio', 'Precio registrado', 'Comisión (2 %)']);
  await expect(table).toContainText('No calculable');
  await expect(table).not.toContainText('cliente');
  expect(state.requests).toEqual(['/api/usuarios/11/atenciones?desde=2026-08-01&hasta=2026-08-31']);
  await panel.getByRole('button', { name: 'Cerrar atenciones' }).click();
  await expect(page.locator('[data-attentions-id="11"]')).toBeFocused();
  await open(page, 22);
  await expect(dialog(page)).toContainText('Segundo barbero');
  await expect(dialog(page).locator('[data-stat="commission"]')).toHaveText('$100');
  await expect(dialog(page)).not.toContainText('Examen Final');
});

test('filtros actual/anterior, mes y año y rango personalizado se actualizan automáticamente en Santiago', async ({ page }) => {
  const state = await fixture(page); await open(page); const panel = dialog(page), period = panel.getByLabel('Período', { exact: true });
  await period.selectOption('anterior');
  await expect.poll(() => state.requests.at(-1)).toContain('desde=2026-07-01&hasta=2026-07-31');
  await period.selectOption('seleccion');
  await panel.getByLabel('Mes y año', { exact: true }).fill('2024-02');
  await expect.poll(() => state.requests.at(-1)).toContain('desde=2024-02-01&hasta=2024-02-29');
  await period.selectOption('personalizado');
  await panel.getByLabel('Desde', { exact: true }).fill('2024-02-10');
  await panel.getByLabel('Hasta', { exact: true }).fill('2024-02-20');
  await expect.poll(() => state.requests.at(-1)).toContain('desde=2024-02-10&hasta=2024-02-20');
  await panel.getByLabel('Desde', { exact: true }).fill('2024-03-01');
  await expect(panel.getByRole('alert')).toContainText('posterior');
  await expect(panel.locator('[data-stat="commission"]')).toHaveCount(0);
  await period.selectOption('mes');
  await expect.poll(() => state.requests.at(-1)).toContain('desde=2026-08-01&hasta=2026-08-31');
});

test('carga, error recuperable, ausencia de atenciones y cierre con Escape', async ({ page }) => {
  const state = await fixture(page); let release!: () => void;
  state.delay = new Promise<void>(resolve => { release = resolve; }); state.fail = true;
  await page.locator('[data-attentions-id="11"]').click();
  await expect(dialog(page).getByRole('status')).toContainText('Cargando atenciones');
  release(); state.delay = null;
  await expect(dialog(page).getByRole('alert')).toContainText('No se pudieron cargar');
  state.fail = false; state.empty = true;
  await dialog(page).getByRole('button', { name: 'Reintentar' }).click();
  await expect(dialog(page).locator('[data-stat="commission"]')).toHaveText('$0');
  await expect(dialog(page).getByRole('status')).toContainText('No hay atenciones realizadas');
  await expect(dialog(page).locator('.service-pie-sector')).toHaveCount(0);
  await page.keyboard.press('Escape'); await expect(dialog(page)).not.toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/admin-attentions-open/);
});

test('una respuesta atrasada no reemplaza las estadísticas del período vigente', async ({ page }) => {
  const state = await fixture(page); let release!: () => void;
  state.delay = new Promise<void>(resolve => { release = resolve; });
  state.empty = true;
  await page.locator('[data-attentions-id="11"]').click();
  await expect.poll(() => state.requests.length).toBe(1);
  state.empty = false; state.delay = null;
  await dialog(page).getByLabel('Período', { exact: true }).selectOption('anterior');
  await expect(dialog(page).locator('[data-stat="attentions"]')).toHaveText('3');
  release();
  await expect(dialog(page).getByLabel('Desde', { exact: true })).toHaveValue('2026-07-01');
  await expect(dialog(page).locator('[data-stat="attentions"]')).toHaveText('3');
});

for (const theme of ['original', 'light', 'dark']) {
  test(`panel responsivo, accesible y legible en tema ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fixture(page, theme); await open(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect.poll(() => dialog(page).evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const results = await new AxeBuilder({ page }).include('.admin-attentions-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`admin-atenciones-${theme}.png`), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect.poll(() => dialog(page).evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`admin-atenciones-${theme}-desktop.png`), fullPage: true });
  });
}
