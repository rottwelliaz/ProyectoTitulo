require('./security-env.cjs');
require('ts-node/register');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const prisma = require('../src/config/prisma').default;
const mail = require('../src/services/mail');
const { processRecovery, forgotPassword, resetPassword, resetTokenHash } = require('../src/controllers/passwordRecovery');
const { login } = require('../src/controllers/auth');
const { authenticate } = require('../src/middleware/auth');
const { rateLimit } = require('../src/middleware/security');
let users, messages, pendingEmails;
const oldPassword = 'Clave anterior 2026';
const newPassword = 'Clave actualizada 2026';
const response = () => ({ statusCode: 200, set() { return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const flush = async () => { await new Promise(resolve => setImmediate(resolve)); await Promise.all(pendingEmails); };
const tokenFrom = message => /#token=([a-f0-9]{64})/.exec(message.text)[1];
const change = async token => { const res = response(); await resetPassword({ body: { token, newPassword, confirmPassword: newPassword } }, res); await flush(); return res; };
const sign = user => jwt.sign({ id: user.id, rol: user.rol, sessionVersion: user.sessionVersion }, process.env.JWT_SECRET, { expiresIn: '1h' });
async function authorized(token) { const res = response(); let next = false; await authenticate({ headers: { authorization: `Bearer ${token}` } }, res, () => { next = true; }); return { res, next }; }

beforeEach(t => {
  users = ['cliente', 'barbero', 'admin'].map((rol, id) => ({ id: id + 1, nombre: 'Usuario Prueba', email: `${rol}@example.invalid`, password: bcrypt.hashSync(oldPassword, 4), rol, aprobado: rol !== 'barbero', activo: true, sessionVersion: 0, passwordResetHash: null, passwordResetExpiresAt: null }));
  messages = [];
  pendingEmails = [];
  const service = mail.createEmailService({ user: 'sender@example.invalid', password: 'test-only', port: 465, appUrl: 'http://localhost:3000' }, nodemailer.createTransport({ jsonTransport: true }));
  t.mock.method(mail, 'getEmailService', () => ({ ...service, send: content => {
    const sending = service.send(content).then(info => { messages.push(JSON.parse(info.message)); return info; });
    pendingEmails.push(sending);
    return sending;
  } }));
  const originals = { findMany: prisma.user.findMany, findUnique: prisma.user.findUnique, updateMany: prisma.user.updateMany };
  t.after(() => Object.assign(prisma.user, originals));
  prisma.user.findMany = async ({ where }) => users.filter(u => u.email.toLowerCase() === where.email.equals.toLowerCase() && u.activo).map(u => ({ ...u }));
  prisma.user.findUnique = async ({ where }) => { const u = users.find(u => Object.entries(where).every(([k, v]) => u[k] === v)); return u ? { ...u } : null; };
  prisma.user.updateMany = async ({ where, data }) => {
    const u = users.find(u => Object.entries(where).every(([k, v]) => v && typeof v === 'object' && 'gt' in v ? u[k] > v.gt : u[k] === v));
    if (!u) return { count: 0 };
    for (const [key, value] of Object.entries(data)) u[key] = value && typeof value === 'object' && 'increment' in value ? u[key] + value.increment : value;
    return { count: 1 };
  };
});

test('solicitud registrada e inexistente dan idéntica respuesta sin tokens', async () => {
  const first = response(), second = response();
  forgotPassword({ body: { email: users[0].email } }, first);
  forgotPassword({ body: { email: 'missing@example.invalid' } }, second);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.body, second.body);
  assert.deepEqual(Object.keys(first.body), ['message']);
  await flush();
  assert.equal(messages.length, 1);
});

test('token aleatorio, hash SHA256, 15 minutos, enlace APP_URL y reemplazo del anterior', async () => {
  const start = Date.now();
  await processRecovery(users[0].email.toUpperCase());
  const token = tokenFrom(messages[0]);
  assert.equal(token.length, 64);
  assert.equal(users[0].passwordResetHash, resetTokenHash(token));
  assert.notEqual(users[0].passwordResetHash, token);
  assert.ok(users[0].passwordResetExpiresAt.getTime() >= start + 900000);
  assert.match(messages[0].text, /15 minutos/);
  assert.match(messages[0].html, /Restablecer contraseña/);
  assert.match(messages[0].text, /http:\/\/localhost:3000\/restablecer-contrasena#token=/);
  await processRecovery(users[0].email);
  assert.notEqual(tokenFrom(messages[1]), token);
  assert.equal((await change(token)).statusCode, 400);
});

for (const role of ['cliente', 'barbero', 'admin']) test(`${role}: cambio, consumo único, JWT revocado, login nuevo y rechazo anterior`, async () => {
  const user = users.find(u => u.rol === role), before = { rol: user.rol, aprobado: user.aprobado, activo: user.activo };
  const previousJwt = sign(user);
  const legacyJwt = jwt.sign({ id: user.id, rol: role }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await authorized(previousJwt)).next, true);
  assert.equal((await authorized(legacyJwt)).next, true);
  await processRecovery(user.email);
  const token = tokenFrom(messages[0]);
  assert.equal((await change(token)).statusCode, 200);
  assert.equal(user.passwordResetHash, null);
  assert.equal(user.passwordResetExpiresAt, null);
  assert.equal(user.sessionVersion, 1);
  assert.equal(await bcrypt.compare(newPassword, user.password), true);
  assert.equal(bcrypt.getRounds(user.password), 10);
  assert.deepEqual({ rol: user.rol, aprobado: user.aprobado, activo: user.activo }, before);
  assert.equal((await authorized(previousJwt)).res.statusCode, 401);
  assert.equal((await authorized(legacyJwt)).res.statusCode, 401);
  assert.equal((await change(token)).statusCode, 400);
  const result = response();
  await login({ body: { email: user.email, password: newPassword } }, result);
  assert.equal(result.statusCode, 200);
  assert.equal((await authorized(result.body.token)).next, true);
  assert.equal(result.body.user.passwordResetHash, undefined);
  assert.equal(result.body.user.sessionVersion, undefined);
  const rejected = response();
  await login({ body: { email: user.email, password: oldPassword } }, rejected);
  assert.equal(rejected.statusCode, 401);
  assert.equal(messages.length, 2);
  assert.doesNotMatch(messages[1].text, new RegExp(newPassword));
  assert.match(messages[1].text, /modificada correctamente/);
});

test('tokens expirados, inválidos y malformados no modifican contraseña', async () => {
  await processRecovery(users[0].email);
  const token = tokenFrom(messages[0]), password = users[0].password;
  users[0].passwordResetExpiresAt = new Date(Date.now() - 1);
  for (const value of [token, 'a'.repeat(64), 'bad', 'jwt.invalid.token']) assert.equal((await change(value)).statusCode, 400);
  assert.equal(users[0].password, password);
});

test('dos restablecimientos concurrentes permiten un solo éxito', async () => {
  await processRecovery(users[0].email);
  const token = tokenFrom(messages[0]);
  const results = await Promise.all([change(token), change(token)]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 400]);
  assert.equal(users[0].sessionVersion, 1);
});

test('política existente y confirmación: rechazo antes de consumir token', async () => {
  await processRecovery(users[0].email);
  const token = tokenFrom(messages[0]);
  for (const [password, confirm] of [['short', 'short'], [' '.repeat(8), ' '.repeat(8)], ['á'.repeat(37), 'á'.repeat(37)], [newPassword, 'different']]) {
    const res = response();
    await resetPassword({ body: { token, newPassword: password, confirmPassword: confirm } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(users[0].passwordResetHash, resetTokenHash(token));
  }
});

test('SMTP fallido no expone secretos ni impide el restablecimiento', async t => {
  await processRecovery(users[0].email);
  const token = tokenFrom(messages[0]), logs = [];
  t.mock.method(console, 'error', line => logs.push(line));
  t.mock.method(mail, 'getEmailService', () => ({ appUrl: 'http://localhost:3000', send: async () => { throw Error(`secret ${token}`); } }));
  assert.equal((await change(token)).statusCode, 200);
  assert.equal(logs.length, 1);
  assert.ok(logs.every(line => !line.includes(token) && !line.includes('secret')));
});

test('cuentas inactivas no reciben enlaces ni cambian estado', async () => {
  users[0].activo = false;
  await processRecovery(users[0].email);
  assert.equal(messages.length, 0);
  assert.equal(users[0].passwordResetHash, null);
});

test('limitador por cuenta normalizada se aplica incluso desde distintas IP', () => {
  const limiter = rateLimit(3, 900000, req => req.body.email.trim().toLowerCase());
  let passed = 0;
  for (let i = 0; i < 4; i++) {
    const res = response();
    limiter({ ip: `127.0.0.${i}`, body: { email: i % 2 ? ' CLIENTE@example.invalid ' : 'cliente@example.invalid' } }, res, () => passed++);
    assert.equal(res.statusCode, i === 3 ? 429 : 200);
  }
  assert.equal(passed, 3);
});
