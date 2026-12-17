import { test, expect, type Page } from '@playwright/test';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';

const origin = { latitude: -36.827, longitude: -73.0498, accuracy: 20 };
const place = (km: number) => ({ nombre_barberia: 'Club de prueba', direccion: 'Concepción',
  latitud: origin.latitude + km / 6371.0088 * 180 / Math.PI, longitud: origin.longitude });
const service = (price: number, id = String(price)) => ({ id, nombre_servicio: 'Corte', precio: price });
interface Professional {
  id: number; nombre: string; rol: string; aprobado: boolean;
  perfilBarbero: { id?: number; lugarTrabajo: Partial<ReturnType<typeof place>> | null; servicios: ReturnType<typeof service>[] } | null;
}
const records: Professional[] = [
  { id: 101, nombre: 'Zulu listo', rol: 'barbero', aprobado: true,
    perfilBarbero: { id: 11, lugarTrabajo: place(4), servicios: [service(15000), service(18000), service(20000)] } },
  { id: 202, nombre: 'Alba en configuración', rol: 'barbero', aprobado: true,
    perfilBarbero: { id: 22, lugarTrabajo: place(.5), servicios: [] } },
  { id: 303, nombre: 'Damián listo', rol: 'barbero', aprobado: true,
    perfilBarbero: { id: 33, lugarTrabajo: place(2), servicios: [service(7000)] } },
  { id: 404, nombre: 'Bruno sin establecimiento', rol: 'barbero', aprobado: true,
    perfilBarbero: { id: 44, lugarTrabajo: null, servicios: [service(4000)] } },
  // Optional display fields were never requirements of the existing booking link.
  { id: 505, nombre: 'Carla sin datos opcionales', rol: 'barbero', aprobado: true,
    perfilBarbero: { id: 55, lugarTrabajo: {}, servicios: [service(12000), service(14000)] } },
  { id: 606, nombre: 'Fabián sin perfil', rol: 'barbero', aprobado: true, perfilBarbero: null },
];
const readyNames = ['Carla sin datos opcionales', 'Damián listo', 'Zulu listo'];
const pendingNames = ['Alba en configuración', 'Bruno sin establecimiento', 'Fabián sin perfil'];
const names = (page: Page) => page.locator('.barber-profile-card h2');
const headings = (page: Page) => page.locator('.barbers-group-heading h2');

async function fixture(page: Page, data = records, role = 'cliente') {
  await protect(page.context());
  await qualityFixture(page, role);
  await page.route('**/api/usuarios?*', route => route.fulfill({ json: data }));
  await page.route('**/api/usuarios/barberos/calificaciones', route => route.fulfill({ json: [] }));
}

test('predeterminado agrupa por la condición del botón original y ordena alfabéticamente dentro de cada grupo', async ({ page }) => {
  await fixture(page);
  await ready(page, '/barberos');
  await expect(page.locator('#sort-filter')).toHaveValue('bookable-first');
  await expect(page.locator('#sort-filter option:checked')).toHaveText('Disponibles para reservar primero');
  await expect(names(page)).toHaveText([...readyNames, ...pendingNames]);
  await expect(headings(page)).toHaveText(['Profesionales disponibles para reservar', 'Profesionales en configuración']);
  const groups = page.locator('.barbers-group');
  await expect(groups.nth(0).locator('.barber-profile-card h2')).toHaveText(readyNames);
  await expect(groups.nth(1).locator('.barber-profile-card h2')).toHaveText(pendingNames);
  await expect(groups.nth(0).locator('.barber-book-button')).toHaveCount(3);
  await expect(groups.nth(1).locator('.barber-book-button')).toHaveCount(0);
  await expect(page.locator('[data-barber-id="505"] .barber-book-button')).toHaveAttribute('href', '/booking?barbero=55#servicios');
  await expect(page.locator('[data-barber-id="505"] .availability')).toHaveText('Con servicios');
  await expect(page.locator('[data-barber-id="606"] .availability')).toHaveText('Perfil en configuración');
  await expect(page.locator('.message-button')).toHaveCount(6);
});

const manualOrders: Record<string, string[]> = {
  'name-asc': [pendingNames[0], pendingNames[1], readyNames[0], readyNames[1], pendingNames[2], readyNames[2]],
  'name-desc': [readyNames[2], pendingNames[2], readyNames[1], readyNames[0], pendingNames[1], pendingNames[0]],
  'price-asc': [pendingNames[1], readyNames[1], readyNames[0], readyNames[2], pendingNames[0], pendingNames[2]],
  'price-desc': [readyNames[2], readyNames[0], readyNames[1], pendingNames[1], pendingNames[0], pendingNames[2]],
  'services-asc': [pendingNames[0], pendingNames[2], pendingNames[1], readyNames[1], readyNames[0], readyNames[2]],
  'services-desc': [readyNames[2], readyNames[0], pendingNames[1], readyNames[1], pendingNames[0], pendingNames[2]],
};
for (const [order, expected] of Object.entries(manualOrders)) test(`orden manual ${order} aplica a todos los resultados sin grupos forzados`, async ({ page }) => {
  await fixture(page);
  await ready(page, '/barberos');
  await page.locator('#sort-filter').selectOption(order);
  await expect(headings(page)).toHaveCount(0);
  await expect(names(page)).toHaveText(expected);
  await page.locator('#list-view').click();
  await expect(names(page)).toHaveText(expected);
  await expect(headings(page)).toHaveCount(0);
  await page.locator('#sort-filter').selectOption('bookable-first');
  await expect(names(page)).toHaveText([...readyNames, ...pendingNames]);
  await expect(headings(page)).toHaveCount(2);
  await expect(page.locator('.barbers-group > .barbers-card-grid.is-list')).toHaveCount(2);
});

