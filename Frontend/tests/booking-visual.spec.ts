import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { bookingAvailability } from './booking-fixture';
import { slotInstant } from '../src/lib/businessTime';
import { protect } from './audit-20261127-safety';

const professionals = [
  { id: 10, usuario: { id: 110, nombre: 'Álvaro Pérez' }, foto_perfil: null,
    lugarTrabajo: { nombre_barberia: 'Conce Club Centro', direccion: 'Dirección Centro 123' } },
  { id: 20, usuario: { id: 120, nombre: 'Bruno Díaz' }, foto_perfil: '/src/assets/logotesis.png',
    lugarTrabajo: { nombre_barberia: 'Barbería Demo', direccion: 'Dirección Norte 456' } },
  { id: 30, usuario: { id: 130, nombre: 'Cristóbal Benítez y asesoría de imagen profesional' }, foto_perfil: '/src/assets/homefoto.png',
    lugarTrabajo: { nombre_barberia: 'Barbería con un nombre extenso en Concepción', direccion: 'Camino Nonguén 789' } },
].map(barber => ({ ...barber, requiereComprobante: false, servicios: [
  { id: `${barber.id}-cut`, nombre_servicio: 'Corte clásico', descripcion: 'Corte y terminaciones', precio: 12000 },
  { id: `${barber.id}-beard`, nombre_servicio: 'Perfilado de barba', descripcion: 'Perfilado y cuidado', precio: 8000 },
] }));

async function fixture(page: Page, theme = 'original', list = professionals) {
  await qualityFixture(page, 'cliente', theme);
  const state = { bookings: [] as unknown[], publicCatalogRequests: 0, calendarEmpty: false, conflict: false };
  await page.route('**/api/usuarios?*', route => { state.publicCatalogRequests++; return route.fulfill({ json: [{ id: 999, nombre: 'Cuenta no reservable' }] }); });
  await page.route('**/api/usuarios/barberos/calificaciones', route => route.fulfill({ json: [
    { barberoId: 10, promedio: 4.8, total: 7 }, { barberoId: 20, promedio: 0, total: 0 },
    { barberoId: 999, promedio: 5, total: 1 },
  ] }));
  await page.route('**/api/citas/**', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path.endsWith('/barberos')) return route.fulfill({ json: list });
    if (path.includes('/disponibilidad/')) {
      const id = path.split('/').pop(), date = url.searchParams.get('fecha')!;
      const response = bookingAvailability(url.searchParams, state.calendarEmpty ? [] : [{ id: `${id}-slot`, fecha_hora: slotInstant(date, 660).toISOString() }]);
      response.calendario.horas = ['11:00', '11:30', '12:00'];
      response.calendario.horarios = response.calendario.dias.flatMap(fecha => response.calendario.horas.map(hora => {
        const available = !state.calendarEmpty && fecha === date && hora === '11:00';
        return { fecha, hora, fecha_hora: slotInstant(fecha, Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3))).toISOString(),
          estado: available ? 'available' as const : hora === '11:30' ? 'reserved' as const : 'unavailable' as const,
          ...(available ? { citaId: `${id}-slot` } : { motivo: 'bloqueado' as const }) };
      }));
      return route.fulfill({ json: response });
    }
    if (path.endsWith('/agendar')) {
      state.bookings.push(route.request().postDataJSON());
      return route.fulfill({ status: state.conflict ? 409 : 200, json: state.conflict ? { message: 'El profesional no está aprobado para recibir reservas' } : { id: 'simulated', estado: 'confirmada' } });
    }
    return route.fallback();
  });
  return state;
}

const stepLabel = (page: Page) => page.locator('.booking-progress [aria-current="step"] .booking-progress-label');

