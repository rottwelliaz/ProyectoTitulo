import { test, expect } from '@playwright/test';
import { profile, qualityFixture, ready } from './quality-fixture';

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error; }); });

for (const path of ['/booking', '/booking/', '/booking?barbero=0', '/booking?barbero=-1', '/booking?barbero=abc', '/booking?barbero=9007199254740992']) {
  test(`el enlace antiguo ${path} abre el catálogo público`, async ({ page }) => {
    await page.route('**/api/**', route => route.fulfill({ json: [] }));
    await page.goto(path);
    await expect(page).toHaveURL(/\/barberos$/);
    await expect(page.getByRole('main', { name: 'Catálogo de barberos' })).toBeVisible();
    await expect(page.locator('.booking-root')).toHaveCount(0);
  });
}

for (const configuration of ['sin servicios', 'servicios desactivados', 'sin lugar de trabajo']) {
  test(`${configuration}: tarjeta, perfil y enlace directo impiden reservar`, async ({ page }) => {
    await qualityFixture(page);
    const professional = { ...profile,
      servicios: configuration === 'sin servicios' ? [] : profile.servicios.map(service => ({ ...service, activo: configuration !== 'servicios desactivados' })),
      lugarTrabajo: configuration === 'sin lugar de trabajo' ? null : profile.lugarTrabajo,
    };
    let availabilityRequests = 0;
    await page.route('**/api/usuarios?*', route => route.fulfill({ json: [{
      ...professional.usuario, rol: 'barbero', aprobado: true, perfilBarbero: professional,
    }] }));
    await page.route('**/api/usuarios/barberos/10/perfil', route => route.fulfill({ json: professional }));
    await page.route('**/api/usuarios/barberos/10/resenas?*', route => route.fulfill({ json: { total: 0, totalComentarios: 0, promedio: null, page: 1, items: [] } }));
    await page.route('**/api/citas/barberos', route => route.fulfill({ json: [professional] }));
    await page.route('**/api/citas/disponibilidad/**', route => { availabilityRequests++; return route.fulfill({ json: {} }); });
    await ready(page, '/barberos');
    await expect(page.getByRole('heading', { name: 'Profesionales en configuración' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reservar hora', exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: 'Ver perfil', exact: true }).click();
    await expect(page.getByText('Este profesional todavía no tiene reservas habilitadas.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reservar una hora', exact: true })).toHaveCount(0);
    await ready(page, '/booking?barbero=10');
    await expect(page.getByRole('alert')).toContainText('El barbero seleccionado no está disponible');
    await expect(page.locator('.booking-service-card')).toHaveCount(0);
    expect(availabilityRequests).toBe(0);
  });
}

test('favoritos mantiene el foco y mensajes usa el usuario del profesional', async ({ page }) => {
  await qualityFixture(page);
  await page.route('**/api/usuarios?*', route => route.fulfill({ json: [{
    ...profile.usuario, rol: 'barbero', aprobado: true, perfilBarbero: profile,
  }] }));
  await ready(page, '/barberos');
  const favorite = page.getByRole('button', { name: `Guardar a ${profile.usuario.nombre}` });
  await favorite.focus();
  await page.keyboard.press('Space');
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await expect(favorite).toBeFocused();
  await expect(page.getByRole('link', { name: 'Enviar mensaje', exact: true })).toHaveAttribute('href', `/mensajes?barbero=${profile.usuario.id}`);
  await page.reload();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
});