test('buscar filtra antes de agrupar y oculta encabezados vacíos', async ({ page }) => {
  await fixture(page);
  await ready(page, '/barberos');
  await page.getByLabel('Buscar barbero por nombre').fill('configuracion');
  await expect(names(page)).toHaveText([pendingNames[0]]);
  await expect(headings(page)).toHaveText(['Profesionales en configuración']);
  await page.getByLabel('Buscar barbero por nombre').fill('listo');
  await expect(names(page)).toHaveText([readyNames[1], readyNames[2]]);
  await expect(headings(page)).toHaveText(['Profesionales disponibles para reservar']);
  await page.getByLabel('Buscar barbero por nombre').fill('sin coincidencias');
  await expect(names(page)).toHaveCount(0);
  await expect(headings(page)).toHaveCount(0);
  await expect(page.locator('#barbers-grid')).toContainText('No hay barberos que coincidan');
});

test('geolocalización filtra ambos grupos y cercanía respeta el orden global', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(origin);
  await fixture(page);
  await ready(page, '/barberos');
  await page.clock.setFixedTime(new Date());
  await page.locator('#nearby-toggle').click();
  await context.setGeolocation(origin);
  await expect(names(page)).toHaveText([readyNames[1], readyNames[2], pendingNames[0]], { timeout: 25000 });
  await page.locator('#sort-filter').selectOption('distance-asc');
  await expect(names(page)).toHaveText([pendingNames[0], readyNames[1], readyNames[2]]);
  await expect(headings(page)).toHaveCount(0);
  await page.locator('#distance-filter').selectOption('20');
  await expect(names(page)).toHaveText([pendingNames[0], readyNames[1], readyNames[2]]);
  await page.locator('#sort-filter').selectOption('bookable-first');
  await page.locator('#distance-filter').selectOption('1');
  await expect(names(page)).toHaveText([pendingNames[0]]);
  await expect(headings(page)).toHaveText(['Profesionales en configuración']);
  await page.locator('#nearby-clear').click();
  await expect(names(page)).toHaveText([...readyNames, ...pendingNames]);
  await expect(headings(page)).toHaveCount(2);
});

for (const role of ['invitado', 'barbero', 'admin']) test(`la clasificación es independiente de la sesión: ${role}`, async ({ page }) => {
  await fixture(page, records, role === 'invitado' ? 'cliente' : role);
  if (role === 'invitado') await page.addInitScript(() => { localStorage.removeItem('token'); localStorage.removeItem('user'); });
  await ready(page, '/barberos');
  await expect(names(page)).toHaveText([...readyNames, ...pendingNames]);
  await expect(page.locator('.barber-book-button')).toHaveCount(0);
  await expect(page.locator('.message-button')).toHaveCount(0);
  await expect(headings(page)).toHaveCount(2);
});

test('paginación conserva todos los profesionales y no crea secciones vacías al cruzar el límite', async ({ page }) => {
  const readyRecords = Array.from({ length: 9 }, (_, index) => ({ ...records[0], id: index + 700, nombre: `Listo ${index}` }));
  await fixture(page, [...records.filter(record => pendingNames.includes(record.nombre)), ...readyRecords]);
  await ready(page, '/barberos');
  await expect(names(page)).toHaveText(readyRecords.slice(0, 8).map(record => record.nombre));
  await expect(headings(page)).toHaveText(['Profesionales disponibles para reservar']);
  await expect(page.locator('#barbers-count')).toHaveText('Mostrando 12 profesionales');
  await page.getByRole('button', { name: 'Ir a página 2', exact: true }).click();
  await expect(names(page)).toHaveText(['Listo 8', ...pendingNames]);
  await expect(headings(page)).toHaveCount(2);
  await page.locator('#list-view').click();
  await expect(names(page)).toHaveText(['Listo 8', ...pendingNames]);
  await page.getByLabel('Buscar barbero por nombre').fill('Listo 8');
  await expect(names(page)).toHaveText(['Listo 8']);
  await expect(headings(page)).toHaveText(['Profesionales disponibles para reservar']);
  await expect(page.locator('#barbers-pagination button')).toHaveCount(0);
});

test('un perfil sin identificador no recibe reserva aunque tenga servicios y lugar de trabajo', async ({ page }) => {
  await fixture(page, [{ ...records[0], perfilBarbero: { ...records[0].perfilBarbero!, id: undefined } }]);
  await ready(page, '/barberos');
  await expect(headings(page)).toHaveText(['Profesionales en configuración']);
  await expect(page.locator('.barber-book-button')).toHaveCount(0);
});
