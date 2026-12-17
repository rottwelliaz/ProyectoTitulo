import { test, expect } from '@playwright/test';
import { qualityFixture, ready } from './quality-fixture';
import { roleStart, loginDestination, roles } from '../src/lib/access';

const accessPages = ['/', '/login', '/registro', '/recuperar-contrasena', '/restablecer-contrasena'];

for (const width of [320, 768, 1366]) {
  test(`acceso sin barra, selector ni espacio adicional / ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('ui-theme-guest', 'dark'));
    for (const path of accessPages) {
      await page.goto(path);
      await expect(page.locator('[data-session-nav], .public-account-header, body > header')).toHaveCount(0);
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(page.locator('[data-theme-selector], .access-theme-selector')).toHaveCount(0);
      expect((await page.locator('main').boundingBox())!.y, path).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (path === '/') {
        expect(await page.locator('main').evaluate(main => getComputedStyle(main).backgroundImage)).not.toBe('none');
        await expect(page.getByRole('link', { name: 'Continuar como invitado', exact: true })).toHaveAttribute('href', '/home');
      } else if (path === '/login' || path === '/registro') {
        await expect(page.getByRole('link', { name: 'Volver al inicio', exact: true })).toHaveAttribute('href', '/');
        await expect(page.locator('form')).toBeVisible();
      } else {
        await expect(page.getByRole('link', { name: 'Volver a iniciar sesión', exact: true })).toHaveAttribute('href', '/login');
      }
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    }
  });
}

for (const role of roles) for (const theme of ['original', 'light', 'dark']) {
  test(`acceso, Inicio y cierre de sesión unificados / ${role} / ${theme}`, async ({ page }) => {
    await qualityFixture(page, role, theme, false);
    await page.goto('/login');
    await page.getByLabel('Correo electrónico').fill('quality@test.invalid');
    await page.getByLabel('Contraseña', { exact: true }).fill('Clave de prueba 2026');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).hash).toBe(roleStart(role));
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    if (role === 'barbero') {
      await expect(page.getByRole('tab', { name: 'Semana laboral', exact: true })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('heading', { name: 'Mi agenda semanal', exact: true })).toBeVisible();
    } else if (role === 'cliente') {
      await expect(page.locator('.profile-nav [aria-current="page"]')).toHaveText('Ver barberos');
    } else {
      await expect(page.getByRole('heading', { name: 'Panel de administración', exact: true })).toBeVisible();
    }
    await ready(page, '/configuracion');
    await page.getByRole('link', { name: 'Inicio', exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).hash).toBe(roleStart(role));
    await page.locator('[data-session-trigger]').click();
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page).toHaveURL(/\/login\/?$/);
    await expect(page.locator('[data-session-nav], .public-account-header')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Cambiar tema visual/ })).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  });
}

test('los destinos predeterminados conservan los retornos permitidos y las restricciones', () => {
  for (const role of roles) {
    for (const path of [null, '/', '/home', '/login', '//evil.example']) {
      expect(loginDestination(path, role)).toBe(roleStart(role));
    }
  }
  expect(loginDestination('/booking?barbero=10#servicios', 'cliente')).toBe('/booking?barbero=10#servicios');
  expect(loginDestination('/perfil-profesional#servicios-profesional', 'barbero')).toBe('/perfil-profesional#servicios-profesional');
  expect(roleStart('barbero', false)).toBe('/perfil');
});
