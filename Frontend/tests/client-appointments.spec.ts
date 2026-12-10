import { test, expect } from '@playwright/test';
import { qualityFixture, ready } from './quality-fixture';
import { fulfillDataTable } from './datatable-fixture';
import AxeBuilder from '@axe-core/playwright';

for (const theme of ['original', 'light', 'dark']) {
  for (const width of [1366, 390, 320]) {
    test(`Mis citas conserva el panel en ${theme} a ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await qualityFixture(page, 'cliente', theme);
      const appointmentRequests: string[] = [];
      page.on('request', request => {
        if (request.url().includes('/citas/cliente/mias')) appointmentRequests.push(request.url());
      });
      await ready(page, '/perfil');
      await expect(page.locator('#profile-form')).toBeVisible();
      await expect(page.locator('#client-appointments-card')).toHaveCount(0);
      expect(appointmentRequests).toHaveLength(0);

      const nav = page.locator('.profile-nav');
      await expect(nav.getByRole('link')).toHaveText(['Perfil', 'Ver barberos', 'Mis citas', 'Configuración', 'Mensajes']);
      await nav.getByRole('link', { name: 'Mis citas', exact: true }).click();
      await expect(page).toHaveURL(/\/mis-citas\/?$/);
      await expect(page.getByRole('heading', { name: 'Mis citas', exact: true, level: 1 })).toBeVisible();
      await expect(page.locator('.profile-nav a[aria-current="page"]')).toHaveText('Mis citas');
      await expect(page.locator('.profile-sidebar')).toBeVisible();
      await expect(page.locator('#profile-form, #profile-photo-input, #password-change-form, #professional-application')).toHaveCount(0);
      await expect(page.locator('#client-appointments-list .dt-info')).toContainText('de 0 registros');
      await expect(page.locator('#client-appointments-list .dt-length select')).toHaveValue('10');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-auth-state', 'ready');
      await expect(page.locator('.profile-nav a[aria-current="page"]')).toHaveText('Mis citas');
      await expect(page.locator('#client-appointments-list .dt-info')).toContainText('de 0 registros');
      await page.screenshot({ path: info.outputPath('mis-citas.png'), fullPage: true });
      await page.getByRole('link', { name: 'Reservar otra hora', exact: true }).click();
      await expect(page).toHaveURL(/\/barberos\/?$/);

      await ready(page, '/mis-citas');
      await page.locator('.profile-nav').getByRole('link', { name: 'Perfil', exact: true }).click();
      await expect(page.locator('#profile-form')).toBeVisible();
      await expect(page.locator('#client-appointments-list')).toHaveCount(0);
      await page.locator('.profile-nav').getByRole('link', { name: 'Configuración', exact: true }).click();
      await expect(page.locator('.profile-nav a[href="/mis-citas"]')).toBeVisible();
      await page.locator('.profile-nav').getByRole('link', { name: 'Mensajes', exact: true }).click();
      if (width <= 1180) await page.getByRole('button', { name: 'Abrir menú principal', exact: true }).click();
      await expect(page.locator('.profile-nav a[aria-current="page"]')).toHaveText('Mensajes');
      await page.locator('.profile-nav').getByRole('link', { name: 'Mis citas', exact: true }).click();
      await expect(page.locator('#client-appointments-list .dt-info')).toContainText('de 0 registros');
    });
  }
}

// The list does not expose ClientAttendance: the review link must keep opening
// the existing confirmation flow, rather than claiming attendance is confirmed.
const appointments = [
  { id: 'pending', estado: 'pendiente', fecha_hora: '2030-01-08T15:00:00Z' },
  { id: 'confirmed', estado: 'confirmada', fecha_hora: '2030-01-08T16:00:00Z' },
  { id: 'cancelled', estado: 'cancelada' },
  { id: 'finished', estado: 'finalizada' },
  { id: 'reviewed', estado: 'finalizada' },
  { id: 'attendance', estado: 'confirmada' },
  { id: 'no-duration', estado: 'confirmada', duracionReservada: null },
  { id: 'rejected', estado: 'rechazada' },
  { id: 'absent', estado: 'inasistencia' },
].map(item => ({
  fecha_hora: '2030-01-06T15:00:00Z', duracionReservada: 60,
  barbero: { usuario: { nombre: 'Profesional de prueba' }, lugarTrabajo: { nombre_barberia: 'Conce Barber Club' } },
  servicio: { nombre_servicio: 'Corte y perfilado de barba' },
  ...item,
}));

for (const theme of ['original', 'light', 'dark']) {
  for (const width of [1920, 1366, 768, 390, 360]) {
    test(`Tarjetas con estados y reseñas en ${theme} a ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: width > 1000 ? 1080 : 844 });
      await qualityFixture(page, 'cliente', theme);
      await page.route('**/api/citas/cliente/resenas', route => route.fulfill({ json: [{ citaId: 'reviewed' }] }));
      await page.route('**/api/citas/cliente/mias?*', route => fulfillDataTable(route, { json: appointments }));
      await ready(page, '/mis-citas');

      const cards = page.locator('.client-appointment-item');
      await expect(cards).toHaveCount(appointments.length);
      await expect(page.locator('.client-appointment-cancel')).toHaveCount(2);
      await expect(page.getByRole('link', { name: 'Reseña', exact: true })).toHaveCount(2);
      await expect(page.locator('.client-appointment-reviewed')).toHaveText('✓ Reseña enviada');
      await expect(page.locator('a[href="/resena?cita=reviewed"], a[href="/resena?cita=no-duration"], a[href="/resena?cita=cancelled"]')).toHaveCount(0);
      await expect(page.locator('.client-appointment-status')).toHaveCount(appointments.length);
      const geometry = await cards.evaluateAll(nodes => nodes.map(card => {
        const bounds = card.getBoundingClientRect();
        const actions = card.querySelector<HTMLElement>('.client-appointment-actions')!;
        const status = actions.firstElementChild!.getBoundingClientRect();
        return {
          height: bounds.height, statusWidth: status.width,
          right: actions.getBoundingClientRect().right,
          statusFirst: actions.firstElementChild!.classList.contains('client-appointment-status'),
          contained: [...card.querySelectorAll<HTMLElement>('div, a, button, span, strong, small')].every(element => {
            const rect = element.getBoundingClientRect();
            return rect.left >= bounds.left && rect.right <= bounds.right + 1 && rect.bottom <= bounds.bottom + 1 && element.scrollWidth <= element.clientWidth + 1;
          }),
        };
      }));
      expect(geometry.every(card => card.contained && card.statusFirst)).toBe(true);
      expect(Math.max(...geometry.map(card => card.statusWidth)) - Math.min(...geometry.map(card => card.statusWidth))).toBeLessThan(1);
      const heights = geometry.map(card => card.height);
      const heightSpread = Math.max(...heights) - Math.min(...heights);
      // A DOMRect subtraction can carry floating-point noise below a thousandth of a CSS pixel.
      expect(Number(heightSpread.toFixed(3))).toBeLessThanOrEqual(52);
      if (width > 1000) expect(Math.max(...geometry.map(card => card.right)) - Math.min(...geometry.map(card => card.right))).toBeLessThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      const review = page.getByRole('link', { name: 'Reseña', exact: true }).first();
      await review.focus();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('link', { name: 'Reseña', exact: true }).last()).toBeFocused();
      expect(await review.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      await review.focus();
      expect(await review.evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe('none');

      const accessibility = await new AxeBuilder({ page }).include('.client-appointment-item')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(accessibility.violations).toEqual([]);
      await review.evaluate(element => (element as HTMLElement).blur());
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: info.outputPath('mis-citas-estados.png'), fullPage: true });

      // Content may grow naturally without clipping or widening the card.
      await cards.first().locator('.client-appointment-detail strong').evaluate(element => {
        element.textContent = 'Servicio personalizado con nombre extenso y asesoría de estilo para el cliente';
      });
      expect(await cards.first().evaluate(card => card.scrollWidth <= card.clientWidth)).toBe(true);
    });
  }
}
