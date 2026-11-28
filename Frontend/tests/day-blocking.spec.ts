import { test, expect, type Page } from '@playwright/test';
import { tableResponse } from './datatable-fixture';
import { slotInstant, addDays } from '../src/lib/businessTime';

const day = '2035-01-15';
const at = (minute: number, date = day) => slotInstant(date, minute).toISOString();
async function fixture(page: Page, theme = 'original', reserved = false) {
  await page.clock.setFixedTime(new Date(at(480)));
  await page.addInitScript(theme => { localStorage.setItem('token', 'synthetic-day-block'); localStorage.setItem('ui-theme', theme); }, theme);
  const appointment = { id: 'reserved', fecha_hora: at(570), duracionReservada: 30, estado: 'confirmada', cliente: { id: 4, nombre: 'Cliente existente' }, servicio: { nombre_servicio: 'Corte' } };
  const individual = { id: 'individual', inicio: at(600), fin: at(630), tipo: 'bloqueado', origen: 'agenda' };
  const data = { publicada: true, revision: 'a'.repeat(64), configuracion: { startTime: '09:00', endTime: '11:00', blockMinutes: 30 },
    citas: [...Array.from({ length: 2 }, (_, index) => Array.from({ length: 4 }, (_, i) => ({ id: `w${index}-${i}`, fecha_hora: at(540 + i*30, addDays(day, index)), disponibleHasta: at(570 + i*30, addDays(day, index)), estado: 'disponible' }))).flat(), ...(reserved ? [appointment] : [])],
    bloqueos: reserved ? [individual] : [] as typeof individual[] };
  const state = { data, writes: [] as any[], fail: false, previews: 0 };
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    const json = (body: any, status = 200) => route.fulfill({ status, json: tableResponse(url, body, +new Date(at(480))) });
    if (path.endsWith('/auth/me')) return json({ id: 2, rol: 'barbero', aprobado: true, activo: true, nombre: 'Profesional', perfilBarbero: { id: 10, requiereComprobante: false } });
    if (path.endsWith('/profesional/calendario')) return json(data);
    if (path.endsWith('/profesional/bloqueos/jornada')) {
      if (request.method() === 'GET') {
        state.previews++;
        return json({ revision: data.revision, reservasExistentes: reserved ? 1 : 0,
          intervalosDisponibles: data.bloqueos.some(b => b.origen === `jornada:${day}`) ? 0 : 1,
          bloqueosJornada: data.bloqueos.filter(b => b.origen === `jornada:${day}`).length });
      }
      const body = request.postDataJSON(); state.writes.push({ method: request.method(), ...body });
      if (state.fail) return json({ message: 'La jornada cambió o recibió una reserva. Vuelve a seleccionar la acción.' }, 409);
      if (request.method() === 'DELETE') data.bloqueos = data.bloqueos.filter(b => b.origen !== `jornada:${body.fecha}`);
      else data.bloqueos.push(...(reserved ? [[540,570], [630,660]] : [[540,660]]).map(([start,end], i) => ({ id: 'bulk' + i, inicio: at(start), fin: at(end), tipo: 'bloqueado', origen: `jornada:${body.fecha}` })));
      data.revision = 'b'.repeat(64);
      return json({ modificados: 1 });
    }
    return json([]);
  });
  await page.goto('/perfil-profesional#organizacion');
  const calendar = page.locator('#disponibilidad-profesional');
  const first = calendar.locator('.calendar-day').nth(0), second = calendar.locator('.calendar-day').nth(1);
  await expect(first.getByRole('button', { name: /^Bloquear día:/ })).toBeEnabled();
  return { state, calendar, first, second, appointment, individual };
}

