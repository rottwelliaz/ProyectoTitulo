import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';
import { slotInstant } from '../src/lib/businessTime';

const at = (date: string, minutes: number) => slotInstant(date, minutes).toISOString();
const appointments = Array.from({ length: 18 }, (_, i) => ({ id: `a${i}`, fecha_hora: at('2030-01-07', 480 + i * 30), fin: at('2030-01-07', 510 + i * 30), duracionReservada: 30,
  estado: ['finalizada', 'pendiente', 'rechazada', 'inasistencia', 'confirmada'][Math.min(i, 4)],
  cliente: { nombre: `Cliente ${i} con un nombre extenso` }, servicio: { nombre_servicio: 'Corte y perfilado de barba' } }));
const blocks = [
  { id: 'rest', inicio: at('2030-01-10', 720), fin: at('2030-01-10', 780), tipo: 'descanso' },
  { id: 'partial', inicio: at('2030-01-10', 900), fin: at('2030-01-10', 960), tipo: 'bloqueado' },
  { id: 'day', inicio: at('2030-01-11', 480), fin: at('2030-01-11', 1200), tipo: 'bloqueado' },
];
const stats = { total: 24, estados: { pendiente: 2, confirmada: 16, cancelada: 1, rechazada: 1, finalizada: 3, inasistencia: 1 } };

async function fixture(page: Page, theme = 'original') {
  await protect(page.context());
  await qualityFixture(page, 'barbero', theme);
  await page.clock.setFixedTime(new Date(at('2030-01-10', 540)));
  const state = { blocks: structuredClone(blocks), writes: [] as { method: string; path: string; body: unknown }[], requests: [] as string[], fail: false };
  await page.route('**/api/profesional/**', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    state.requests.push(path + url.search);
    if (path.endsWith('/estadisticas')) return route.fulfill({ json: url.searchParams.get('desde') === '2030-02-01' ? { total: 0, estados: Object.fromEntries(Object.keys(stats.estados).map(k => [k, 0])) } : stats });
    if (path.endsWith('/calendario')) return route.fulfill({ json: {
      citas: [...appointments, { ...appointments[0], id: 'one', fecha_hora: at('2030-01-09', 660), fin: at('2030-01-09', 690), estado: 'confirmada' },
        { ...appointments[0], id: 'cancelled', estado: 'cancelada' }],
      disponibilidad: [{ inicio: at('2030-01-07', 480), fin: at('2030-01-07', 510) }, { inicio: at('2030-01-10', 600), fin: at('2030-01-10', 720) }],
      bloqueos: state.blocks, revision: 'calendar-test', publicada: false, configuracion: { startTime: '08:00', endTime: '20:00', blockMinutes: 30 },
    } });
    if (path.includes('/bloqueos')) {
      const body = request.method() === 'DELETE' ? null : request.postDataJSON();
      state.writes.push({ method: request.method(), path, body });
      if (state.fail) return route.fulfill({ status: 409, json: { message: 'No puedes bloquear un intervalo ocupado por una cita.' } });
      if (request.method() === 'DELETE') { state.blocks = state.blocks.filter(b => b.id !== path.split('/').pop()); return route.fulfill({ status: 204 }); }
      const block = { id: 'new', ...body };
      state.blocks.push(block);
      return route.fulfill({ status: 201, json: block });
    }
    return route.fallback();
  });
  return state;
}

