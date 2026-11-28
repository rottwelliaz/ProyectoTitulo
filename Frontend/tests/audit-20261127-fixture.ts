import { test as base } from '@playwright/test';
import { protect } from './audit-20261127-safety';
export * from '@playwright/test';
export const test = base.extend({
  context: async ({ context }, use) => { await protect(context); await use(context); },
});
