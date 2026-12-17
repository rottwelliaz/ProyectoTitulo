import { test, expect, type Page } from '@playwright/test';
import { qualityFixture, profile, ready } from './quality-fixture';

const professionalHome = '/perfil-profesional#disponibilidad-profesional';

async function expectAgenda(page: Page) {
  await expect(page).toHaveURL(new RegExp(`${professionalHome}$`));
  await expect(page.locator('#pro-view-title')).toHaveText('Organización');
  await expect(page.getByRole('tab', { name: 'Semana laboral', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Servicios', exact: true })).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('heading', { name: 'Mi agenda semanal', exact: true })).toBeVisible();
  await expect(page.locator('#panel-servicios')).toBeHidden();
}

for (const theme of ['original', 'light', 'dark']) for (const width of [390, 1366]) {
  test(`barbero: Inicio abre Semana laboral desde todos los apartados / ${theme} / ${width}`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    await qualityFixture(page, 'barbero', theme);
    for (const view of ['mi-perfil', 'mi-negocio', 'organizacion', 'mis-citas', 'configuracion-reservas']) {
      await ready(page, `/perfil-profesional#${view}`);
      await page.getByRole('link', { name: 'Inicio', exact: true }).click();
      await expectAgenda(page);
    }
    // Services can remain selected while the URL already equals the home destination.
    await page.getByRole('tab', { name: 'Servicios', exact: true }).click();
    await expect(page.locator('#panel-servicios')).toBeVisible();
    await page.getByRole('link', { name: 'Inicio', exact: true }).click();
    await expectAgenda(page);
    for (const path of ['/perfil', '/estadisticas-profesionales', '/mensajes', '/configuracion']) {
      await ready(page, path);
      const home = page.getByRole('link', { name: 'Inicio', exact: true });
      await expect(home).toHaveAttribute('href', professionalHome);
      await home.click();
      await expectAgenda(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    await page.reload();
    await expectAgenda(page);
    // A professional may still visit the public page directly; it has no automatic redirect.
    await ready(page, '/home');
    await expect(page).toHaveURL(/\/home\/?$/);
    for (const home of await page.getByRole('link', { name: 'Inicio', exact: true }).all()) {
      await expect(home).toHaveAttribute('href', professionalHome);
    }
    await page.getByRole('link', { name: 'Inicio', exact: true }).last().click();
    await expectAgenda(page);
  });

  test(`administrador: Inicio conserva el panel administrativo / ${theme} / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await qualityFixture(page, 'admin', theme);
    for (const path of ['/admin', '/admin-barberos', '/perfil', '/configuracion']) {
      await ready(page, path);
      await expect(page.getByRole('link', { name: 'Inicio', exact: true })).toHaveAttribute('href', '/admin');
      await page.getByRole('link', { name: 'Inicio', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/?$/);
      await expect(page.getByRole('heading', { name: 'Panel de administración', exact: true })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    await ready(page, '/home');
    for (const home of await page.getByRole('link', { name: 'Inicio', exact: true }).all()) {
      await expect(home).toHaveAttribute('href', '/admin');
    }
    await page.getByRole('link', { name: 'Inicio', exact: true }).first().click();
    await expect(page).toHaveURL(/\/admin\/?$/);
  });

  test(`cliente: Inicio abre Ver barberos / ${theme} / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await qualityFixture(page, 'cliente', theme);
    for (const path of ['/perfil', '/mis-citas', '/mensajes', '/configuracion']) {
      await ready(page, path);
      await expect(page.getByRole('link', { name: 'Inicio', exact: true })).toHaveAttribute('href', '/barberos');
      await page.getByRole('link', { name: 'Inicio', exact: true }).click();
      await expect(page).toHaveURL(/\/barberos\/?$/);
      await expect(page.locator('.profile-nav [aria-current="page"]')).toHaveText('Ver barberos');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    await ready(page, '/home');
    for (const home of await page.getByRole('link', { name: 'Inicio', exact: true }).all()) {
      await expect(home).toHaveAttribute('href', '/barberos');
    }
    await page.locator('.home-nav [data-session-home]').click();
    await expect(page).toHaveURL(/\/barberos\/?$/);
  });

  test(`invitado: Inicio mantiene la página pública / ${theme} / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => localStorage.setItem('ui-theme-guest', theme), theme);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const json = path.endsWith('/perfil') ? profile
        : path.endsWith('/resenas') ? { total: 0, totalComentarios: 0, promedio: null, page: 1, items: [] }
        : path.endsWith('/disponibilidad') ? { citas: [], servicios: profile.servicios } : [];
      await route.fulfill({ json });
    });
    for (const path of ['/barberos', '/barbero?barbero=10']) {
      await ready(page, path);
      await page.getByRole('link', { name: 'Inicio', exact: true }).click();
      await expect(page).toHaveURL(/\/home\/?$/);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    await ready(page, '/');
    await page.getByRole('link', { name: 'Continuar como invitado', exact: true }).click();
    await expect(page).toHaveURL(/\/home\/?$/);
    await expect(page.locator('.home-nav')).toBeVisible();
  });
}

test('Inicio espera el rol verificado cuando se pulsa durante la validación', async ({ page }) => {
  await qualityFixture(page, 'barbero');
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/me', async route => {
    await blocked;
    await route.fulfill({ json: { id: 1, rol: 'barbero', nombre: 'Barbero verificado', aprobado: true, perfilBarbero: profile } });
  });
  // Public pages remain usable during validation, even if cached role data is wrong.
  await page.goto('/home');
  await page.evaluate(() => localStorage.setItem('user', JSON.stringify({ id: 1, rol: 'admin' })));
  await page.locator('.home-nav [data-session-home]').click();
  await expect(page).toHaveURL(/\/home\/?$/);
  release();
  await expectAgenda(page);
});

test('un barbero pendiente conserva las restricciones de acceso al panel profesional', async ({ page }) => {
  await qualityFixture(page, 'barbero');
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 1, rol: 'barbero', nombre: 'Barbero pendiente', aprobado: false } }));
  await ready(page, '/perfil');
  const home = page.getByRole('link', { name: 'Inicio', exact: true });
  await expect(home).toHaveAttribute('href', '/perfil');
  await home.click();
  await expect(page).toHaveURL(/\/perfil\/?$/);
  await expect(page.locator('html')).toHaveAttribute('data-auth-state', 'ready');
});

test('Inicio conserva la protección de cambios pendientes en la agenda', async ({ page }) => {
  await qualityFixture(page, 'barbero');
  await ready(page, professionalHome);
  await page.getByLabel('Hora de entrada', { exact: true }).selectOption('10:00');
  await page.getByRole('link', { name: 'Inicio', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirmar acción' });
  await expect(dialog).toContainText('Hay cambios pendientes de guardar');
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByLabel('Hora de entrada', { exact: true })).toHaveValue('10:00');
  await page.getByRole('link', { name: 'Inicio', exact: true }).click();
  await dialog.getByRole('button', { name: 'Sí, descartar cambios', exact: true }).click();
  await expectAgenda(page);
  await expect(page.getByLabel('Hora de entrada', { exact: true })).toHaveValue('09:00');
});