for (const theme of ['original', 'light', 'dark']) for (const width of [1920, 1366, 1024, 768, 390, 360]) {
  test(`calendario compacto ${theme} a ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width >= 1024 ? 1080 : 844 });
    const state = await fixture(page, theme);
    await ready(page, '/perfil-profesional#agenda-profesional');
    const days = page.locator('.professional-calendar-day');
    await expect(days).toHaveCount(7);
    const empty = page.locator('.professional-calendar-day[aria-label="2030-01-08"]');
    const busy = page.locator('.professional-calendar-day[aria-label="2030-01-07"]');
    await expect(empty).toContainText('Sin citas ni disponibilidad publicada.');
    expect((await empty.boundingBox())!.height).toBeLessThan(230);
    await expect(busy.locator('.professional-event')).toHaveCount(3);
    const toggle = busy.getByRole('button', { name: 'Ver todas (19)', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const naturalHeight = () => days.locator('.professional-day-events').evaluateAll(nodes => nodes.every(el => el.scrollHeight <= el.clientHeight + 1 && !['auto', 'scroll'].includes(getComputedStyle(el).overflowY)));
    expect(await naturalHeight()).toBe(true);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(busy.locator('.professional-event')).toHaveCount(19);
    await expect(busy.getByRole('button', { name: 'Mostrar menos', exact: true })).toHaveAttribute('aria-expanded', 'true');
    const orderedTimes = await busy.locator('.professional-event time').allTextContents();
    expect(orderedTimes).toEqual([...orderedTimes].sort());
    expect(await naturalHeight()).toBe(true);
    expect(await busy.locator('.professional-event').evaluateAll(nodes => nodes.every(el => {
      const bounds = el.getBoundingClientRect(), parent = el.parentElement!.getBoundingClientRect();
      return bounds.top >= parent.top && bounds.bottom <= parent.bottom;
    }))).toBe(true);
    await busy.locator('.professional-event').last().getByRole('button', { name: 'Ver cita', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Cliente 17 con un nombre extenso');
    await page.getByRole('button', { name: 'Cerrar detalle', exact: true }).click();
    await busy.getByRole('button', { name: 'Mostrar menos', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toBeFocused();
    await expect(busy.locator('.professional-event')).toHaveCount(3);
    expect((await empty.boundingBox())!.height).toBeLessThan((await busy.boundingBox())!.height);
    const positions = await days.evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect()));
    expect(positions.every(bounds => Math.abs(bounds.y - positions[0].y) < 1)).toBe(true);
    await expect(busy.locator('.is-disponible')).toContainText('Intervalo publicado · pasado');
    await expect(busy.locator('.is-disponible time')).toHaveText('08:00–08:30');
    await expect(busy.locator('.is-finalizada time')).toHaveText('08:00–08:30');
    await expect(page.locator('.professional-event.is-cancelada')).toHaveCount(0);
    await expect(page.locator('.professional-event.is-bloqueado')).toHaveCount(2);
    const colors = await page.locator('.professional-calendar-legend li').evaluateAll(nodes => nodes.map(el => getComputedStyle(el).getPropertyValue('--event-color').trim()));
    expect(colors[0]).not.toBe(colors[3]);
    expect(new Set(colors).size).toBe(7);
    expect(await page.locator('.professional-event').evaluateAll(nodes => nodes.every(el => getComputedStyle(el).borderLeftColor === getComputedStyle(el.querySelector('strong')!).color))).toBe(true);
    const summary = page.locator('.professional-stat-details > summary');
    await expect(summary).toContainText('Total de citas24');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.professional-stat-grid')).toBeVisible();
    await expect(page.locator('.professional-stat-grid .pro-stat-card')).toHaveCount(7);
    await expect(page.locator('.pro-stat-card.is-finalizada strong')).toHaveText('3');
    await expect(page.locator('.pro-stat-card.is-cancelada strong')).toHaveText('1');
    // The daily view exposes the same entries without horizontal clipping during the scan.
    await page.getByLabel('Vista del calendario', { exact: true }).selectOption('dia');
    await page.getByLabel('Fecha del calendario', { exact: true }).fill('2030-01-07');
    await expect(days).toHaveCount(1);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const scan = await new AxeBuilder({ page }).include('#agenda-profesional').include('.professional-statistics').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(scan.violations).toEqual([]);
    await summary.click();
    await page.getByLabel('Vista del calendario', { exact: true }).selectOption('semana');
    await expect(days).toHaveCount(7);
    await page.locator('.professional-calendar-scroll').evaluate(el => { el.scrollLeft = 0; });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('calendario.png'), fullPage: true });
    const scroll = page.getByRole('region', { name: 'Días del calendario', exact: true });
    if (await scroll.evaluate(el => el.scrollWidth > el.clientWidth)) {
      await scroll.focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    }
    expect(state.writes).toHaveLength(0);
  });
}

for (const [theme, width] of [['original', 1366], ['light', 768], ['dark', 390]] as const) {
  test(`semana vacía y con pocos registros, formulario localizable en ${theme} a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await fixture(page, theme);
    let few = false;
    await page.route('**/api/profesional/calendario?**', route => route.fulfill({ json: {
      citas: few ? [appointments[0]] : [], bloqueos: [],
      disponibilidad: few ? [{ inicio: at('2030-01-10', 600), fin: at('2030-01-10', 720) }] : [],
      configuracion: { startTime: '08:00', endTime: '20:00', blockMinutes: 30 },
    } }));
    await ready(page, '/perfil-profesional#agenda-profesional');
    await expect(page.locator('.professional-calendar-day')).toHaveCount(7);
    await expect(page.locator('.professional-event')).toHaveCount(0);
    expect(await page.locator('.professional-calendar-day').evaluateAll(days => days.every(el => el.getBoundingClientRect().height < 230))).toBe(true);
    few = true;
    await page.evaluate(() => window.dispatchEvent(new Event('professional-calendar-updated')));
    await expect(page.locator('.professional-event')).toHaveCount(2);
    await expect(page.locator('.professional-day-toggle')).toHaveCount(0);
    const availability = page.locator('.professional-calendar-day[aria-label="2030-01-10"]');
    expect((await availability.boundingBox())!.height).toBeLessThan(300);
    const trigger = page.getByRole('button', { name: '+ Bloquear horario', exact: true });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByLabel('Día del bloqueo')).toBeHidden();
    await trigger.click();
    await expect(page.getByLabel('Día del bloqueo')).toBeFocused();
    await expect(page.getByLabel('Día del bloqueo')).toBeInViewport();
    await page.locator('#professional-block-form > summary').click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByLabel('Día del bloqueo')).toBeHidden();
    expect(state.writes).toHaveLength(0);
  });
}

