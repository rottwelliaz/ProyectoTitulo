import type { Page } from '@playwright/test';

// Keep automated map interaction off the community OpenStreetMap tile servers.
export async function mockMapTiles(page: Page) {
  await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#062544"/></svg>',
  }));
}
