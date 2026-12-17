import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { profile } from './quality-fixture';

const themes = { light: 'Claro', dark: 'Oscuro', original: 'Original CBC' } as const;
type Theme = keyof typeof themes;
const publicPages = ['/', '/home', '/home#contacto', '/barberos', '/barbero?barbero=10', '/login', '/registro', '/recuperar-contrasena', '/restablecer-contrasena', '/404'];
const accessPages = ['/', '/login', '/registro', '/recuperar-contrasena', '/restablecer-contrasena'];

async function selectTheme(page: Page, theme: Theme) {
  await page.getByRole('button', { name: /Cambiar tema visual/ }).click();
  await page.getByRole('menuitemradio', { name: themes[theme], exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith('/perfil')) json = profile;
    if (path.endsWith('/resenas')) json = { total: 0, totalComentarios: 0, promedio: null, items: [] };
    await route.fulfill({ json });
  });
});

test('invitado: los tres temas cambian inmediatamente y persisten entre páginas y pestañas nuevas', async ({ page, context }) => {
  await page.goto('/home');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'original');
  for (const theme of ['light', 'dark', 'original'] as const) {
    await page.evaluate(() => { (window as any).sameDocument = true; });
    await selectTheme(page, theme);
    expect(await page.evaluate(() => (window as any).sameDocument)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('ui-theme-guest'))).toBe(theme);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('button', { name: /Cambiar tema visual/ }).click();
    await expect(page.getByRole('menuitemradio', { name: themes[theme], exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
  }
  await selectTheme(page, 'light');
  for (const path of publicPages) {
    await page.goto(path);
    if (accessPages.includes(path)) {
      await expect(page.getByRole('button', { name: /Cambiar tema visual/ })).toHaveCount(0);
    } else {
      await expect(page.getByRole('button', { name: /Cambiar tema visual/ })).toBeVisible();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  }
  const other = await context.newPage();
  await other.goto('/login');
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
  await other.close();
  // Reopen an isolated context with only persistent localStorage (no sessionStorage).
  const restored = await context.browser()!.newContext({ storageState: await context.storageState() });
  try {
    const reopened = await restored.newPage();
    await reopened.goto('/login');
    await expect(reopened.locator('html')).toHaveAttribute('data-theme', 'light');
  } finally { await restored.close(); }
});

test('la preferencia se aplica antes de analizar el contenido de la página', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ui-theme-guest', 'light');
    new MutationObserver((_, observer) => {
      if (document.body) {
        (window as any).themeAtBody = document.documentElement.dataset.theme;
        observer.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/login');
  expect(await page.evaluate(() => (window as any).themeAtBody)).toBe('light');
  await expect(page.locator('#theme-color')).toHaveAttribute('content', '#f4f7fb');
});

test('teclado: apertura, flechas, selección, Escape, Tab y cierre exterior', async ({ page }) => {
  await page.goto('/home');
  const trigger = page.getByRole('button', { name: /Cambiar tema visual/ });
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Original CBC' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('menuitemradio', { name: 'Claro', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.keyboard.press('Tab');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await page.getByRole('heading').first().click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('dos pestañas sincronizan preferencia, icono y selección', async ({ page, context }) => {
  await page.goto('/home');
  const other = await context.newPage();
  await other.route('**/api/**', route => route.fulfill({ json: [] }));
  await other.goto('/home');
  await selectTheme(page, 'dark');
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
  await other.getByRole('button', { name: /Cambiar tema visual/ }).click();
  await expect(other.getByRole('menuitemradio', { name: 'Oscuro' })).toHaveAttribute('aria-checked', 'true');
  await other.close();
});

for (const hasPreference of [true, false]) {
  test(`inicio y cierre de sesión: usuario ${hasPreference ? 'con preferencia propia' : 'hereda invitado'}`, async ({ page }) => {
    const user = { id: 7, rol: 'cliente', nombre: 'Cliente de prueba', aprobado: true };
    await page.route('**/api/auth/login', route => route.fulfill({ json: { token: 'test', user } }));
    await page.route('**/api/auth/me', route => route.fulfill({ json: user }));
    await page.goto('/home');
    await selectTheme(page, 'light');
    await page.goto('/login');
    if (hasPreference) await page.evaluate(() => localStorage.setItem('ui-theme-user:7', 'dark'));
    await page.getByLabel('Correo electrónico').fill('test@example.com');
    await page.getByLabel('Contraseña', { exact: true }).fill('Clave de prueba 2026');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/barberos\/?$/);
    await expect(page.locator('[data-session-user]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', hasPreference ? 'dark' : 'light');
    await page.goto('/configuracion');
    await expect(page.locator('html')).toHaveAttribute('data-auth-state', 'ready');
    await page.locator('[data-theme-option="dark"]').click();
    expect(await page.evaluate(() => localStorage.getItem('ui-theme-user:7'))).toBe('dark');
    expect(await page.evaluate(() => localStorage.getItem('ui-theme-guest'))).toBe('light');
    await page.locator('[data-session-trigger]').click();
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page).toHaveURL(/\/login\/?$/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('[data-theme-selector]')).toHaveCount(0);
    await page.goto('/home');
    await selectTheme(page, 'original');
    expect(await page.evaluate(() => localStorage.getItem('ui-theme-user:7'))).toBe('dark');
  });
}

test('una cuenta diferente no hereda el tema de la cuenta anterior', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'test');
    localStorage.setItem('user', JSON.stringify({ id: 8, rol: 'cliente' }));
    localStorage.setItem('ui-theme-version', '1');
    localStorage.setItem('ui-theme-guest', 'light');
    localStorage.setItem('ui-theme-user:7', 'dark');
    localStorage.setItem('ui-theme', 'dark');
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 8, rol: 'cliente', nombre: 'Otra cuenta' } }));
  await page.goto('/home');
  await expect(page.locator('[data-session-user]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await selectTheme(page, 'original');
  expect(await page.evaluate(() => localStorage.getItem('ui-theme-user:7'))).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('ui-theme-user:8'))).toBe('original');
});