for (const theme of ['original', 'light', 'dark']) for (const width of [1920, 1366, 1024, 768, 390, 360]) {
  test(`asistente visual ${theme} a ${width}px`, async ({ page, context }, info) => {
    await protect(context);
    await page.setViewportSize({ width, height: width >= 1024 ? 1080 : 844 });
    const state = await fixture(page, theme);
    await ready(page, '/booking');
    const cards = page.getByRole('radiogroup', { name: 'Selecciona tu barbero' }).getByRole('radio');
    await expect(cards).toHaveCount(3);
    await expect(page.getByText('Agenda tu próxima atención en unos pocos pasos.')).toBeVisible();
    await expect(stepLabel(page)).toHaveText('Barbero');
    await expect(page.locator('.booking-progress .is-complete')).toHaveCount(0);
    await expect(cards.first()).toHaveAccessibleName('Álvaro Pérez, Conce Club Centro');
    await expect(cards.first().locator('.booking-avatar')).toHaveText('ÁP');
    await expect(cards.first().locator('.booking-avatar')).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(cards.first()).toContainText('4,8 (7 evaluaciones)');
    await expect(cards.nth(1).locator('.booking-barber-rating')).toHaveCount(0);
    await expect(cards.first()).toContainText('Desde $8.000');
    await expect(page.locator('#booking-barber-picker a')).toHaveCount(0);
    const bounds = await cards.evaluateAll(elements => elements.map(el => ({
      height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width, y: el.getBoundingClientRect().y,
    })));
    expect(Math.max(...bounds.map(b => b.height)) - Math.min(...bounds.map(b => b.height))).toBeLessThan(1);
    expect(Math.max(...bounds.map(b => b.width))).toBeLessThanOrEqual(560);
    const columns = bounds.filter(b => Math.abs(b.y - bounds[0].y) < 1).length;
    expect(columns).toBe(width >= 1024 ? 3 : width >= 768 ? 2 : 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const initialScan = await new AxeBuilder({ page }).include('.booking-root').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(initialScan.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath('seleccion.png'), fullPage: true });

    // Arrow keys change the one checked option through the existing selection handler.
    await cards.first().focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { checked: true })).toHaveAccessibleName('Bruno Díaz, Barbería Demo');
    await expect(page.locator('.booking-barber-footer')).toContainText('Seleccionado');
    await expect(page.locator('.is-selected .booking-barber-indicator')).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(stepLabel(page)).toHaveText('Servicio');
    const available = page.locator('.booking-calendar-cell.is-available').first();
    await expect(available).toBeVisible();
    await expect(page.locator('.booking-calendar-cell.is-reserved').first()).toBeDisabled();
    await expect(page.locator('.booking-calendar-cell.is-unavailable').first()).toBeDisabled();
    // An hour can be selected first without inventing a completed service.
    await available.click();
    await expect(stepLabel(page)).toHaveText('Servicio');
    await expect(page.locator('.booking-progress .is-complete .booking-progress-label')).toHaveText(['Barbero ✓', 'Horario ✓']);
    await page.locator('.booking-service-card').first().click();
    await expect(stepLabel(page)).toHaveText('Confirmar');
    await expect(page.locator('.booking-progress .is-complete')).toHaveCount(3);
    await expect(page.locator('.booking-summary')).toContainText('Bruno Díaz · Corte clásico');
    await expect(page.locator('.booking-summary')).toContainText('$12.000');
    await expect(page.locator('.booking-summary')).toContainText('11:00–11:30');
    await page.locator('.booking-service-card').last().click();
    await expect(page.locator('.booking-calendar-cell.is-selected')).toHaveCount(1);
    await expect(page.locator('.booking-summary')).toContainText('$8.000');
    await expect(page.getByRole('button', { name: 'Confirmar reserva', exact: true })).toBeEnabled();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const scan = await new AxeBuilder({ page }).include('.booking-root').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(scan.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath('resumen.png'), fullPage: true });

    await page.getByRole('button', { name: 'Cambiar barbero', exact: true }).click();
    await expect(stepLabel(page)).toHaveText('Barbero');
    await page.getByLabel('Buscar barbero o barbería').fill('camino nonguen');
    await expect(page.getByRole('radio')).toHaveCount(1);
    await page.getByRole('radio').press('Enter');
    await expect(page.locator('.booking-barber-card')).toContainText('Cristóbal Benítez');
    await expect(page.locator('.booking-service-card.is-selected')).toHaveCount(0);
    await expect(page.locator('.booking-calendar-cell.is-selected')).toHaveCount(0);
    await expect(page.locator('.booking-summary')).toContainText('Servicio pendiente');
    await expect(stepLabel(page)).toHaveText('Servicio');
    expect(state.publicCatalogRequests).toBe(0);
    expect(state.bookings).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('estados vacíos, búsqueda y puntuaciones no incorporan profesionales ajenos al endpoint reservable', async ({ page, context }) => {
  await protect(context);
  await fixture(page);
  await ready(page, '/booking');
  await page.getByLabel('Buscar barbero o barbería').fill('Cuenta no reservable');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('No encontramos profesionales con ese nombre.');
  await page.route('**/api/citas/barberos', route => route.fulfill({ json: [] }));
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('Actualmente no hay profesionales disponibles para reservar.');
  await expect(page.getByRole('radio')).toHaveCount(0);
});

test('sin horarios conserva el profesional; un rechazo de elegibilidad al confirmar sigue invalidando el horario', async ({ page, context }) => {
  await protect(context);
  const state = await fixture(page);
  state.calendarEmpty = true;
  await ready(page, '/booking?barbero=10');
  await expect(page.getByText('No hay horas disponibles en la semana consultada.')).toBeVisible();
  await expect(page.getByRole('radio', { checked: true })).toContainText('Álvaro Pérez');
  await page.locator('.booking-service-card').first().click();
  await expect(stepLabel(page)).toHaveText('Horario');
  state.calendarEmpty = false;
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await page.locator('.booking-calendar-cell.is-available').first().click();
  await expect(stepLabel(page)).toHaveText('Confirmar');
  state.conflict = true;
  await page.getByRole('button', { name: 'Confirmar reserva', exact: true }).click();
  await expect(page.getByText(/El horario dejó de estar disponible/)).toBeVisible();
  await expect(page.locator('.booking-calendar-cell.is-selected')).toHaveCount(0);
  await expect(stepLabel(page)).toHaveText('Horario');
  await expect(page.getByRole('button', { name: 'Confirmar reserva', exact: true })).toBeDisabled();
});

test('sin puntuaciones conserva reservas; los precios inválidos no se presentan como precio inicial', async ({ page, context }) => {
  await protect(context);
  await fixture(page, 'original', [{ ...professionals[0], servicios: [{ ...professionals[0].servicios[0], precio: -1 }] }]);
  await page.route('**/api/usuarios/barberos/calificaciones', route => route.fulfill({ status: 503, json: { message: 'No disponible' } }));
  await ready(page, '/booking');
  await expect(page.getByRole('radio')).toHaveCount(1);
  await expect(page.locator('.booking-barber-rating')).toHaveCount(0);
  await expect(page.locator('.booking-barber-footer em')).toHaveCount(0);
  await page.getByRole('radio').click();
  await expect(page.locator('.booking-service-card')).toHaveCount(1);
  await expect(page.locator('.booking-calendar-table')).toBeVisible();
});
