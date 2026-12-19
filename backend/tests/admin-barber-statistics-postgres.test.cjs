require('./security-env.cjs');
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const url = process.env.SCHEDULE_TEST_DATABASE_URL;
if (url) {
  if (new URL(url).pathname !== '/schedule_tests') throw Error('Only disposable schedule_tests is allowed');
  process.env.DATABASE_URL = url;
}
describe('atenciones administrativas: PostgreSQL, JWT y HTTP reales', { skip: !url }, () => {
  require('ts-node/register');
  const prisma = require('../src/config/prisma').default;
  const { adminBarberStatistics } = require('../src/services/adminBarberStatistics');
  const { businessRange, slotInstant } = require('../src/services/businessTime');
  const express = require('express'), jwt = require('jsonwebtoken');
  let server, base, sequence = 0, client, admin;
  const now = new Date('2026-12-31T23:00:00Z');
  const user = rol => prisma.user.create({ data: { nombre: 'Admin statistics', rol, aprobado: true,
    email: `admin-statistics-${process.pid}-${Date.now()}-${sequence++}@test.invalid`, password: 'unused' } });
  const fixture = async () => {
    const owner = await user('barbero');
    const profile = await prisma.barberProfile.create({ data: { usuarioId: owner.id, bancoNroCuenta: 'private-bank-marker' } });
    const service = await prisma.service.create({ data: { perfilBarberoId: profile.id, nombre_servicio: 'Corte actual', precio: 40000 } });
    return { owner, profile, service };
  };
  const seed = (f, overrides = {}) => prisma.cita.create({ data: { barberoId: f.profile.id, clienteId: client.id, servicioId: f.service.id,
    fecha_hora: slotInstant('2026-06-15', '10:00'), estado: 'finalizada', duracionReservada: 30,
    nombreServicioReservado: 'Corte histórico', precioReservado: 10000, comprobanteNombre: 'private-proof-marker', ...overrides } });
  const calculate = (f, from = '2026-06-15', to = from, at = now) => adminBarberStatistics(f.profile.id, businessRange(from).start, businessRange(to).end, at);
  const request = async (account, path, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json',
      ...(account ? { Authorization: 'Bearer ' + jwt.sign({ id: account.id, rol: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: response.status === 204 ? null : await response.json(), cache: response.headers.get('cache-control') };
  };
  const endpoint = (f, query = 'desde=2026-06-15&hasta=2026-06-15') => `/usuarios/${f.owner.id}/atenciones?${query}`;
  before(async () => {
    client = await user('cliente'); admin = await user('admin');
    const app = express(); app.use(express.json());
    app.use('/usuarios', require('../src/routes/usuarios').default);
    app.use('/servicios', require('../src/routes/servicios').default);
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await prisma.$disconnect(); });

  test('aísla el barbero elegido usando User.id; respuesta sin datos personales de clientes, bancos ni comprobantes', async () => {
    const f = await fixture(), other = await fixture(); await seed(f); await seed(other, { precioReservado: 123456 });
    const response = await request(admin, endpoint(f));
    assert.equal(response.status, 200); assert.equal(response.cache, 'no-store');
    assert.equal(response.body.barbero.id, f.owner.id); assert.equal(response.body.resumen.totalAtenciones, 1);
    assert.deepEqual(response.body.resumen, { totalAtenciones: 1, montoTotal: 10000, comisionTotal: 200, atencionesSinPrecio: 0 });
    assert.deepEqual(Object.keys(response.body.atenciones[0]).sort(), ['comision', 'fecha', 'precio', 'servicio']);
    const json = JSON.stringify(response.body);
    for (const secret of [client.email, 'private-bank-marker', 'private-proof-marker', '123456', 'clienteId', 'password', 'estados']) assert.equal(json.includes(secret), false, secret);
    const second = await request(admin, endpoint(other)); assert.equal(second.body.resumen.montoTotal, 123456);
  });
  test('solo finalizadas o confirmadas con asistencia positiva; rechaza negativas y no duplica historial/reseñas', async () => {
    const f = await fixture(), done = await seed(f), confirmed = await seed(f, { estado: 'confirmada', precioReservado: 7000 });
    await prisma.clientAttendance.create({ data: { citaId: confirmed.id, clienteId: client.id, asistio: true } });
    await prisma.citaCambioEstado.createMany({ data: [0, 1].map(() => ({ citaId: done.id, estadoNuevo: 'finalizada', responsableId: f.owner.id })) });
    await prisma.review.create({ data: { citaId: confirmed.id, clienteId: client.id, barberoId: f.profile.id, puntuacion: 5, comentario: '' } });
    for (const estado of ['pendiente', 'confirmada', 'cancelada', 'rechazada', 'inasistencia']) await seed(f, { estado });
    for (const estado of ['confirmada', 'finalizada']) {
      const denied = await seed(f, { estado });
      await prisma.clientAttendance.create({ data: { citaId: denied.id, clienteId: client.id, asistio: false } });
    }
    const data = await calculate(f);
    assert.equal(data.resumen.totalAtenciones, 2); assert.equal(data.resumen.montoTotal, 17000); assert.equal(data.resumen.comisionTotal, 340);
    assert.equal(data.atenciones.length, 2); assert.equal(data.evolucion.reduce((s, i) => s + i.atenciones, 0), 2);
    assert.equal((await prisma.cita.findUnique({ where: { id: confirmed.id } })).estado, 'confirmada');
  });
  test('excluye futuras, en curso, duración desconocida y disponibilidad', async () => {
    const f = await fixture(); await seed(f); await seed(f, { duracionReservada: null });
    await seed(f, { fecha_hora: slotInstant('2026-06-15', '11:00') });
    await prisma.cita.create({ data: { barberoId: f.profile.id, estado: 'disponible', fecha_hora: slotInstant('2026-06-15', '08:00'), disponibleHasta: slotInstant('2026-06-15', '09:00') } });
    assert.equal((await calculate(f, undefined, undefined, slotInstant('2026-06-15', '10:29'))).resumen.totalAtenciones, 0);
    assert.equal((await calculate(f, undefined, undefined, slotInstant('2026-06-15', '10:30'))).resumen.totalAtenciones, 1);
    assert.equal((await calculate(f)).resumen.totalAtenciones, 2);
  });
  test('2 % individual redondeado al peso, suma de comisiones y coherencia entre detalle y servicios', async () => {
    const f = await fixture();
    for (const precioReservado of [1025, 1025, 10000, 0]) await seed(f, { precioReservado });
    await seed(f, { precioReservado: 5000, servicioId: null, nombreServicioReservado: 'Barba retirada' });
    const data = await calculate(f);
    assert.equal(data.resumen.montoTotal, 17050); assert.equal(data.resumen.comisionTotal, 342);
    assert.equal(data.atenciones.filter(i => i.precio === 1025).every(i => i.comision === 21), true);
    assert.equal(data.servicios.reduce((sum, i) => sum + i.comision, 0), data.resumen.comisionTotal);
    assert.equal(data.atenciones.reduce((sum, i) => sum + i.comision, 0), data.resumen.comisionTotal);
    assert.equal(data.servicios.find(i => i.nombre === 'Barba retirada').comision, 100);
  });
  test('editar y retirar servicio vía HTTP conserva precios guardados y deja los faltantes desconocidos', async () => {
    const f = await fixture(); await seed(f); const missing = await seed(f, { precioReservado: null });
    const before = await calculate(f);
    assert.equal((await request(f.owner, `/servicios/${f.service.id}`, 'PUT', { nombre_servicio: 'Corte nuevo', precio: 25000 })).status, 200);
    assert.deepEqual(await calculate(f), before);
    assert.equal((await prisma.cita.findUnique({ where: { id: missing.id } })).precioReservado, null);
    assert.equal((await request(f.owner, `/servicios/${f.service.id}`, 'DELETE')).status, 204);
    assert.deepEqual(await calculate(f), before);
    assert.equal(before.resumen.atencionesSinPrecio, 1); assert.equal(before.atenciones.find(i => i.precio === null).comision, null);
  });
  test('precios rellenados por migración antigua no se presentan como precios históricos verificados', async () => {
    const f = await fixture(), legacy = await seed(f);
    await prisma.citaCambioEstado.create({ data: { citaId: legacy.id, estadoNuevo: 'finalizada', origen: 'migracion' } });
    const data = await calculate(f);
    assert.deepEqual(data.resumen, { totalAtenciones: 1, montoTotal: 0, comisionTotal: 0, atencionesSinPrecio: 1 });
    assert.equal(data.atenciones[0].precio, null); assert.equal(data.atenciones[0].comision, null);
    assert.equal((await prisma.cita.findUnique({ where: { id: legacy.id } })).precioReservado, 10000);
  });
  test('filtra mes actual/anterior, mes elegido y rango inclusivo; agrupa por mes sin perder totales', async () => {
    const f = await fixture();
    for (const day of ['2026-05-31', '2026-06-01', '2026-06-15', '2026-06-30', '2026-07-01']) await seed(f, { fecha_hora: slotInstant(day, '10:00') });
    for (const [from, to, count] of [['2026-06-01', '2026-06-30', 3], ['2026-05-01', '2026-05-31', 1], ['2026-07-01', '2026-07-31', 1], ['2026-06-15', '2026-07-01', 3]]) {
      const data = (await request(admin, endpoint(f, `desde=${from}&hasta=${to}`))).body;
      assert.equal(data.resumen.totalAtenciones, count); assert.equal(data.resumen.comisionTotal, count * 200);
    }
    const annual = await calculate(f, '2026-01-01', '2026-12-31');
    assert.equal(annual.agrupacion, 'mes'); assert.equal(annual.evolucion.length, 12); assert.equal(annual.evolucion.reduce((s, i) => s + i.atenciones, 0), 5);
    assert.equal((await calculate(f, '2024-01-01', '2024-12-31')).evolucion.length, 12);
  });
  test('límites de Santiago y cambios de hora de 23/25 horas', async () => {
    for (const [day, hours] of [['2026-09-06', 23], ['2026-04-04', 25]]) {
      const f = await fixture(), { start, end } = businessRange(day);
      assert.equal(+end - +start, hours * 3600000);
      for (const fecha_hora of [new Date(+start - 1), start, new Date(+end - 1800000), end]) await seed(f, { fecha_hora });
      const data = await calculate(f, day); assert.equal(data.resumen.totalAtenciones, 2); assert.equal(data.evolucion[0].atenciones, 2);
    }
  });
  test('endpoint exige JWT y rol admin vigente en BD, incluso si el token afirma ser admin', async () => {
    const f = await fixture();
    assert.equal((await request(null, endpoint(f))).status, 401);
    assert.equal((await request(client, endpoint(f))).status, 403);
    assert.equal((await request(f.owner, endpoint(f))).status, 403);
    const disabled = await user('admin'); await prisma.user.update({ where: { id: disabled.id }, data: { activo: false } });
    assert.equal((await request(disabled, endpoint(f))).status, 403);
    assert.equal((await request(admin, `/usuarios/${client.id}/atenciones?desde=2026-06-15&hasta=2026-06-15`)).status, 404);
    assert.equal((await request(admin, '/usuarios/2147483646/atenciones?desde=2026-06-15&hasta=2026-06-15')).status, 404);
    assert.equal((await request(admin, '/usuarios/9007199254740991/atenciones?desde=2026-06-15&hasta=2026-06-15')).status, 400);
  });
  test('valida fechas, orden, límite anual, parámetros duplicados y ausencia de datos', async () => {
    const f = await fixture();
    for (const query of ['', 'desde=0000-01-01&hasta=0000-01-31', 'desde=2026-02-30&hasta=2026-03-01', 'desde=2026-07-01&hasta=2026-06-01', 'desde=2026-01-01&hasta=2028-01-01', 'desde[]=2026-06-15&hasta=2026-06-15', 'desde=2026-06-15&desde=2026-06-16&hasta=2026-06-16', 'desde=2026-06-15&hasta=2026-06-15&barberoId=2']) {
      assert.equal((await request(admin, endpoint(f, query))).status, 400, query);
    }
    const data = (await request(admin, endpoint(f))).body;
    assert.deepEqual(data.resumen, { totalAtenciones: 0, montoTotal: 0, comisionTotal: 0, atencionesSinPrecio: 0 });
    assert.deepEqual(data.servicios, []); assert.deepEqual(data.atenciones, []); assert.equal(data.evolucion.every(i => i.atenciones === 0), true);
  });
});
