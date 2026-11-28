require('./security-env.cjs');
require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const prisma = require('../src/config/prisma').default;
const { validCoordinates, workplaceCoordinates, haversineKm, nearbyQuery, nearbyBarbers } = require('../src/services/geolocation');
const { createLugarTrabajo, updateLugarTrabajo } = require('../src/controllers/lugartrabajo');
const { getUsers } = require('../src/controllers/usuarios');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const origin = { latitud: -36.827, longitud: -73.0498 };
const barber = (nombre, place) => ({ nombre, perfilBarbero: { lugarTrabajo: place } });
// Prisma delegates are proxies; Node's mock.method cannot inspect their descriptors.
function mockDelegate(t, delegate, method, implementation) {
  const previous = delegate[method];
  delegate[method] = implementation;
  t.after(() => { delegate[method] = previous; });
}

test('coordenadas opcionales, pares completos, límites, tipos y valores no finitos', () => {
  assert.deepEqual(workplaceCoordinates({}), {});
  assert.deepEqual(workplaceCoordinates({ latitud: null, longitud: null }), { latitud: null, longitud: null });
  for (const point of [origin, { latitud: 0, longitud: 0 }, { latitud: -90, longitud: 180 }, { latitud: 90, longitud: -180 }]) {
    assert.ok(validCoordinates(point)); assert.deepEqual(workplaceCoordinates(point), point);
  }
  for (const point of [{ latitud: 91, longitud: 0 }, { latitud: 0, longitud: -181 }, { latitud: NaN, longitud: 0 },
    { latitud: 0, longitud: Infinity }, { latitud: '0', longitud: 0 }, { latitud: 0 }, { latitud: null, longitud: 0 }, { longitud: null }]) {
    assert.equal(validCoordinates(point), false); assert.throws(() => workplaceCoordinates(point), { status: 400 });
  }
});

