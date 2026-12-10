import { test, expect, type Page, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';

const services = [
  { id: 'cut', nombre: 'Corte clásico', atenciones: 3, ingresosReferenciales: 36000, atencionesSinPrecio: 0, masSolicitado: true },
  { id: 'beard', nombre: 'Perfilado de barba', atenciones: 2, ingresosReferenciales: 16000, atencionesSinPrecio: 0, masSolicitado: false },
  { id: 'retired', nombre: 'Servicio histórico retirado con nombre extenso', atenciones: 1, ingresosReferenciales: 0, atencionesSinPrecio: 1, masSolicitado: false },
];
async function fixture(page: Page, theme = 'original') {
  await protect(page.context()); await qualityFixture(page, 'barbero', theme);
  // In Santiago it is still August 31, while the UTC calendar is September 1.
  await page.clock.setFixedTime(new Date('2026-09-01T02:30:00Z'));
  const state = { requests: [] as string[], apiRequests: [] as string[], empty: false, noPrices: false, fail: false, delay: null as null | Promise<void> };
  page.on('request', request => { const path = new URL(request.url()).pathname; if (path.startsWith('/api/')) state.apiRequests.push(path); });
  await page.route('**/api/profesional/estadisticas?**', async route => {
    const url = new URL(route.request().url()); state.requests.push(url.search);
    const empty = state.empty, fail = state.fail, noPrices = state.noPrices;
    const delay = state.delay; if (delay) await delay;
    if (fail) return route.fulfill({ status: 503, json: { message: 'No se pudo conectar con estadísticas.' } });
    const count = empty ? 0 : 6, from = url.searchParams.get('desde')!, to = url.searchParams.get('hasta')!;
    return route.fulfill({ json: { desde: from, hasta: to, zonaHoraria: 'America/Santiago', agrupacion: from === to ? 'hora' : from.endsWith('01-01') ? 'mes' : 'dia',
      total: empty ? 0 : 10, estados: { pendiente: 1, confirmada: empty ? 0 : 2, cancelada: 1, rechazada: 0, finalizada: count, inasistencia: 0 },
      resumen: { totalAtenciones: count, ingresosReferenciales: empty || noPrices ? 0 : 52000, atencionesConPrecio: empty || noPrices ? 0 : 5, atencionesSinPrecio: empty ? 0 : noPrices ? 6 : 1, ingresoPromedio: empty || noPrices ? 0 : 10400, servicioMasSolicitado: empty ? null : { ...services[0], empatado: false } },
      servicios: empty ? [] : noPrices ? services.map(item => ({ ...item, ingresosReferenciales: 0, atencionesSinPrecio: item.atenciones })) : services,
      ingresos: [0, 1, 2].map((i) => ({ inicio: `${from}-${i}`, etiqueta: from === to ? `${10 + i}:00` : `Día ${i + 1}`, atenciones: empty ? 0 : i === 0 ? 3 : i === 1 ? 2 : 1, ingresosReferenciales: empty || noPrices ? 0 : i === 0 ? 36000 : i === 1 ? 16000 : 0, atencionesSinPrecio: empty ? 0 : noPrices ? i === 0 ? 3 : i === 1 ? 2 : 1 : i === 2 ? 1 : 0 })) } });
  });
  return state;
}
const panel = (page: Page) => page.getByRole('region', { name: 'Estadísticas profesionales', exact: true });
async function open(page: Page) { await ready(page, '/estadisticas-profesionales'); await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('6'); }

async function selectSlice(page: Page, slice: Locator) {
  await slice.scrollIntoViewIfNeeded();
  // A sector's bounding-box center can lie on the shared origin or outside its fill.
  const point = await slice.evaluate(element => {
    const angle = -(Number(element.getAttribute('data-start-angle')) + Number(element.getAttribute('data-end-angle'))) / 2 * Math.PI / 180;
    const radius = Number(element.getAttribute('data-outer-radius')) * .6;
    const point = new DOMPoint(Number(element.getAttribute('cx')) + radius * Math.cos(angle), Number(element.getAttribute('cy')) + radius * Math.sin(angle))
      .matrixTransform((element as SVGGraphicsElement).getScreenCTM()!);
    return { x: point.x, y: point.y };
  });
  await page.mouse.click(point.x, point.y);
}

async function serviceReport(page: Page, records: typeof services | ((day: boolean) => typeof services)) {
  const state = await fixture(page);
  await page.route('**/api/profesional/estadisticas?**', route => {
    const params = new URL(route.request().url()).searchParams, from = params.get('desde')!, to = params.get('hasta')!;
    const items = typeof records === 'function' ? records(from === to) : records;
    const total = items.reduce((sum, item) => sum + item.atenciones, 0), revenue = items.reduce((sum, item) => sum + item.ingresosReferenciales, 0);
    const missing = items.reduce((sum, item) => sum + item.atencionesSinPrecio, 0);
    const leader = [...items].sort((a, b) => b.atenciones - a.atenciones)[0];
    return route.fulfill({ json: { desde: from, hasta: to, zonaHoraria: 'America/Santiago', agrupacion: from === to ? 'hora' : 'dia',
      total, estados: { pendiente: 0, confirmada: 0, cancelada: 0, rechazada: 0, finalizada: total, inasistencia: 0 },
      resumen: { totalAtenciones: total, ingresosReferenciales: revenue, atencionesConPrecio: total - missing, atencionesSinPrecio: missing,
        ingresoPromedio: total > missing ? Math.round(revenue / (total - missing)) : 0, servicioMasSolicitado: leader ? { ...leader, empatado: false } : null },
      servicios: items, ingresos: [{ inicio: from, etiqueta: from, atenciones: total, ingresosReferenciales: revenue, atencionesSinPrecio: missing }] } });
  });
  await ready(page, '/estadisticas-profesionales');
  await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
  return state;
}

test('predeterminado mensual, indicadores, precios faltantes, detalles interactivos y tablas accesibles', async ({ page }) => {
  const state = await fixture(page); await open(page); const stats = panel(page);
  await expect(stats.getByLabel('Período', { exact: true })).toHaveValue('mes');
  await expect(stats.getByLabel('Desde', { exact: true })).toHaveValue('2026-08-01'); await expect(stats.getByLabel('Hasta', { exact: true })).toHaveValue('2026-08-31');
  expect(state.requests).toEqual(['?desde=2026-08-01&hasta=2026-08-31']);
  expect(state.apiRequests.filter(path => path === '/api/auth/me')).toHaveLength(1);
  expect(state.apiRequests.some(path => /calendario|servicios|lugartrabajo|citas\//.test(path))).toBe(false);
  await expect(stats.locator('[data-stat="revenue"]')).toHaveText('$52.000'); await expect(stats.locator('[data-stat="average"]')).toHaveText('$10.400'); await expect(stats.locator('[data-stat="leader"]')).toHaveText('Corte clásico');
  await expect(stats.locator('.statistics-price-notice')).toContainText('monto mostrado es parcial');
  await expect(stats.locator('.statistics-revenue-notice')).toHaveText('Los ingresos mostrados son referenciales y corresponden al valor de los servicios realizados. No representan pagos efectivamente verificados por la plataforma');
  const slices = stats.locator('.service-pie-sector'); await expect(slices).toHaveCount(3);
  await expect(stats.locator('.recharts-bar-rectangle')).toHaveCount(0);
  await expect(slices.first()).toHaveAttribute('data-inner-radius', '0');
  const angles = await slices.evaluateAll(nodes => nodes.map(node => Math.abs(Number(node.getAttribute('data-end-angle')) - Number(node.getAttribute('data-start-angle')))));
  for (const [index, expected] of [180, 120, 60].entries()) expect(angles[index]).toBeCloseTo(expected, 4);
  await expect(stats.locator('.service-pie-percentage')).toHaveCount(3);
  await expect(slices.first()).toHaveAttribute('fill', '#FFC400');
  await expect(slices.nth(1)).toHaveAttribute('fill', '#0D6EFD');
  await slices.first().hover(); await expect(stats.locator('.service-pie-tooltip')).toContainText('3 atenciones realizadas');
  await expect(stats.locator('.service-pie-tooltip')).toContainText(/50\s*%/);
  await selectSlice(page, slices.nth(1)); await expect(stats.locator('.statistics-selection')).toContainText('Perfilado de barba: 2 atenciones');
  const legend = stats.getByRole('region', { name: 'Leyenda de atenciones por servicio', exact: true });
  await expect(legend.getByRole('listitem')).toHaveCount(3);
  await expect(legend.getByRole('button').first()).toContainText(/3 atenciones · 50\s*%/);
  await legend.getByRole('button').nth(2).press('Enter');
  await expect(stats.locator('.statistics-selection')).toContainText('Servicio histórico retirado');
  await slices.nth(1).press('Space');
  await expect(stats.locator('.statistics-selection')).toContainText('Perfilado de barba');
  await stats.getByText('Consultar valores por servicio', { exact: true }).click();
  await stats.getByRole('button', { name: 'Corte clásico · Más solicitado' }).press('Enter'); await expect(stats.locator('.statistics-selection')).toContainText('Corte clásico: 3 atenciones');
  await expect(stats.getByRole('table', { name: 'Atenciones e ingresos referenciales por servicio' }).getByRole('row')).toHaveCount(4);
  await stats.getByText('Consultar valores de ingresos', { exact: true }).click(); await expect(stats.getByRole('table', { name: 'Ingresos referenciales por día de Santiago' }).getByRole('row')).toHaveCount(4);
  await stats.locator('.professional-stat-details > summary').click(); await expect(stats.locator('.pro-stat-card.is-total strong')).toHaveText('10');
  expect(state.requests).toHaveLength(1);
});

test('todos los períodos se actualizan automáticamente según Santiago, incluidos año y fechas personalizadas', async ({ page }) => {
  const state = await fixture(page); await open(page); const stats = panel(page);
  for (const [preset, from, to] of [['hoy', '2026-08-31', '2026-08-31'], ['semana', '2026-08-31', '2026-09-06'], ['anio', '2026-01-01', '2026-12-31'], ['mes', '2026-08-01', '2026-08-31']]) {
    await stats.getByLabel('Período', { exact: true }).selectOption(preset);
    await expect(stats.getByLabel('Desde', { exact: true })).toHaveValue(from); await expect(stats.getByLabel('Hasta', { exact: true })).toHaveValue(to);
    await expect.poll(() => state.requests.at(-1)).toBe(`?desde=${from}&hasta=${to}`); await expect(stats).toHaveAttribute('aria-busy', 'false');
  }
  await stats.getByLabel('Período', { exact: true }).selectOption('personalizado');
  await stats.getByLabel('Desde', { exact: true }).fill('2026-02-01'); await stats.getByLabel('Hasta', { exact: true }).fill('2026-02-28');
  await expect.poll(() => state.requests.at(-1)).toBe('?desde=2026-02-01&hasta=2026-02-28'); await expect(stats.locator('[data-stat="attentions"]')).toHaveText('6');
  await expect(stats.getByRole('button', { name: 'Consultar estadísticas' })).toHaveCount(0);
});

test('fechas inválidas no consultan el backend ni dejan resultados del período anterior', async ({ page }) => {
  const state = await fixture(page); await open(page); const stats = panel(page);
  await stats.getByLabel('Período', { exact: true }).selectOption('personalizado');
  await stats.getByLabel('Desde', { exact: true }).fill('2026-09-02'); await expect(stats.getByRole('alert')).toContainText('posterior');
  await expect(stats.locator('[data-stat]')).toHaveCount(0); expect(state.requests).toHaveLength(1);
  await stats.getByLabel('Desde', { exact: true }).fill('2024-01-01'); await expect(stats.getByRole('alert')).toContainText('366 días'); expect(state.requests).toHaveLength(1);
  await stats.getByLabel('Desde', { exact: true }).fill(''); await expect(stats.getByRole('alert')).toContainText('válidas'); expect(state.requests).toHaveLength(1);
});

test('carga, error con reintento y período vacío sin datos simulados', async ({ page }) => {
  const state = await fixture(page); state.fail = true;
  await ready(page, '/estadisticas-profesionales'); const stats = panel(page);
  await expect(stats.getByRole('alert')).toContainText('No se pudo conectar'); await expect(stats.locator('[data-stat]')).toHaveCount(0);
  state.fail = false; state.empty = true; await stats.getByRole('button', { name: 'Reintentar' }).click();
  await expect(stats.locator('[data-stat="attentions"]')).toHaveText('0'); await expect(stats.locator('[data-stat="revenue"]')).toHaveText('$0');
  await expect(stats.locator('[data-stat="average"]')).toHaveText('$0'); await expect(stats.locator('[data-stat="leader"]')).toHaveText('Sin atenciones');
  await expect(stats.locator('.statistics-empty')).toContainText('No hay atenciones'); await expect(stats.locator('.recharts-wrapper')).toHaveCount(0);
});

test('cambiar de período descarta una respuesta anterior y los cambios de agenda refrescan los indicadores', async ({ page }) => {
  const state = await fixture(page); await open(page); let release!: () => void;
  await page.evaluate(() => window.dispatchEvent(new Event('professional-calendar-updated')));
  await expect.poll(() => state.requests.length).toBe(2);
  await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('6');
  state.delay = new Promise<void>(resolve => { release = resolve; });
  await panel(page).getByLabel('Período', { exact: true }).selectOption('hoy'); await expect(panel(page).getByRole('status')).toContainText('Cargando');
  state.delay = null; state.empty = true;
  await panel(page).getByLabel('Período', { exact: true }).selectOption('anio'); await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('0');
  release(); await page.unrouteAll({ behavior: 'wait' });
  await expect(panel(page).getByLabel('Desde', { exact: true })).toHaveValue('2026-01-01'); await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('0');
});

for (const theme of ['original', 'light', 'dark']) for (const width of [320, 390, 768, 1024, 1366, 1920]) test(`gráficos accesibles y responsivos ${theme} ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 }); await fixture(page, theme); await open(page);
  const stats = panel(page); await stats.scrollIntoViewIfNeeded();
  await expect(stats.locator('.recharts-wrapper')).toHaveCount(2);
  await expect.poll(() => stats.locator('.recharts-surface').evaluateAll(charts => charts.every(chart => chart.getBoundingClientRect().width > 0))).toBe(true);
  await selectSlice(page, stats.locator('.service-pie-sector').first());
  await expect(stats.locator('.statistics-selection')).toContainText('Corte clásico: 3 atenciones');
  const legendBox = (await stats.locator('.service-pie-legend-scroll').boundingBox())!;
  const pieBox = (await stats.locator('.service-pie-canvas').boundingBox())!;
  if (width <= 600) expect(legendBox.y).toBeGreaterThanOrEqual(pieBox.y + pieBox.height - 1);
  else expect(legendBox.x).toBeGreaterThanOrEqual(pieBox.x + pieBox.width - 1);
  const frames = await stats.locator('.statistics-chart').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
  expect(Math.abs(frames[0].height - frames[1].height)).toBeLessThan(1);
  if (width >= 1024) {
    const boxes = await stats.locator('.statistics-kpi').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
    expect(boxes.every(box => Math.abs(box.y - boxes[0].y) < 1)).toBe(true);
    const charts = await stats.locator('.statistics-chart').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
    expect(Math.abs(charts[0].y - charts[1].y)).toBeLessThan(1);
    expect(Math.abs(charts[0].height - charts[1].height)).toBeLessThan(1);
    const canvases = await stats.locator('.statistics-chart-viewport, .statistics-revenue-canvas').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
    expect(Math.abs(canvases[0].y - canvases[1].y)).toBeLessThan(1);
    expect(Math.abs(canvases[0].height - canvases[1].height)).toBeLessThan(1);
  }
  await stats.getByText('Consultar valores por servicio', { exact: true }).click(); await stats.getByText('Consultar valores de ingresos', { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const scan = await new AxeBuilder({ page }).include('.professional-statistics').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze(); expect(scan.violations).toEqual([]);
  await stats.screenshot({ path: info.outputPath('estadisticas.png') });
  if (width === 390 || width === 1366) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.screenshot({ path: info.outputPath('pagina-estadisticas.png'), fullPage: true });
  }
});

test('atenciones sin precios guardados conservan las cantidades sin inventar ingresos', async ({ page }) => {
  const state = await fixture(page); state.noPrices = true; await open(page); const stats = panel(page);
  await expect(stats.locator('[data-stat="revenue"]')).toHaveText('$0');
  await expect(stats.locator('[data-stat="average"]')).toHaveText('$0');
  await expect(stats.locator('.statistics-price-notice')).toContainText('6 atenciones no tienen precio histórico');
  await expect(stats.locator('.statistics-empty')).toHaveText('No hay precios históricos guardados para calcular los ingresos de este período.');
  await expect(stats.locator('.service-pie-sector')).toHaveCount(3);
  await expect(stats.locator('.recharts-line')).toHaveCount(0);
});

for (const width of [390, 1366]) test(`sidebar independiente conserva orden, actividad, recarga y regreso a las citas a ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const state = await fixture(page);
  await ready(page, '/perfil-profesional#mis-citas');
  await expect(page.locator('.professional-statistics')).toHaveCount(0);
  expect(state.requests).toHaveLength(0);
  const nav = page.getByRole('navigation', { name: 'Menú profesional', exact: true });
  await expect(nav.getByRole('link')).toHaveText(['Mi perfil', 'Mi negocio', 'Organización', 'Mis citas', 'Estadísticas', 'Mensajes', 'Datos de pago']);
  await nav.getByRole('link', { name: 'Estadísticas', exact: true }).click();
  await expect(page).toHaveURL(/\/estadisticas-profesionales\/?$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Estadísticas profesionales');
  await expect(page.locator('.pro-topbar > div > p')).toHaveText('Consulta el rendimiento de tus servicios y los ingresos referenciales por período');
  await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('6');
  await expect(page.locator('.pro-nav-link[aria-current="page"]')).toHaveText('Estadísticas');
  await expect(page.locator('.pro-sidebar #sidebar-name')).toHaveText('Usuario de prueba');
  await expect(page.locator('.professional-statistics')).toHaveCount(1); expect(state.requests).toHaveLength(1);
  await page.reload(); await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('6');
  await expect(page.locator('.pro-nav-link.is-active')).toHaveText('Estadísticas');
  expect(state.requests).toHaveLength(2);
  await page.getByRole('navigation', { name: 'Menú profesional' }).getByRole('link', { name: 'Mis citas', exact: true }).click();
  await expect(page.locator('#mis-citas')).toBeVisible(); await expect(page.locator('.professional-statistics')).toHaveCount(0);
  await expect(page.locator('.pro-nav-link[aria-current="page"]')).toHaveText('Mis citas');
  for (const name of ['Reservas', 'Historial', 'Calendario y bloqueos']) await page.getByRole('tab', { name, exact: true }).click();
  await expect(page.locator('#panel-calendario')).toBeVisible(); expect(state.requests).toHaveLength(2);
  await page.getByRole('navigation', { name: 'Menú profesional' }).getByRole('link', { name: 'Mensajes', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mensajes');
  if (width < 1181) await page.getByRole('button', { name: 'Abrir menú principal' }).click();
  const messagesNav = page.getByRole('navigation', { name: 'Menú profesional', exact: true });
  await expect(messagesNav.getByRole('link', { name: 'Mensajes', exact: true })).toHaveAttribute('aria-current', 'page');
  await messagesNav.getByRole('link', { name: 'Estadísticas', exact: true }).click();
  await expect(panel(page).locator('[data-stat="attentions"]')).toHaveText('6');
  await expect(page.locator('.pro-nav-link[aria-current="page"]')).toHaveText('Estadísticas');
  expect(state.requests).toHaveLength(3);
});

for (const role of ['cliente', 'admin', 'barbero pendiente', 'sin sesión']) test(`ruta exclusiva rechaza ${role} sin solicitar estadísticas`, async ({ page }) => {
  const state = await fixture(page);
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 1, nombre: 'Acceso no autorizado', rol: role.startsWith('barbero') ? 'barbero' : role, aprobado: role !== 'barbero pendiente' } }));
  // Deliberately cache an authorized role: the server response must prevail.
  await page.addInitScript(guest => { localStorage.setItem('user', JSON.stringify({ id: 1, rol: 'barbero', aprobado: true })); if (guest) localStorage.removeItem('token'); }, role === 'sin sesión');
  await page.goto('/estadisticas-profesionales');
  const target = role === 'cliente' ? '/barberos' : role === 'admin' ? '/admin' : role === 'barbero pendiente' ? '/perfil' : '/login';
  await expect.poll(() => new URL(page.url()).pathname).toBe(target);
  expect(state.requests).toHaveLength(0);
  await expect(page.locator('.professional-statistics')).toHaveCount(0);
});

test('un único servicio llena el círculo y se puede seleccionar desde el centro', async ({ page }) => {
  await serviceReport(page, [{ ...services[0], atenciones: 1, ingresosReferenciales: 12000 }]);
  const stats = panel(page), slice = stats.locator('.service-pie-sector');
  await expect(slice).toHaveCount(1); await expect(slice).toHaveAttribute('data-inner-radius', '0');
  await expect(stats.locator('.service-pie-percentage')).toHaveText(/100\s*%/);
  await expect(stats.locator('.service-pie-legend')).toContainText(/1 atención · 100\s*%/);
  await slice.scrollIntoViewIfNeeded();
  expect(await slice.evaluate(el => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.service-pie-sector') === el;
  })).toBe(true);
  await slice.click(); await expect(stats.locator('.statistics-selection')).toContainText('Corte clásico: 1 atención');
});