test('navegar fechas, vistas y filtros estadísticos mantiene las consultas existentes', async ({ page }) => {
  const state = await fixture(page);
  await ready(page, '/perfil-profesional#agenda-profesional');
  await page.getByRole('button', { name: 'Período siguiente', exact: true }).click();
  await expect(page.getByLabel('Fecha del calendario', { exact: true })).toHaveValue('2030-01-17');
  await expect(page.locator('.professional-calendar-day').first()).toHaveAttribute('aria-label', '2030-01-14');
  await expect(page.locator('.professional-event')).toHaveCount(0);
  await expect(page.locator('.professional-calendar-day > p')).toHaveCount(7);
  await page.getByLabel('Vista del calendario', { exact: true }).selectOption('mes');
  await expect(page.locator('.professional-calendar-day')).toHaveCount(31);
  await page.getByRole('button', { name: 'Ir a hoy', exact: true }).click();
  await page.getByLabel('Vista del calendario', { exact: true }).selectOption('dia');
  await expect(page.locator('.professional-calendar-day')).toHaveCount(1);
  const statsPanel = page.locator('.professional-statistics');
  await statsPanel.getByLabel('Desde', { exact: true }).fill('2030-02-01');
  await statsPanel.getByLabel('Hasta', { exact: true }).fill('2030-02-28');
  await statsPanel.getByRole('button', { name: 'Consultar estadísticas', exact: true }).click();
  await expect(statsPanel.locator('.professional-stat-details > summary strong')).toHaveText('0');
  expect(state.requests).toContain('/api/profesional/estadisticas?desde=2030-02-01&hasta=2030-02-28');
  expect(state.writes).toHaveLength(0);
});

