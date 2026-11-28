import { expect, type BrowserContext, type Page } from '@playwright/test';

// Page-specific application fixtures take precedence over this context fallback.
// An unhandled API call can never reach a real server, including localhost.
export async function protect(context: BrowserContext) {
  await context.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/api/')) return route.fulfill({ status: 501, json: { message: 'AUDIT: unmocked API request blocked' } });
    if (u.hostname === 'tile.openstreetmap.org') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#062544"/></svg>' });
    if (u.origin === 'http://127.0.0.1:4322') return route.continue();
    return route.abort('blockedbyclient');
  });
}
export async function assertReady(page: Page) {
  if (await page.locator('html[data-private]').count()) await expect(page.locator('html')).toHaveAttribute('data-auth-state', 'ready');
  await page.locator('astro-island').evaluateAll(async islands => {
    await Promise.all(islands.map(el => el.hasAttribute('ssr') ? new Promise<void>(resolve => el.addEventListener('astro:hydrate', () => resolve(), { once: true })) : Promise.resolve()));
  });
}
