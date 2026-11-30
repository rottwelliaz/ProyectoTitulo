require('./security-env.cjs');
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const databaseUrl = process.env.APPOINTMENT_MAIL_TEST_DATABASE_URL;
const schema = `review_privacy_${Date.now()}_${process.pid}`;
if (databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || !/^\/appointment_mail_tests_[a-z0-9_]+$/.test(url.pathname)) throw Error('Usa una base local desechable appointment_mail_tests_*');
  url.searchParams.set('schema', schema);
  process.env.DATABASE_URL = url.href;
}

describe('privacidad de reseñas: API y PostgreSQL reales en esquema aislado', { skip: !databaseUrl }, () => {
  require('ts-node/register');
  const express = require('express');
  const jwt = require('jsonwebtoken');
  const prisma = require('../src/config/prisma').default;
  let server, base, client, stranger, professional, barber, created = false, sequence = 0;
  const request = async (actor, endpoint, body) => {
    const response = await fetch(base + endpoint, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${jwt.sign({ id: actor.id }, process.env.JWT_SECRET, { expiresIn: '1h' })}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const createAppointment = async (asistio = true) => {
    const appointment = await prisma.cita.create({ data: {
      barberoId: barber.id, clienteId: client.id, estado: 'confirmada',
      fecha_hora: new Date(Date.UTC(2020, 0, ++sequence, 15)), duracionReservada: 60,
      nombreServicioReservado: 'Corte de prueba', precioReservado: 10000,
    } });
    await prisma.clientAttendance.create({ data: { citaId: appointment.id, clienteId: client.id, asistio } });
    return appointment;
  };
  before(async () => {
    await prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    const migration = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
      cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 60000, env: process.env,
    });
    assert.equal(migration.status, 0, migration.stderr);
    const user = (rol, nombre) => prisma.user.create({ data: { rol, nombre, email: `${rol}-${++sequence}@privacy.test.invalid`, password: 'test-only', aprobado: true } });
    client = await user('cliente', 'Cliente Autor'); stranger = await user('cliente', 'Otro Cliente'); professional = await user('barbero', 'Profesional');
    barber = await prisma.barberProfile.create({ data: { usuarioId: professional.id } });
    const app = express(); app.use(express.json());
    app.use('/api/citas', require('../src/routes/citas').default);
    app.use('/api/usuarios', require('../src/routes/usuarios').default);
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    // Only the unique schema created by this test, in the guarded disposable DB.
    if (created) await prisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await prisma.$disconnect();
  });
  test('5 pública + 4 privada + 5 sin comentario: promedio 4,67 y tres evaluaciones', async () => {
    const publicAppointment = await createAppointment(), privateAppointment = await createAppointment(), emptyAppointment = await createAppointment();
    for (const [appointment, body] of [
      [publicAppointment, { puntuacion: 5, comentario: 'Excelente atención pública', publicarComentario: true }],
      [privateAppointment, { puntuacion: 4, comentario: 'Texto privado que nunca debe salir', publicarComentario: false }],
      [emptyAppointment, { puntuacion: 5 }],
    ]) assert.equal((await request(client, `/api/citas/${appointment.id}/resena`, body)).status, 201);

    const visible = await request(null, `/api/usuarios/barberos/${barber.id}/resenas`);
    assert.equal(visible.status, 200); assert.equal(visible.body.total, 3);
    assert.equal(Number(visible.body.promedio.toFixed(2)), 4.67);
    assert.equal(visible.body.totalComentarios, 1); assert.equal(visible.body.items.length, 1);
    assert.equal(visible.body.items[0].comentario, 'Excelente atención pública');
    assert.doesNotMatch(JSON.stringify(visible.body), /Texto privado|Comentario privado/);
    const ratings = await request(null, '/api/usuarios/barberos/calificaciones');
    const summary = ratings.body.find(item => item.barberoId === barber.id);
    assert.equal(summary.total, 3); assert.equal(summary.promedio, visible.body.promedio);
    assert.doesNotMatch(JSON.stringify(ratings.body), /Texto privado/);
    const own = await request(client, `/api/citas/${privateAppointment.id}/resena`);
    assert.equal(own.body.resena.comentario, 'Texto privado que nunca debe salir');
    assert.equal(own.body.resena.publicarComentario, false);
    assert.equal((await request(stranger, `/api/citas/${privateAppointment.id}/resena`)).status, 404);
    assert.equal((await request(null, `/api/citas/${privateAppointment.id}/resena`)).status, 401);
    assert.equal((await request(client, `/api/citas/${privateAppointment.id}/resena`, { puntuacion: 1 })).status, 409);
    assert.equal((await prisma.review.count()), 3);
    assert.equal((await prisma.cita.findUnique({ where: { id: privateAppointment.id } })).estado, 'confirmada');
  });
  test('publicación sin permiso nunca expone texto; sin asistencia y puntuaciones inválidas se rechazan', async () => {
    const appointment = await createAppointment();
    assert.equal((await request(client, `/api/citas/${appointment.id}/resena`, { puntuacion: 4, comentario: 'Privado por defecto' })).status, 201);
    assert.equal((await prisma.review.findUnique({ where: { citaId: appointment.id } })).publicarComentario, false);
    for (const page of [1, 2]) {
      const visible = await request(null, `/api/usuarios/barberos/${barber.id}/resenas?page=${page}`);
      assert.doesNotMatch(JSON.stringify(visible.body), /Privado por defecto|Texto privado/);
    }
    const absent = await createAppointment(false);
    assert.equal((await request(client, `/api/citas/${absent.id}/resena`, { puntuacion: 5, publicarComentario: true })).status, 409);
    const invalid = await createAppointment();
    for (const body of [{ puntuacion: 0 }, { puntuacion: 6 }, { puntuacion: 4.5 }, { comentario: 'Sin estrellas' }, { puntuacion: 5, publicarComentario: 'true' }]) {
      assert.equal((await request(client, `/api/citas/${invalid.id}/resena`, body)).status, 400);
    }
    assert.equal(await prisma.review.count({ where: { citaId: invalid.id } }), 0);
  });
  test('sin evaluaciones devuelve cero, promedio nulo y lista vacía', async () => {
    const user = await prisma.user.create({ data: { nombre: 'Sin evaluaciones', email: 'empty@privacy.test.invalid', password: 'test-only', rol: 'barbero' } });
    const empty = await prisma.barberProfile.create({ data: { usuarioId: user.id } });
    const result = await request(null, `/api/usuarios/barberos/${empty.id}/resenas`);
    assert.deepEqual(result.body, { total: 0, promedio: null, totalComentarios: 0, page: 1, items: [] });
  });
});
