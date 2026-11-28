require('./security-env.cjs');
require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createReverseGeocoder, suggestedAddress } = require('../src/services/reverseGeocoding');
const { lookupWorkplaceAddress } = require('../src/controllers/lugartrabajo');
const point = { latitud: -36.828755, longitud: -73.006012 };
const payload = { address: { road: 'Camino Nonguén', house_number: '123', suburb: 'Nonguén', city: 'Concepción' } };
const response = (body = payload, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test('compone calle, número, sector y comuna; no inventa números ni usa solo ciudad', () => {
  assert.deepEqual(suggestedAddress(payload), { direccion: 'Camino Nonguén 123, Nonguén, Concepción', tieneNumero: true });
  assert.deepEqual(suggestedAddress({ address: { road: 'Calle 1', city: 'Concepción' } }), { direccion: 'Calle 1, Concepción', tieneNumero: false });
  assert.equal(suggestedAddress({ address: { city: 'Concepción' } }), null);
  assert.equal(suggestedAddress({ error: 'Unable to geocode' }), null);
  assert.ok(suggestedAddress({ address: { road: 'x'.repeat(300) } }).direccion.length <= 180);
});

test('usa HTTPS, identificación de la aplicación, idioma español y caché de resultados', async () => {
  let calls = 0;
  const geocode = createReverseGeocoder({ fetcher: async (url, options) => {
    calls++;
    assert.equal(url.origin, 'https://nominatim.openstreetmap.org');
    assert.equal(url.pathname, '/reverse');
    assert.equal(url.searchParams.get('lat'), '-36.828755');
    assert.equal(url.searchParams.get('lon'), '-73.006012');
    assert.equal(url.searchParams.get('accept-language'), 'es');
    assert.equal(url.searchParams.get('layer'), 'address');
    assert.match(options.headers['User-Agent'], /ConceBarberClub/);
    assert.ok(options.signal);
    return response();
  } });
  const first = await geocode(point);
  assert.deepEqual(first, await geocode(point));
  assert.equal(calls, 1);
});

test('límite global entre usuarios/puntos, sin solicitudes paralelas ni reintentos automáticos', async () => {
  let time = 1000, calls = 0;
  const geocode = createReverseGeocoder({ now: () => time, fetcher: async () => { calls++; return response(); } });
  await geocode(point);
  await assert.rejects(geocode({ ...point, latitud: -36.83 }), { status: 429 });
  time = 2100;
  await geocode({ ...point, latitud: -36.83 });
  assert.equal(calls, 2);
  let release;
  const pending = createReverseGeocoder({ fetcher: () => new Promise(resolve => { release = resolve; }) });
  const request = pending(point);
  await assert.rejects(pending({ ...point, latitud: -36.9 }), { status: 429 });
  release(response()); await request;
});

test('caché expira tras un día y también conserva ausencia de cobertura', async () => {
  let time = 1000, calls = 0;
  const geocode = createReverseGeocoder({ now: () => time, fetcher: async () => { calls++; return response({}, 404); } });
  assert.equal(await geocode(point), null);
  assert.equal(await geocode(point), null);
  assert.equal(calls, 1);
  time += 86400001;
  await geocode(point);
  assert.equal(calls, 2);
});

test('errores del proveedor permiten entrada manual y respetan Retry-After sin insistir', async () => {
  let time = 1000, calls = 0;
  const geocode = createReverseGeocoder({ now: () => time, fetcher: async () => {
    calls++; return calls === 1 ? response({}, 429, { 'retry-after': '120' }) : response();
  } });
  await assert.rejects(geocode(point), { status: 503 });
  time += 60001;
  await assert.rejects(geocode(point), { status: 429 });
  time += 60000;
  await geocode(point);
  assert.equal(calls, 2);
  const failed = createReverseGeocoder({ fetcher: async () => { throw new Error('offline'); } });
  await assert.rejects(failed(point), { status: 503 });
});

test('URL del proveedor configurable y validación previa a toda llamada externa', async () => {
  let calls = 0;
  const geocode = createReverseGeocoder({ endpoint: () => 'https://maps.example.invalid/reverse', fetcher: async url => {
    calls++; assert.equal(url.origin, 'https://maps.example.invalid'); return response();
  } });
  for (const invalid of [{ latitud: 95, longitud: 0 }, { latitud: null, longitud: 0 }, { latitud: '0', longitud: '0' }]) {
    await assert.rejects(geocode(invalid), { status: 400 });
  }
  assert.equal(calls, 0);
  await geocode(point); assert.equal(calls, 1);
});

test('endpoint rechaza coordenadas omitidas, nulas o incompletas con 400', async () => {
  for (const body of [{}, { latitud: null, longitud: null }, { latitud: 3 }, { latitud: -91, longitud: 0 }]) {
    const res = { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await lookupWorkplaceAddress({ body }, res);
    assert.equal(res.statusCode, 400);
  }
});