for (const theme of ['original', 'light', 'dark']) for (const mobile of [false, true]) test(`bloquear y desbloquear con reservas, persistencia y controles en ${theme}, ${mobile ? 'móvil' : 'escritorio'}`, async ({ page }, testInfo) => {
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
  const { state, calendar, first, second, appointment, individual } = await fixture(page, theme, true);
  const before = structuredClone(state.data.citas);
  const slotColors = await first.locator('.barber-slot').evaluateAll(slots => slots.map(s => getComputedStyle(s).backgroundColor));
  await first.getByRole('button', { name: /^Bloquear día:/ }).click();
  await expect(page.locator('.swal2-title')).toHaveText('¿Deseas bloquear toda la jornada del lunes, 15 de enero?');
  await expect(page.locator('.swal2-html-container')).toContainText('existe 1 cita previamente registrada');
  await expect(page.getByRole('button', { name: 'Cancelar', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Confirmar bloqueo', exact: true }).click();
  await expect(first.getByRole('button', { name: /^Desbloquear día:/ })).toBeEnabled();
  await expect(first.locator('.is-reserved')).toHaveCount(1); await expect(first.locator('.is-booking')).toHaveCount(3);
  await expect(second.locator('.is-available')).toHaveCount(4);
  expect(state.writes).toEqual([{ method: 'POST', fecha: day, revision: 'a'.repeat(64) }]);
  expect(state.data.citas).toEqual(before); expect(state.data.citas).toContainEqual(appointment);
  await page.reload(); await expect(first.getByRole('button', { name: /^Desbloquear día:/ })).toBeEnabled();
  const control = first.getByRole('button', { name: /^Desbloquear día:/ });
  await control.scrollIntoViewIfNeeded(); await control.focus(); await expect(control).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath(`${theme}-${mobile ? 'mobile' : 'desktop'}-blocked.png`) });
  await control.press('Enter');
  await expect(page.locator('.swal2-html-container')).toContainText('Los bloqueos individuales y descansos se conservarán');
  await page.getByRole('button', { name: 'Confirmar desbloqueo', exact: true }).click();
  await expect(first.getByRole('button', { name: /^Bloquear día:/ })).toBeEnabled();
  await expect(first.locator('.is-reserved')).toHaveCount(1); await expect(first.locator('.is-booking')).toHaveCount(1); await expect(first.locator('.is-available')).toHaveCount(2);
  expect(state.data.bloqueos).toEqual([individual]); expect(state.data.citas).toEqual(before);
  expect(await first.locator('.barber-slot').evaluateAll(slots => slots.map(s => getComputedStyle(s).backgroundColor))).toEqual(slotColors);
  await expect(calendar.locator('.calendar-day-action')).toHaveCount(7);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
});

test('cancelar no guarda, clic repetido no abre confirmaciones duplicadas', async ({ page }) => {
  const { state, first } = await fixture(page);
  await first.getByRole('button', { name: /^Bloquear día:/ }).dblclick();
  await expect(page.locator('.swal2-popup')).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(first.getByRole('button', { name: /^Bloquear día:/ })).toBeEnabled();
  expect(state.writes).toEqual([]); expect(state.previews).toBe(1);
});

test('sin reservas bloquea y restaura todos los horarios del día', async ({ page }) => {
  const { first, second } = await fixture(page);
  await first.getByRole('button', { name: /^Bloquear día:/ }).click();
  await expect(page.locator('.swal2-html-container')).not.toContainText('Advertencia');
  await page.getByRole('button', { name: 'Confirmar bloqueo', exact: true }).click();
  await expect(first.locator('.is-booking')).toHaveCount(4); await expect(second.locator('.is-available')).toHaveCount(4);
  await first.getByRole('button', { name: /^Desbloquear día:/ }).click();
  await page.getByRole('button', { name: 'Confirmar desbloqueo', exact: true }).click();
  await expect(first.locator('.is-available')).toHaveCount(4);
});

test('borradores pendientes deshabilitan las acciones de jornada', async ({ page }) => {
  const { calendar, first } = await fixture(page);
  await first.locator('.barber-slot').first().click(); await page.getByRole('button', { name: 'Descanso', exact: true }).click();
  await expect(calendar.locator('.calendar-pending-message')).toBeVisible();
  for (const action of await calendar.locator('.calendar-day-action').all()) await expect(action).toBeDisabled();
  await expect(first.getByRole('button', { name: /^Bloquear día:/ })).toHaveAttribute('title', /Guarda o descarta/);
});

test('conflicto de revisión conserva calendario y permite reintentar', async ({ page }) => {
  const { state, first } = await fixture(page); state.fail = true;
  await first.getByRole('button', { name: /^Bloquear día:/ }).click();
  await page.getByRole('button', { name: 'Confirmar bloqueo', exact: true }).click();
  await expect(page.locator('.swal2-html-container')).toContainText('La jornada cambió');
  await page.getByRole('button', { name: 'Entendido', exact: true }).click();
  await expect(first.locator('.is-available')).toHaveCount(4);
  await expect(first.getByRole('button', { name: /^Bloquear día:/ })).toBeEnabled();
});
