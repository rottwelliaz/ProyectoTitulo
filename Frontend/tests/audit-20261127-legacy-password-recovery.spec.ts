import { test, expect } from './audit-20261127-fixture';

test('login enlaza recuperación y muestra respuesta genérica con estado de carga', async ({ page }) => {
  await page.route('**/api/auth/forgot-password', async route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'cliente@example.com' });
    await route.fulfill({ json: { message: 'Si el correo está registrado, recibirás las instrucciones para restablecer tu contraseña.' } });
  });
  await page.goto('/login');
  await page.getByRole('link', { name: '¿Olvidaste tu contraseña?' }).click();
  await page.getByLabel('Correo electrónico').fill('cliente@example.com');
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.getByRole('status')).toContainText('Si el correo está registrado');
});

for (const width of [390, 1280]) test(`restablecimiento ${width}px: confirmación, mostrar/ocultar, token y éxito`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const token = 'b'.repeat(64);
  let calls = 0;
  await page.route('**/api/auth/reset-password', async route => {
    calls++;
    expect(route.request().postDataJSON()).toEqual({ token, newPassword: 'Clave nueva 2026', confirmPassword: 'Clave nueva 2026' });
    await route.fulfill({ json: { message: 'Contraseña restablecida correctamente. Inicia sesión con tu nueva contraseña.' } });
  });
  await page.goto(`/restablecer-contrasena#token=${token}`);
  await expect(page).toHaveURL(/\/restablecer-contrasena\/?$/);
  for (const name of ['newPassword', 'confirmPassword']) {
    const input = await page.locator(`#${name}`).boundingBox();
    const toggle = page.locator(`[data-toggle="${name}"]`);
    const box = await toggle.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(input!.x);
    expect(box!.x + box!.width).toBeLessThanOrEqual(input!.x + input!.width);
    expect(Math.abs(box!.y + box!.height / 2 - input!.y - input!.height / 2)).toBeLessThan(1);
    await expect(toggle).toHaveAttribute('type', 'button');
    await expect(toggle.locator('svg:visible')).toHaveCount(1);
  }
  await page.getByLabel('Nueva contraseña', { exact: true }).fill('Clave nueva 2026');
  await page.getByRole('button', { name: 'Mostrar nueva contraseña', exact: true }).click();
  await expect(page.getByLabel('Nueva contraseña', { exact: true })).toHaveAttribute('type', 'text');
  await expect(page.getByLabel('Confirmar nueva contraseña', { exact: true })).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Ocultar nueva contraseña', exact: true }).click();
  await page.getByLabel('Confirmar nueva contraseña', { exact: true }).fill('Otra contraseña 2026');
  await page.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('no coinciden');
  expect(calls).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('Confirmar nueva contraseña', { exact: true }).fill('Clave nueva 2026');
  await page.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('restablecida correctamente');
  await expect(page.getByRole('link', { name: 'Iniciar sesión', exact: true })).toBeVisible();
});

test('enlace ausente y token rechazado muestran cómo pedir uno nuevo', async ({ page }) => {
  await page.goto('/restablecer-contrasena');
  await expect(page.getByRole('button', { name: 'Restablecer contraseña', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Solicitar un nuevo enlace' })).toBeVisible();
  await page.route('**/api/auth/reset-password', route => route.fulfill({ status: 400, json: { message: 'El enlace no es válido o ha expirado. Solicita uno nuevo.' } }));
  await page.goto('/login');
  await page.goto(`/restablecer-contrasena#token=${'a'.repeat(64)}`);
  await page.getByLabel('Nueva contraseña', { exact: true }).fill('Clave nueva 2026');
  await page.getByLabel('Confirmar nueva contraseña', { exact: true }).fill('Clave nueva 2026');
  await page.getByRole('button', { name: 'Restablecer contraseña', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('ha expirado');
  await expect(page.getByRole('link', { name: 'Solicitar un nuevo enlace' })).toBeVisible();
});