for (const width of [390, 1366]) test(`múltiples servicios mantienen leyenda completa y omiten etiquetas sin espacio a ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const records = Array.from({ length: 20 }, (_, index) => ({ ...services[0], id: `service-${index}`, nombre: `Servicio ${index} con un nombre suficientemente extenso`,
    atenciones: index === 0 ? 40 : 1, ingresosReferenciales: index === 0 ? 400000 : 10000, masSolicitado: index === 0 }));
  const state = await serviceReport(page, records), stats = panel(page);
  await expect(stats.locator('.service-pie-sector')).toHaveCount(20); await expect(stats.locator('.service-pie-legend li')).toHaveCount(20);
  await expect(stats.locator('.service-pie-percentage')).toHaveCount(1);
  const fills = await stats.locator('.service-pie-sector').evaluateAll(nodes => nodes.map(node => node.getAttribute('fill')));
  expect(new Set(fills).size).toBe(20); expect(fills.slice(0, 2)).toEqual(['#FFC400', '#0D6EFD']);
  expect(await stats.locator('.service-pie-legend-scroll').evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await stats.locator('.service-pie-legend button').last().press('Enter');
  await expect(stats.locator('.statistics-selection')).toContainText('Servicio 19');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const boxes = await stats.locator('.statistics-chart').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
  expect(Math.abs(boxes[0].height - boxes[1].height)).toBeLessThan(1);
  expect(state.apiRequests.filter(path => path === '/api/profesional/estadisticas')).toHaveLength(1);
});

test('cambiar el período actualiza las proporciones y los colores sin otra consulta para el gráfico', async ({ page }) => {
  const state = await serviceReport(page, day => [
    { ...services[0], atenciones: day ? 1 : 3, ingresosReferenciales: day ? 12000 : 36000 },
    { ...services[1], atenciones: day ? 3 : 1, ingresosReferenciales: day ? 24000 : 8000 },
  ]), stats = panel(page);
  await expect(stats.locator('.service-pie-sector').first()).toHaveAttribute('data-service-id', 'cut');
  await selectSlice(page, stats.locator('.service-pie-sector').first()); await expect(stats.locator('.statistics-selection')).toContainText('Corte clásico');
  await stats.getByLabel('Período', { exact: true }).selectOption('hoy');
  await expect(stats.locator('.service-pie-sector').first()).toHaveAttribute('data-service-id', 'beard');
  await expect(stats.locator('.service-pie-sector').first()).toHaveAttribute('fill', '#FFC400');
  await expect(stats.locator('.service-pie-sector').nth(1)).toHaveAttribute('fill', '#0D6EFD');
  await expect(stats.locator('.service-pie-legend button').first()).toContainText(/3 atenciones · 75\s*%/);
  await expect(stats.locator('.statistics-selection')).toHaveCount(0);
  expect(state.apiRequests.filter(path => path === '/api/profesional/estadisticas')).toHaveLength(2);
});
