require('./security-env.cjs');
const { describe, test, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const url = process.env.SCHEDULE_TEST_DATABASE_URL;
if (url) {
  const target = new URL(url);
  if (target.pathname !== '/schedule_tests' || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) throw Error('Only local schedule_tests allowed');
  process.env.DATABASE_URL = url;
}
describe('bloqueo de jornada con PostgreSQL real', { skip: !url }, () => {
  require('ts-node/register');
  const express = require('express'), jwt = require('jsonwebtoken');
  const prisma = require('../src/config/prisma').default;
  const { slotInstant, businessRange } = require('../src/services/businessTime');
  const day = '2035-01-15', next = '2035-01-16';
  const at = (time, date = day) => slotInstant(date, time);
  const baseNow = +at('08:00');
  let base, server, sequence = 0;
  const actor = rol => prisma.user.create({ data: { nombre: 'Jornada prueba', email: `day-block-${process.pid}-${sequence++}@test.invalid`, password: 'unused', rol } });
  const request = async (user, path, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json',
      ...(user ? { Authorization: 'Bearer ' + jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  async function fixture() {
    const owner = await actor('barbero'), client = await actor('cliente');
    const profile = await prisma.barberProfile.create({ data: { usuarioId: owner.id, requiereComprobante: false } });
    const service = await prisma.service.create({ data: { perfilBarberoId: profile.id, nombre_servicio: 'Corte', precio: 10000 } });
    const slots = [];
    for (const date of [day, next]) for (const time of ['09:00', '09:30', '10:00', '10:30']) {
      slots.push(await prisma.cita.create({ data: { barberoId: profile.id, fecha_hora: at(time, date), disponibleHasta: new Date(+at(time, date) + 1800000) } }));
    }
    await prisma.agendaSemana.create({ data: { barberoId: profile.id, inicio: businessRange(day).start,
      configuracion: { startTime: '09:00', endTime: '11:00', blockMinutes: 30 } } });
    return { owner, client, profile, service, slots };
  }
  const preview = (f, date = day) => request(f.owner, `/profesional/bloqueos/jornada?fecha=${date}`);
  const change = async (f, method = 'POST', date = day) => {
    const current = await preview(f, date);
    return request(f.owner, '/profesional/bloqueos/jornada', method, { fecha: date, revision: current.body.revision });
  };
  const blocks = f => prisma.agendaBloqueo.findMany({ where: { barberoId: f.profile.id }, orderBy: { id: 'asc' } });
  const rows = f => prisma.cita.findMany({ where: { barberoId: f.profile.id }, orderBy: { id: 'asc' } });
  const book = (f, index = 0) => request(f.client, `/citas/${f.slots[index].id}/agendar`, 'PATCH', { servicioId: f.service.id });
  const calendar = (f, date = day) => request(f.owner, `/profesional/calendario?desde=${date}&hasta=${date}`);
  before(async () => {
    mock.timers.enable({ apis: ['Date'], now: baseNow });
    const app = express(); app.use(express.json());
    for (const route of ['profesional', 'citas', 'auth', 'servicios', 'lugartrabajo']) app.use('/' + route, require('../src/routes/' + route).default);
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { mock.timers.reset(); if (server) await new Promise(resolve => server.close(resolve)); await prisma.$disconnect(); });

  test('bloquea, persiste al releer, impide reservas y no cambia otros días ni disponibilidad almacenada', async () => {
    const f = await fixture(), before = await rows(f), otherDay = (await calendar(f, next)).body;
    assert.equal((await change(f)).status, 200);
    assert.deepEqual(await rows(f), before);
    assert.equal((await blocks(f)).length, 1);
    assert.equal((await blocks(f))[0].origen, `jornada:${day}`);
    assert.equal((await calendar(f)).body.disponibilidad.length, 0);
    assert.deepEqual((await calendar(f, next)).body, otherDay);
    assert.equal((await book(f)).status, 409);
    const available = await request(f.client, `/citas/disponibilidad/${f.profile.id}?fecha=${day}&servicioId=${f.service.id}`);
    assert.equal(available.status, 200); assert.equal(available.body.citas.length, 0);
    assert.equal((await change(f, 'DELETE')).status, 200);
    assert.deepEqual(await rows(f), before);
    assert.equal((await blocks(f)).length, 0);
    assert.equal((await calendar(f)).body.disponibilidad.length, 1);
    assert.equal((await book(f)).status, 200);
  });

  test('conserva reservas, estados, comprobantes, historial y correos; excluye sus intervalos', async () => {
    const f = await fixture();
    for (const [index, estado] of ['pendiente', 'confirmada', 'cancelada', 'finalizada', 'rechazada', 'inasistencia'].entries()) {
      const appointment = await prisma.cita.create({ data: { barberoId: f.profile.id, clienteId: f.client.id, servicioId: f.service.id,
        fecha_hora: at(index % 2 ? '10:00' : '09:00'), duracionReservada: 30, estado,
        comprobanteTransferencia: 'comprobante-conservar', comprobanteNombre: 'transferencia.png' } });
      await prisma.citaCambioEstado.create({ data: { citaId: appointment.id, estadoNuevo: estado } });
      await prisma.appointmentEmail.createMany({ data: [{ citaId: appointment.id, kind: 'booking', audience: 'cliente', appointmentAt: appointment.fecha_hora, dueAt: appointment.fecha_hora }], skipDuplicates: true });
    }
    const before = await rows(f);
    const audit = () => prisma.citaCambioEstado.findMany({ where: { cita: { barberoId: f.profile.id } }, orderBy: { id: 'asc' } });
    const mail = () => prisma.appointmentEmail.findMany({ where: { cita: { barberoId: f.profile.id } }, orderBy: { id: 'asc' } });
    const initialAudit = await audit(), initialMail = await mail();
    assert.equal((await preview(f)).body.reservasExistentes, 2);
    assert.equal((await change(f)).status, 200);
    assert.deepEqual((await blocks(f)).map(b => [b.inicio, b.fin]).sort((a,b) => a[0]-b[0]), [[at('09:30'), at('10:00')], [at('10:30'), at('11:00')]]);
    assert.equal((await change(f, 'DELETE')).status, 200);
    assert.deepEqual(await rows(f), before); assert.deepEqual(await audit(), initialAudit); assert.deepEqual(await mail(), initialMail);
  });

  test('desbloquea solamente la jornada y conserva bloqueos individuales, descansos y otras jornadas', async () => {
    const f = await fixture();
    const individual = await prisma.agendaBloqueo.create({ data: { barberoId: f.profile.id, inicio: at('09:00'), fin: at('09:30'), tipo: 'bloqueado', origen: 'agenda' } });
    const rest = await prisma.agendaBloqueo.create({ data: { barberoId: f.profile.id, inicio: at('10:00'), fin: at('10:30'), tipo: 'descanso' } });
    assert.equal((await change(f)).status, 200); assert.equal((await change(f, 'POST', next)).status, 200);
    const other = (await blocks(f)).filter(b => b.origen === `jornada:${next}`);
    assert.equal((await change(f, 'DELETE')).status, 200);
    assert.deepEqual(await blocks(f), [individual, rest, ...other].sort((a,b) => a.id.localeCompare(b.id)));
    assert.equal((await book(f, 0)).status, 409); assert.equal((await book(f, 2)).status, 409);
    assert.equal((await book(f, 1)).status, 200);
  });

  test('solicitudes repetidas y simultáneas no duplican bloqueos', async () => {
    const f = await fixture(), current = (await preview(f)).body;
    const responses = await Promise.all(Array.from({ length: 5 }, () => request(f.owner, '/profesional/bloqueos/jornada', 'POST', { fecha: day, revision: current.revision })));
    assert.equal(responses.filter(r => r.status === 200).length, 1); assert.equal(responses.filter(r => r.status === 409).length, 4);
    const before = await blocks(f);
    assert.equal((await change(f)).body.modificados, 0); assert.deepEqual(await blocks(f), before);
    const undo = await Promise.all([change(f, 'DELETE'), change(f, 'DELETE')]);
    assert(undo.every(r => [200,409].includes(r.status))); assert.equal((await blocks(f)).length, 0);
  });

  test('una reserva que llega después de la confirmación invalida la revisión', async () => {
    const f = await fixture(), current = (await preview(f)).body;
    const booked = await book(f); assert.equal(booked.status, 200);
    const reservationBefore = await prisma.cita.findUnique({ where: { id: booked.body.id } });
    const response = await request(f.owner, '/profesional/bloqueos/jornada', 'POST', { fecha: day, revision: current.revision });
    assert.equal(response.status, 409); assert.equal((await blocks(f)).length, 0);
    assert.equal((await preview(f)).body.reservasExistentes, 1); assert.equal((await change(f)).status, 200);
    assert.deepEqual(await prisma.cita.findUnique({ where: { id: booked.body.id } }), reservationBefore);
    assert.equal((await prisma.cita.findUnique({ where: { id: booked.body.id } })).estado, 'confirmada');
  });

  test('reserva simultánea y bloqueo se serializan y nunca se superponen', async () => {
    const f = await fixture(), current = (await preview(f)).body;
    const [blocked, booked] = await Promise.all([
      request(f.owner, '/profesional/bloqueos/jornada', 'POST', { fecha: day, revision: current.revision }), book(f),
    ]);
    assert.deepEqual([blocked.status, booked.status].sort(), [200,409]);
    if (booked.status === 200) assert.equal((await blocks(f)).length, 0);
    else assert.equal((await prisma.cita.findUnique({ where: { id: f.slots[0].id } })).estado, 'disponible');
  });

  test('permisos, calendario propio, fechas inválidas y campos adicionales', async () => {
    const f = await fixture(), rival = await fixture(), current = (await preview(f)).body;
    assert.equal((await request(null, `/profesional/bloqueos/jornada?fecha=${day}`)).status, 401);
    assert.equal((await request(f.client, `/profesional/bloqueos/jornada?fecha=${day}`)).status, 403);
    assert.equal((await request(f.owner, '/profesional/bloqueos/jornada?fecha=2035-02-30')).status, 400);
    for (const method of ['POST', 'DELETE']) {
      assert.equal((await request(f.client, '/profesional/bloqueos/jornada', method, { fecha: day, revision: current.revision })).status, 403);
      assert.equal((await request(f.owner, '/profesional/bloqueos/jornada', method, { fecha: day, revision: current.revision, barberoId: rival.profile.id })).status, 400);
      assert.equal((await request(rival.owner, '/profesional/bloqueos/jornada', method, { fecha: day, revision: current.revision })).status, 409);
    }
    assert.equal((await blocks(f)).length, 0); assert.equal((await blocks(rival)).length, 0);
  });

  test('sin disponibilidad no inventa horarios ni elimina otros bloqueos', async () => {
    const owner = await actor('barbero');
    const profile = await prisma.barberProfile.create({ data: { usuarioId: owner.id } });
    const f = { owner, profile };
    assert.equal((await change(f)).body.modificados, 0); assert.equal((await blocks(f)).length, 0);
    assert.equal((await change(f, 'DELETE')).body.modificados, 0); assert.equal((await rows(f)).length, 0);
  });

  test('desbloquear hoy conserva el tramo histórico y libera el futuro', async t => {
    const f = await fixture(); assert.equal((await change(f)).status, 200);
    mock.timers.setTime(+at('09:15')); t.after(() => mock.timers.setTime(baseNow));
    assert.equal((await change(f, 'DELETE')).status, 200);
    assert.deepEqual((await blocks(f)).map(b => [b.inicio, b.fin]), [[at('09:00'), at('09:15')]]);
    assert.equal((await book(f, 1)).status, 200);
    assert.equal((await change(f, 'POST', '2035-01-14')).status, 409);
  });

  test('guardar semana conserva el origen de jornada y permite desbloquear después', async () => {
    const f = await fixture(), stale = (await request(f.owner, `/profesional/calendario?desde=${day}&hasta=2035-01-21`)).body;
    assert.equal((await change(f)).status, 200);
    const ownBlocks = await blocks(f);
    const body = { fechaInicio: day, revision: stale.revision, configuracion: stale.configuracion, bloqueos: [],
      bloques: (await rows(f)).map(w => ({ inicio: w.fecha_hora.toISOString(), fin: w.disponibleHasta.toISOString() })) };
    assert.equal((await request(f.owner, '/citas/disponibilidad/semana', 'PUT', body)).status, 409);
    body.revision = (await request(f.owner, `/profesional/calendario?desde=${day}&hasta=2035-01-21`)).body.revision;
    assert.equal((await request(f.owner, '/citas/disponibilidad/semana', 'PUT', body)).status, 200);
    assert.deepEqual(await blocks(f), ownBlocks);
    assert.equal((await change(f, 'DELETE')).status, 200); assert.equal((await calendar(f)).body.disponibilidad.length, 1);
  });

  test('una ventana larga ya iniciada permite bloquear solo el futuro', async t => {
    const owner = await actor('barbero');
    const profile = await prisma.barberProfile.create({ data: { usuarioId: owner.id } });
    const f = { owner, profile };
    const window = await prisma.cita.create({ data: { barberoId: profile.id, fecha_hora: at('09:00'), disponibleHasta: at('11:00') } });
    mock.timers.setTime(+at('09:15')); t.after(() => mock.timers.setTime(baseNow));
    assert.equal((await change(f)).status, 200);
    const stored = await blocks(f);
    assert.equal(stored.length, 1); assert.equal(+stored[0].inicio, +at('09:15') + 1); assert.equal(+stored[0].fin, +at('11:00'));
    assert.deepEqual(await prisma.cita.findUnique({ where: { id: window.id } }), window);
  });

  test('desbloquear en el instante de inicio no crea un intervalo de duración cero', async t => {
    const f = await fixture(); assert.equal((await change(f)).status, 200);
    mock.timers.setTime(+at('09:00')); t.after(() => mock.timers.setTime(baseNow));
    assert.equal((await change(f, 'DELETE')).status, 200); assert.equal((await blocks(f)).length, 0);
  });

  test('ventanas que cruzan medianoche se limitan al día civil, incluso en cambios de hora', async () => {
    for (const date of ['2035-04-07', '2035-09-02']) {
      const owner = await actor('barbero');
      const profile = await prisma.barberProfile.create({ data: { usuarioId: owner.id } });
      const f = { owner, profile }, { start, end } = businessRange(date);
      const window = await prisma.cita.create({ data: { barberoId: profile.id, fecha_hora: new Date(+start - 3600000), disponibleHasta: new Date(+end + 3600000) } });
      assert.equal((await change(f, 'POST', date)).status, 200);
      assert.deepEqual((await blocks(f)).map(b => [b.inicio, b.fin]), [[start, end]]);
      assert.deepEqual(await prisma.cita.findUnique({ where: { id: window.id } }), window);
      assert.equal((await change(f, 'DELETE', date)).status, 200); assert.equal((await blocks(f)).length, 0);
    }
  });

  test('navegador, API y PostgreSQL: bloqueo, recarga y desbloqueo conservan cita y bloqueo individual', { skip: !process.env.CALENDAR_TEST_FRONTEND_URL, timeout: 60000 }, async () => {
    const { chromium, expect } = require('../../Frontend/node_modules/@playwright/test');
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const f = await fixture();
      const appointment = await prisma.cita.create({ data: { barberoId: f.profile.id, clienteId: f.client.id,
        servicioId: f.service.id, fecha_hora: at('09:30'), duracionReservada: 30, estado: 'confirmada',
        comprobanteTransferencia: 'comprobante-original', comprobanteNombre: 'original.png' } });
      const individual = await prisma.agendaBloqueo.create({ data: { barberoId: f.profile.id, inicio: at('10:00'), fin: at('10:30'), origen: 'agenda' } });
      const before = await rows(f);
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      await page.clock.setFixedTime(new Date(baseNow));
      await page.addInitScript(token => localStorage.setItem('token', token), jwt.sign({ id: f.owner.id }, process.env.JWT_SECRET, { expiresIn: '1h' }));
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: base + url.pathname.replace(/^\/api/, '') + url.search });
        await route.fulfill({ response });
      });
      await page.goto(process.env.CALENDAR_TEST_FRONTEND_URL + '/perfil-profesional#organizacion');
      const first = page.locator('#disponibilidad-profesional .calendar-day').first();
      await first.getByRole('button', { name: /^Bloquear día:/ }).click();
      await expect(page.locator('.swal2-html-container')).toContainText('previamente registrada');
      await page.getByRole('button', { name: 'Confirmar bloqueo', exact: true }).click();
      await expect(first.getByRole('button', { name: /^Desbloquear día:/ })).toBeEnabled();
      await expect(first.locator('.is-booking')).toHaveCount(3); await expect(first.locator('.is-reserved')).toHaveCount(1);
      assert.equal((await book(f)).status, 409);
      await page.reload(); await expect(first.getByRole('button', { name: /^Desbloquear día:/ })).toBeEnabled();
      await first.getByRole('button', { name: /^Desbloquear día:/ }).click();
      await page.getByRole('button', { name: 'Confirmar desbloqueo', exact: true }).click();
      await expect(first.getByRole('button', { name: /^Bloquear día:/ })).toBeEnabled();
      await expect(first.locator('.is-booking')).toHaveCount(1); await expect(first.locator('.is-available')).toHaveCount(2);
      assert.deepEqual(await rows(f), before); assert.deepEqual(await blocks(f), [individual]);
      assert.deepEqual(await prisma.cita.findUnique({ where: { id: appointment.id } }), appointment);
    } finally { await browser.close(); }
  });
});