// Execute the actual browser math module too, without loading a DOM or Leaflet.
const browserModule = { exports: {} };
new Function('exports', ts.transpileModule(fs.readFileSync('../Frontend/src/lib/geolocation.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText)(browserModule.exports);
for (const [name, distance] of [['backend', haversineKm], ['navegador', browserModule.exports.haversineKm]]) {
  test(`Haversine ${name}: distancias conocidas, simetría, antípodas y antimeridiano`, () => {
    assert.equal(distance(origin, origin), 0);
    assert.ok(Math.abs(distance({ latitud: 0, longitud: 0 }, { latitud: 1, longitud: 0 }) - 111.195) < .001);
    assert.ok(Math.abs(distance({ latitud: 0, longitud: 0 }, { latitud: 0, longitud: 180 }) - 20015.114) < .001);
    assert.ok(Math.abs(distance({ latitud: 0, longitud: 179.9 }, { latitud: 0, longitud: -179.9 }) - 22.239) < .001);
    const santiago = { latitud: -33.4489, longitud: -70.6693 };
    assert.ok(Math.abs(distance(origin, santiago) - distance(santiago, origin)) < 1e-8);
    assert.ok(distance(origin, santiago) > 430 && distance(origin, santiago) < 440);
  });
}

test('filtros backend rechazan parámetros incompletos, duplicados, objetos y radios no permitidos', () => {
  assert.equal(nearbyQuery({ rol: 'barbero' }), null);
  for (const query of [{ latitud: '0' }, { radioKm: '5' }, { latitud: '', longitud: '0' }, { latitud: '91', longitud: '0' },
    { latitud: ['0', '1'], longitud: '0' }, { latitud: { x: '0' }, longitud: '0' }, { latitud: '0', longitud: '0', radioKm: '2' },
    { latitud: '0', longitud: '0', radioKm: '-1' }, { latitud: '0', longitud: '0', ordenar: 'otra' }]) {
    assert.throws(() => nearbyQuery(query), { status: 400 });
  }
});

for (const radius of [1, 3, 5, 10, 20]) test(`radio de ${radius} km excluye exteriores y lugares sin coordenadas`, () => {
  const degrees = km => km / 6371.0088 * 180 / Math.PI;
  const records = [barber('Lejano', { latitud: degrees(radius + .1), longitud: 0 }), barber('Histórico', null),
    barber('Interior', { latitud: degrees(radius - .1), longitud: 0 }), barber('Centro', { latitud: 0, longitud: 0 }),
    barber('Inválido', { latitud: null, longitud: null })];
  const result = nearbyBarbers(records, nearbyQuery({ latitud: '0', longitud: '0', radioKm: String(radius), ordenar: 'cercania' }));
  assert.deepEqual(result.map(item => item.nombre), ['Centro', 'Interior']);
  assert.ok(result.every(item => item.distanciaKm <= radius));
});

test('todos conserva históricos; cercanía coloca las ubicaciones desconocidas al final', () => {
  const result = nearbyBarbers([barber('Sin punto', null), barber('Con punto', origin)],
    nearbyQuery({ latitud: String(origin.latitud), longitud: String(origin.longitud), radioKm: 'todos', ordenar: 'cercania' }));
  assert.deepEqual(result.map(item => item.nombre), ['Con punto', 'Sin punto']);
  assert.equal(result[1].distanciaKm, null);
});

test('crear guarda coordenadas en la misma transacción y mantiene la relación profesional', async t => {
  const place = { id: 12, nombre_barberia: 'Club', direccion: 'Centro', ...origin };
  mockDelegate(t, prisma.barberProfile, 'findUnique', async () => ({ id: 7, lugarTrabajoId: null }));
  t.mock.method(prisma, '$transaction', async callback => callback({
    lugarTrabajo: { create: async ({ data }) => { assert.deepEqual(data, { nombre_barberia: 'Club', direccion: 'Centro', ...origin }); return place; }, findUnique: async () => place },
    barberProfile: { update: async args => { assert.deepEqual(args, { where: { id: 7 }, data: { lugarTrabajoId: 12 } }); } },
  }));
  const res = response();
  await createLugarTrabajo({ user: { id: 3, rol: 'barbero' }, body: { nombre_barberia: ' Club ', direccion: ' Centro ', ...origin } }, res);
  assert.equal(res.statusCode, 201); assert.deepEqual(res.body, place);
});

test('editar conserva coordenadas omitidas, actualiza el par o permite quitarlo; respeta propiedad', async t => {
  mockDelegate(t, prisma.lugarTrabajo, 'findUnique', async () => ({ id: 12, barberos: [{ usuarioId: 3 }] }));
  const updates = [];
  mockDelegate(t, prisma.lugarTrabajo, 'update', async ({ data }) => { updates.push(data); return { id: 12, ...data }; });
  const req = body => ({ user: { id: 3, rol: 'barbero' }, params: { id: '12' }, body });
  for (const body of [{ direccion: 'Nueva' }, origin, { latitud: null, longitud: null }]) {
    const res = response(); await updateLugarTrabajo(req(body), res); assert.equal(res.statusCode, 200);
  }
  assert.equal('latitud' in updates[0], false); assert.equal(updates[1].latitud, origin.latitud); assert.equal(updates[2].latitud, null);
  const invalid = response(); await updateLugarTrabajo(req({ latitud: 95, longitud: 0 }), invalid); assert.equal(invalid.statusCode, 400);
  const forbidden = response(); await updateLugarTrabajo({ ...req(origin), user: { id: 99, rol: 'barbero' } }, forbidden); assert.equal(forbidden.statusCode, 403);
  assert.equal(updates.length, 3);
});

test('catálogo general sin geolocalización y API cercana conservan los filtros de publicación', async t => {
  const records = [barber('Centro', origin), barber('Histórico', null)];
  mockDelegate(t, prisma.user, 'findMany', async args => {
    assert.deepEqual(args.where, { rol: 'barbero', aprobado: true, activo: true });
    assert.equal(args.select.perfilBarbero.select.lugarTrabajo.select.latitud, true);
    return records;
  });
  const general = response(); await getUsers({ query: { rol: 'barbero' } }, general); assert.deepEqual(general.body, records);
  const nearby = response(); await getUsers({ query: { rol: 'barbero', latitud: String(origin.latitud), longitud: String(origin.longitud), radioKm: '1' } }, nearby);
  assert.equal(nearby.statusCode, 200); assert.deepEqual(nearby.body.map(item => item.nombre), ['Centro']);
  const invalid = response(); await getUsers({ query: { rol: 'barbero', latitud: 'invalid', longitud: '0' } }, invalid); assert.equal(invalid.statusCode, 400);
});