for (const account of [false, true]) test(`migra la preferencia existente ${account ? 'de la cuenta' : 'del invitado'}`, async ({ page }) => {
  await page.addInitScript(account => {
    localStorage.setItem('ui-theme', 'dark');
    if (account) {
      localStorage.setItem('token', 'test');
      localStorage.setItem('user', JSON.stringify({ id: 1, rol: 'cliente' }));
    }
  }, account);
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 1, rol: 'cliente', nombre: 'Cliente' } }));
  await page.goto('/home');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(key => localStorage.getItem(key), account ? 'ui-theme-user:1' : 'ui-theme-guest')).toBe('dark');
});

test('preferencias inválidas y caché de usuario corrupta usan Original CBC', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ui-theme', 'invalid');
    localStorage.setItem('ui-theme-guest', 'invalid');
    localStorage.setItem('user', '{');
  });
  await page.goto('/home');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'original');
  await selectTheme(page, 'light');
  expect(await page.evaluate(() => localStorage.getItem('ui-theme-guest'))).toBe('light');
});

test('el selector funciona aunque el navegador bloquee localStorage', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage blocked', 'SecurityError'); } });
  });
  await page.goto('/home');
  await selectTheme(page, 'light');
  await selectTheme(page, 'dark');
});

for (const width of [320, 390, 768, 1024, 1366]) {
  test(`selector accesible y sin desbordamiento a ${width}px en los tres temas`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/home', '/barberos', '/barbero?barbero=10']) {
      await page.goto(path);
      for (const theme of ['light', 'dark', 'original'] as const) {
        await selectTheme(page, theme);
        const trigger = page.getByRole('button', { name: /Cambiar tema visual/ });
        await trigger.click();
        const menu = page.getByRole('menu', { name: 'Tema visual' });
        const box = (await menu.boundingBox())!;
        expect(box.x, path).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, path).toBeLessThanOrEqual(width);
        await expect(page.locator('[data-theme-trigger] > [data-theme-icon]:visible')).toHaveCount(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
        const results = await new AxeBuilder({ page }).include('[data-theme-selector]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(results.violations, `${path} / ${theme}`).toEqual([]);
        await page.keyboard.press('Escape');
      }
    }
  });
}
