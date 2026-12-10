require('./security-env.cjs');
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const url = process.env.SCHEDULE_TEST_DATABASE_URL;
if (url) {
  if (new URL(url).pathname !== '/schedule_tests') throw Error('Only disposable schedule_tests is allowed');
  process.env.DATABASE_URL = url;
}
describe('estadísticas profesionales con PostgreSQL y HTTP reales', { skip: !url }, () => {
  require('ts-node/register');
  const prisma = require('../src/config/prisma').default;
  const { professionalStatistics } = require('../src/services/professionalStatistics');
  const { businessRange, slotInstant } = require('../src/services/businessTime');
  const express = require('express'), jwt = require('jsonwebtoken');
  let server, base, sequence = 0, client;
  const now = new Date('2026-12-31T23:00:00Z');
  const user = rol => prisma.user.create({ data: { nombre: 'Statistics', rol, aprobado: true, email: `statistics-${process.pid}-${Date.now()}-${sequence++}@test.invalid`, password: 'unused' } });
  const fixture = async () => {
    const owner = await user('barbero');
    const profile = await prisma.barberProfile.create({ data: { usuarioId: owner.id } });
    const service = await prisma.service.create({ data: { perfilBarberoId: profile.id, nombre_servicio: 'Corte actual', precio: 99000 } });
    return { owner, profile, service };
  };
  const seed = (f, overrides = {}) => prisma.cita.create({ data: { barberoId: f.profile.id, clienteId: client.id, servicioId: f.service.id,
    fecha_hora: slotInstant('2026-06-15', '10:00'), estado: 'finalizada', duracionReservada: 30, nombreServicioReservado: 'Corte histórico', precioReservado: 10000, ...overrides } });
  const calculate = (f, from = '2026-06-15', to = from, at = now) => professionalStatistics(f.profile.id, businessRange(from).start, businessRange(to).end, at);
  const request = async (account, query = 'desde=2026-06-15&hasta=2026-06-15') => {
    const response = await fetch(`${base}/estadisticas?${query}`, { headers: account ? { Authorization: 'Bearer ' + jwt.sign({ id: account.id, rol: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {} });
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
  };
  before(async () => {
    client = await user('cliente');
    const app = express(); app.use(express.json()); app.use(require('../src/routes/profesional').default);
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }); base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await prisma.$disconnect(); });

  test('realizadas: finalizada o confirmada con asistencia positiva, sin duplicar reseña ni historial', async () => {
    const f = await fixture();
    const done = await seed(f);
    await prisma.citaCambioEstado.createMany({ data: [0, 1].map(() => ({ citaId: done.id, estadoNuevo: 'finalizada', responsableId: f.owner.id })) });
    await prisma.clientAttendance.create({ data: { citaId: done.id, clienteId: client.id, asistio: true } });
    await prisma.review.create({ data: { citaId: done.id, clienteId: client.id, barberoId: f.profile.id, puntuacion: 5, comentario: '' } });
    const confirmed = await seed(f, { estado: 'confirmada', precioReservado: 7000 });
    await prisma.clientAttendance.create({ data: { citaId: confirmed.id, clienteId: client.id, asistio: true } });
    for (const estado of ['pendiente', 'cancelada', 'rechazada', 'inasistencia', 'confirmada']) await seed(f, { estado });
    for (const estado of ['confirmada', 'finalizada']) {
      const denied = await seed(f, { estado });
      await prisma.clientAttendance.create({ data: { citaId: denied.id, clienteId: client.id, asistio: false } });
    }
    await prisma.cita.create({ data: { barberoId: f.profile.id, estado: 'disponible', fecha_hora: slotInstant('2026-06-15', '08:00'), disponibleHasta: slotInstant('2026-06-15', '09:00') } });
    const data = await calculate(f);
    assert.equal(data.total, 9); assert.equal(data.resumen.totalAtenciones, 2);
    assert.equal(data.resumen.ingresosReferenciales, 17000); assert.equal(data.resumen.ingresoPromedio, 8500);
    assert.equal(data.servicios[0].atenciones, 2); assert.equal(data.ingresos.reduce((s, i) => s + i.atenciones, 0), 2);
    assert.equal((await prisma.cita.findUnique({ where: { id: confirmed.id } })).estado, 'confirmada');
  });
  test('excluye futuras, intervalos aún en curso y citas sin duración verificable', async () => {
    const f = await fixture(), at = slotInstant('2026-06-15', '10:29');
    await seed(f); await seed(f, { duracionReservada: null });
    await assert.rejects(() => seed(f, { duracionReservada: 0 }), /Cita_duration_positive/);
    await seed(f, { fecha_hora: slotInstant('2026-06-15', '11:00') });
    assert.equal((await calculate(f, undefined, undefined, at)).resumen.totalAtenciones, 0);
    assert.equal((await calculate(f, undefined, undefined, slotInstant('2026-06-15', '10:30'))).resumen.totalAtenciones, 1);
  });
  test('precio histórico inmutable ante cambio de precio, nombre, desactivación y retiro del catálogo', async () => {
    const f = await fixture(); await seed(f);
    const before = await calculate(f);
    await prisma.service.update({ where: { id: f.service.id }, data: { precio: 200000, nombre_servicio: 'Otro nombre', activo: false } });
    const after = await calculate(f);
    assert.deepEqual(after, before); assert.equal(after.servicios[0].nombre, 'Corte histórico'); assert.equal(after.resumen.ingresosReferenciales, 10000);
    await seed(f, { servicioId: null, nombreServicioReservado: 'Servicio retirado', precioReservado: 5000 });
    assert.equal((await calculate(f)).servicios.find(i => i.nombre === 'Servicio retirado').ingresosReferenciales, 5000);
  });
  test('sin precio guardado no inventa el precio actual; cero es un precio válido y promedio excluye faltantes', async () => {
    const f = await fixture(); await seed(f, { precioReservado: null }); await seed(f, { precioReservado: 0 }); await seed(f);
    const data = await calculate(f);
    assert.equal(data.resumen.totalAtenciones, 3); assert.equal(data.resumen.atencionesSinPrecio, 1);
    assert.equal(data.resumen.ingresosReferenciales, 10000); assert.equal(data.resumen.ingresoPromedio, 5000);
    assert.equal(data.servicios[0].atencionesSinPrecio, 1); assert.equal(data.ingresos.find(i => i.atenciones).atencionesSinPrecio, 1);
  });
  test('agrupa tipos por identificador aunque cambie el nombre; conserva huérfanos y marca empates', async () => {
    const f = await fixture(); await seed(f); await seed(f, { nombreServicioReservado: 'Corte renovado' });
    await seed(f, { servicioId: null, nombreServicioReservado: 'Barba' }); await seed(f, { servicioId: null, nombreServicioReservado: 'Barba' });
    await seed(f, { servicioId: null, nombreServicioReservado: null, precioReservado: null });
    const data = await calculate(f);
    assert.equal(data.servicios.length, 3); assert.equal(data.servicios.filter(i => i.masSolicitado).length, 2);
    assert.equal(data.resumen.servicioMasSolicitado.empatado, true); assert.equal(data.servicios.find(i => i.nombre === 'Servicio histórico sin nombre').atenciones, 1);
  });
  test('hora, día y mes suman lo mismo; rellena ceros y admite el año bisiesto completo', async () => {
    const f = await fixture(); await seed(f);
    for (const [from, to, grouping, length] of [['2026-06-15', '2026-06-15', 'hora', 24], ['2026-06-15', '2026-06-21', 'dia', 7], ['2026-06-01', '2026-06-30', 'dia', 30], ['2026-01-01', '2026-12-31', 'mes', 12]]) {
      const data = await calculate(f, from, to); assert.equal(data.agrupacion, grouping); assert.equal(data.ingresos.length, length);
      assert.equal(data.ingresos.reduce((s, i) => s + i.ingresosReferenciales, 0), data.resumen.ingresosReferenciales);
      assert.equal(data.ingresos.filter(i => i.atenciones).length, 1);
    }
    assert.equal((await calculate(f, '2024-01-01', '2024-12-31')).ingresos.length, 12);
  });
  test('límites civiles de Santiago en cambio de horario: no usa UTC ni fecha de confirmación tardía', async () => {
    const f = await fixture(), { start, end } = businessRange('2026-09-06');
    assert.equal(+end - +start, 23 * 3600000);
    await seed(f, { fecha_hora: new Date(+start - 1) }); await seed(f, { fecha_hora: start }); await seed(f, { fecha_hora: end });
    const confirmed = await seed(f, { fecha_hora: new Date(+end - 1800000), estado: 'confirmada' });
    await prisma.clientAttendance.create({ data: { citaId: confirmed.id, clienteId: client.id, asistio: true, fecha_confirmacion: new Date('2026-12-15T12:00:00Z') } });
    const data = await calculate(f, '2026-09-06'); assert.equal(data.resumen.totalAtenciones, 2);
    assert.equal(data.ingresos.find(i => i.etiqueta === '01:00').atenciones, 1);
    assert.equal(data.ingresos.find(i => i.etiqueta === '23:00').atenciones, 1);
  });
  test('hora repetida de invierno conserva ambas atenciones sin duplicar el total', async () => {
    const f = await fixture(), { start, end } = businessRange('2026-04-04');
    assert.equal(+end - +start, 25 * 3600000);
    await seed(f, { fecha_hora: new Date(+end - 90 * 60000) }); await seed(f, { fecha_hora: new Date(+end - 30 * 60000) });
    const data = await calculate(f, '2026-04-04'); assert.equal(data.resumen.totalAtenciones, 2);
    assert.equal(data.ingresos.find(i => i.etiqueta === '23:00').atenciones, 2);
  });
  test('HTTP privado: rechaza otro identificador, fechas inválidas, inyección, roles y cuentas no autorizadas', async () => {
    const f = await fixture(), other = await fixture(); await seed(f); await seed(other, { precioReservado: 123456 });
    const own = await request(f.owner); assert.equal(own.status, 200); assert.equal(own.body.resumen.ingresosReferenciales, 10000); assert.equal(own.cache, 'no-store');
    assert.equal(JSON.stringify(own.body).includes('123456'), false);
    assert.equal((await request(null)).status, 401); assert.equal((await request(client)).status, 403); assert.equal((await request(await user('admin'))).status, 403);
    await prisma.user.update({ where: { id: other.owner.id }, data: { aprobado: false } }); assert.equal((await request(other.owner)).status, 403);
    for (const query of ['', 'desde=0000-01-01&hasta=0000-01-31', 'desde=2026-02-30&hasta=2026-03-01', 'desde=2026-07-01&hasta=2026-06-01', 'desde=2026-01-01&hasta=2028-01-01', 'desde[]=2026-06-15&hasta=2026-06-15', 'desde=2026-06-15&hasta=2026-06-15&barberoId=2', "desde=2026-06-15';DROP TABLE Cita;&hasta=2026-06-15"])
      assert.equal((await request(f.owner, query)).status, 400, query);
  });
  test('sin datos: ceros, sin servicio ficticio y serie vacía de actividad', async () => {
    const f = await fixture(), data = await calculate(f);
    assert.equal(data.total, 0); assert.equal(data.resumen.totalAtenciones, 0); assert.equal(data.resumen.ingresosReferenciales, 0); assert.equal(data.resumen.ingresoPromedio, 0);
    assert.equal(data.resumen.servicioMasSolicitado, null); assert.deepEqual(data.servicios, []); assert.ok(data.ingresos.every(i => i.atenciones === 0 && i.ingresosReferenciales === 0));
  });
});
