import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { bookingAvailability } from './booking-fixture';
import { slotInstant } from '../src/lib/businessTime';
import { protect } from './audit-20261127-safety';

const professionals = [
  { id: 10, usuario: { id: 110, nombre: 'Álvaro Pérez' }, foto_perfil: null,
    lugarTrabajo: { nombre_barberia: 'Conce Club Centro', direccion: 'Dirección Centro 123' } },
  { id: 20, usuario: { id: 120, nombre: 'Bruno Díaz' }, foto_perfil: '/test-fixtures/logotesis.png',
    lugarTrabajo: { nombre_barberia: 'Barbería Demo', direccion: 'Dirección Norte 456' } },
  { id: 30, usuario: { id: 130, nombre: 'Cristóbal Benítez y asesoría de imagen profesional' }, foto_perfil: '/test-fixtures/homefoto.png',
    lugarTrabajo: { nombre_barberia: 'Barbería con un nombre extenso en Concepción', direccion: 'Camino Nonguén 789' } },
].map(barber => ({ ...barber, requiereComprobante: false, servicios: [
  { id: `${barber.id}-cut`, nombre_servicio: 'Corte clásico', descripcion: 'Corte y terminaciones', precio: 12000 },
  { id: `${barber.id}-beard`, nombre_servicio: 'Perfilado de barba', descripcion: 'Perfilado y cuidado', precio: 8000 },
] }));

async function fixture(page: Page, theme = 'original', list = professionals) {
  await qualityFixture(page, 'cliente', theme);
  for (const filename of ['logotesis.png', 'homefoto.png']) {
    await page.route(`**/test-fixtures/${filename}`, route => route.fulfill({ path: fileURLToPath(new URL(`../src/assets/${filename}`, import.meta.url)) }));
  }
  const state = { bookings: [] as unknown[], publicCatalogRequests: 0, calendarEmpty: false, conflict: false };
  await page.route('**/api/usuarios?*', route => { state.publicCatalogRequests++; return route.fulfill({ json: [...list.map(barber => ({ ...barber.usuario, rol: 'barbero', aprobado: true, perfilBarbero: barber })), { id: 999, nombre: 'Cuenta no reservable', rol: 'barbero', aprobado: true, perfilBarbero: { id: 999, servicios: [], lugarTrabajo: null } }] }); });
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
    await ready(page, '/barberos');
    const cards = page.locator('.barber-profile-card');
    await expect(cards).toHaveCount(4);
    await expect(page.locator('[data-barber-id="110"]')).toContainText('4,8 estrellas (7 evaluaciones)');
    await expect(page.locator('[data-barber-id="999"] .barber-book-button')).toHaveCount(0);
    await expect(page.locator('[data-barber-id="110"]')).toContainText('Desde $8.000');
    const initialScan = await new AxeBuilder({ page }).include('.barbers-main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(initialScan.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath('catalogo.png'), fullPage: true });
    await page.locator('[data-barber-id="120"] .barber-book-button').press('Enter');
    await expect(page.locator('.booking-barber-card')).toContainText('Bruno Díaz');
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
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

    await page.getByRole('link', { name: 'Cambiar barbero', exact: true }).click();
    await expect(page).toHaveURL(/\/barberos$/);
    await page.locator('#barber-search').fill('camino nonguen');
    await expect(page.locator('.barber-profile-card')).toHaveCount(1);
    await page.getByRole('link', { name: 'Reservar hora', exact: true }).press('Enter');
    await expect(page.locator('.booking-barber-card')).toContainText('Cristóbal Benítez');
    await expect(page.locator('.booking-service-card.is-selected')).toHaveCount(0);
    await expect(page.locator('.booking-calendar-cell.is-selected')).toHaveCount(0);
    await expect(page.locator('.booking-summary')).toContainText('Servicio pendiente');
    await expect(stepLabel(page)).toHaveText('Servicio');
    expect(state.publicCatalogRequests).toBe(2);
    expect(state.bookings).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('un profesional que deja de estar disponible ofrece regresar al catálogo', async ({ page, context }) => {
  await protect(context);
  await fixture(page);
  await page.route('**/api/citas/barberos', route => route.fulfill({ json: [] }));
  await ready(page, '/booking?barbero=10');
  await expect(page.getByRole('alert')).toContainText('El barbero seleccionado no está disponible');
  await expect(page.locator('.booking-barber-card')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Cambiar barbero', exact: true })).toHaveAttribute('href', '/barberos');
  await expect(page.getByRole('button', { name: 'Confirmar reserva', exact: true })).toHaveCount(0);
});

test('sin horarios conserva el profesional; un rechazo de elegibilidad al confirmar sigue invalidando el horario', async ({ page, context }) => {
  await protect(context);
  const state = await fixture(page);
  state.calendarEmpty = true;
  await ready(page, '/booking?barbero=10');
  await expect(page.getByText('No hay horas disponibles en la semana consultada.')).toBeVisible();
  await expect(page.locator('.booking-barber-card.is-selected')).toContainText('Álvaro Pérez');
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

test('sin puntuaciones conserva el agendamiento y el catálogo omite precios iniciales inválidos', async ({ page, context }) => {
  await protect(context);
  await fixture(page, 'original', [{ ...professionals[0], servicios: [{ ...professionals[0].servicios[0], precio: -1 }] }]);
  await page.route('**/api/usuarios/barberos/calificaciones', route => route.fulfill({ status: 503, json: { message: 'No disponible' } }));
  await ready(page, '/barberos');
  await expect(page.locator('.barber-profile-card')).toHaveCount(2);
  await expect(page.locator('[data-barber-id="110"] .barber-service-summary')).toHaveText('Precio no informado');
  await page.locator('[data-barber-id="110"] .barber-book-button').click();
  await expect(page.locator('.booking-service-card')).toHaveCount(1);
  await expect(page.locator('.booking-calendar-table')).toBeVisible();
});
