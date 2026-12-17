const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

const source = ts.transpileModule(readFileSync(join(__dirname, '../../Frontend/src/lib/geolocation.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function device({ secure = true, supported = true, immediateError } = {}) {
  const window = new EventTarget();
  const timers = new Map();
  const cleared = [];
  let now = 100000;
  let success, failure, options;
  window.isSecureContext = secure;
  window.setTimeout = (callback, delay) => { timers.set(1, { callback, at: now + delay }); return 1; };
  window.clearTimeout = id => timers.delete(id);
  const geolocation = {
    watchPosition(onSuccess, onFailure, requestedOptions) {
      success = onSuccess; failure = onFailure; options = requestedOptions;
      if (immediateError) failure({ code: immediateError });
      return 7;
    },
    clearWatch(id) { cleared.push(id); },
    getCurrentPosition() { assert.fail('Debe comparar lecturas mediante watchPosition'); },
  };
  const exports = {};
  new Function('exports', 'window', 'navigator', 'Date', source)(exports, window,
    supported ? { geolocation } : {}, { now: () => now });
  return {
    currentPosition: exports.currentPosition, window, cleared, timers,
    get options() { return options; },
    read(accuracy, latitude = -36.827, timestamp = now, longitude = -73.0498) {
      success({ timestamp, coords: { latitude, longitude, accuracy } });
    },
    error(code) { failure({ code }); },
    advance(milliseconds) {
      now += milliseconds;
      for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.callback(); }
    },
  };
}

test('solicita máxima precisión sin caché y conserva la menor incertidumbre durante 20 s', async () => {
  const gps = device();
  let settled = false;
  const result = gps.currentPosition().then(value => { settled = true; return value; });
  assert.deepEqual(gps.options, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  gps.read(5000);
  gps.advance(3000); gps.read(800);
  gps.advance(7000); gps.read(35, -36.83);
  gps.advance(9999); gps.read(100, -36.84);
  await Promise.resolve();
  assert.equal(settled, false);
  assert.deepEqual(gps.cleared, []);
  gps.advance(1);
  assert.deepEqual(await result, { coordinates: { latitud: -36.83, longitud: -73.0498 }, accuracy: 35 });
  assert.deepEqual(gps.cleared, [7]);
  assert.equal(gps.timers.size, 0);
  gps.read(1, -35);
  assert.equal((await result).coordinates.latitud, -36.83);
});

test('ignora coordenadas antiguas, fechas inválidas, coordenadas inválidas y errores de precisión', async () => {
  const gps = device();
  const result = gps.currentPosition();
  gps.read(1, -35, 99999);
  gps.read(1, -35, NaN);
  gps.read(1, 91);
  gps.read(-1);
  gps.read(NaN);
  gps.read(Infinity);
  gps.read(70);
  gps.advance(20000);
  assert.equal((await result).accuracy, 70);
  assert.equal((await result).coordinates.latitud, -36.827);
});

test('conserva una lectura fuera de Concepción sin sustituir la ciudad', async () => {
  const gps = device();
  const result = gps.currentPosition();
  gps.read(15, -36.6066, undefined, -72.1034);
  gps.advance(20000);
  assert.deepEqual((await result).coordinates, { latitud: -36.6066, longitud: -72.1034 });
});

for (const accuracy of [1001, 5000]) test(`mantiene el límite previo de precisión: ${accuracy} m`, async () => {
  const gps = device();
  const result = assert.rejects(gps.currentPosition(), /precisión.*insuficiente/);
  gps.read(accuracy);
  gps.advance(20000);
  await result;
  assert.deepEqual(gps.cleared, [7]);
});

test('acepta una lectura de exactamente 1 km y continúa tras errores temporales', async () => {
  const gps = device();
  const result = gps.currentPosition();
  gps.error(2); gps.error(3); gps.read(1000); gps.error(2);
  gps.advance(20000);
  assert.equal((await result).accuracy, 1000);
  assert.deepEqual(gps.cleared, [7]);
});

for (const [code, message] of [[2, /no disponible/], [3, /tardó demasiado/]]) {
  test(`sin lecturas, termina incluso si el dispositivo solo informa error ${code}`, async () => {
    const gps = device();
    const result = assert.rejects(gps.currentPosition(), message);
    gps.error(code);
    gps.advance(20000);
    await result;
    assert.deepEqual(gps.cleared, [7]);
  });
}

test('sin ninguna respuesta, el plazo de 20 s también detiene la observación', async () => {
  const gps = device();
  const result = assert.rejects(gps.currentPosition(), /tardó demasiado/);
  gps.advance(20000);
  await result;
  assert.deepEqual(gps.cleared, [7]);
});

for (const immediate of [false, true]) test(`permiso denegado termina inmediatamente (síncrono: ${immediate})`, async () => {
  const gps = device({ immediateError: immediate ? 1 : undefined });
  const result = assert.rejects(gps.currentPosition(), /Permiso.*denegado/);
  if (!immediate) gps.error(1);
  await result;
  assert.deepEqual(gps.cleared, [7]);
  assert.equal(gps.timers.size, 0);
});

for (const reason of ['manual', 'pagehide']) test(`cancelar por ${reason} elimina temporizador y observación`, async () => {
  const gps = device();
  const controller = new AbortController();
  const result = assert.rejects(gps.currentPosition(controller.signal), { name: 'AbortError' });
  gps.read(50);
  if (reason === 'manual') controller.abort();
  else gps.window.dispatchEvent(new Event('pagehide'));
  await result;
  assert.deepEqual(gps.cleared, [7]);
  assert.equal(gps.timers.size, 0);
  gps.read(1); gps.error(3); controller.abort();
  assert.deepEqual(gps.cleared, [7]);
});

test('sin contexto seguro, sin API o ya cancelado, no inicia observación', async () => {
  const insecure = device({ secure: false });
  await assert.rejects(insecure.currentPosition(), /HTTPS/);
  const unsupported = device({ supported: false });
  await assert.rejects(unsupported.currentPosition(), /no disponible/);
  const gps = device();
  const controller = new AbortController(); controller.abort();
  await assert.rejects(gps.currentPosition(controller.signal), { name: 'AbortError' });
  for (const mock of [insecure, unsupported, gps]) {
    assert.equal(mock.options, undefined);
    assert.equal(mock.timers.size, 0);
  }
});