test('acceso visible abre el formulario existente, conserva guardado y confirmación de retiro', async ({ page }) => {
  const state = await fixture(page);
  await ready(page, '/perfil-profesional#agenda-profesional');
  const trigger = page.getByRole('button', { name: '+ Bloquear horario', exact: true });
  await expect(page.locator('#professional-block-form')).not.toHaveAttribute('open');
  await expect(page.getByLabel('Día del bloqueo')).toBeHidden();
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('Día del bloqueo')).toBeFocused();
  await expect(page.getByLabel('Día del bloqueo')).toBeInViewport();
  await page.getByLabel('Día del bloqueo').fill('2030-01-12');
  await page.getByLabel('Inicio del bloqueo').fill('14:00');
  await page.getByLabel('Fin del bloqueo').fill('15:00');
  await page.getByRole('button', { name: 'Guardar bloqueo', exact: true }).click();
  await expect(page.getByText('Bloqueo guardado.', { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ method: 'POST', path: '/api/profesional/bloqueos', body: { inicio: at('2030-01-12', 840), fin: at('2030-01-12', 900), tipo: 'bloqueado' } }]);
  const day = page.locator('.professional-calendar-day[aria-label="2030-01-12"]');
  await day.getByRole('button', { name: 'Retirar bloqueo', exact: true }).click();
  await page.locator('.swal2-cancel').click();
  expect(state.writes).toHaveLength(1);
  await day.getByRole('button', { name: 'Retirar bloqueo', exact: true }).click();
  await page.getByRole('button', { name: 'Sí, retirar bloqueo', exact: true }).click();
  await expect(day.locator('.professional-event')).toHaveCount(0);
  expect(state.writes[1]).toEqual({ method: 'DELETE', path: '/api/profesional/bloqueos/new', body: null });
});

test('expandir es independiente por día, se reinicia al navegar y la vista diaria no limita registros', async ({ page }) => {
  const state = await fixture(page);
  await ready(page, '/perfil-profesional#agenda-profesional');
  const busy = page.locator('.professional-calendar-day[aria-label="2030-01-07"]');
  const one = page.locator('.professional-calendar-day[aria-label="2030-01-09"]');
  await expect(one.locator('.professional-event')).toHaveCount(1);
  await expect(one.locator('.professional-day-toggle')).toHaveCount(0);
  await busy.getByRole('button', { name: 'Ver todas (19)', exact: true }).click();
  await expect(busy.locator('.professional-event')).toHaveCount(19);
  await page.getByRole('button', { name: 'Período siguiente', exact: true }).click();
  await expect(page.locator('.professional-event')).toHaveCount(0);
  await page.getByRole('button', { name: 'Período anterior', exact: true }).click();
  await expect(busy.locator('.professional-event')).toHaveCount(3);
  await page.getByLabel('Vista del calendario', { exact: true }).selectOption('mes');
  await busy.getByRole('button', { name: 'Ver todas (19)', exact: true }).click();
  await expect(busy.locator('.professional-event')).toHaveCount(19);
  await busy.getByRole('button', { name: 'Mostrar menos', exact: true }).click();
  await expect(busy.locator('.professional-event')).toHaveCount(3);
  await busy.locator('.professional-day-title').click();
  await expect(page.locator('.professional-calendar-day')).toHaveCount(1);
  await expect(busy.locator('.professional-event')).toHaveCount(19);
  await expect(busy.locator('.professional-day-toggle')).toHaveCount(0);
  expect(state.writes).toHaveLength(0);
});

test('el enlace de jornada reutiliza Semana laboral incluso después de visitar Servicios', async ({ page }) => {
  const state = await fixture(page);
  await ready(page, '/perfil-profesional#servicios-profesional');
  await page.locator('.pro-nav-link[href="#mis-citas"]').click();
  await page.getByRole('button', { name: '+ Bloquear horario', exact: true }).click();
  await page.getByRole('link', { name: 'Bloquear o desbloquear un día completo', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Semana laboral', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#disponibilidad-profesional')).toBeVisible();
  await expect(page.locator('#disponibilidad-profesional .calendar-day-action')).toHaveCount(7);
  expect(state.writes).toHaveLength(0);
});
