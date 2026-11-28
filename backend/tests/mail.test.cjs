require('./security-env.cjs');
require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const { mailConfig } = require('../src/config/mail');
const mail = require('../src/services/mail');
const { welcomeEmail } = require('../src/templates/welcomeEmail');
const { sendWelcomeEmail } = require('../src/services/welcomeEmail');
const prisma = require('../src/config/prisma').default;
const { createUser } = require('../src/controllers/usuarios');
const { mailDiagnostic } = require('../src/services/mailDiagnostic');

test('diagnóstico distingue configuración, autenticación, red y TLS sin exponer errores SMTP', () => {
  const { MailConfigurationError } = require('../src/config/mail');
  assert.equal(mailDiagnostic(new MailConfigurationError('Configura SMTP_USER')), 'Configura SMTP_USER');
  for (const [code, expected] of [['EAUTH', /autenticación/], ['EDNS', /DNS/], ['ETIMEDOUT', /tiempo de espera/], ['ESOCKET', /conexión SMTP/], ['ETLS', /validación TLS/], ['UNEXPECTED private-secret', /omitieron los detalles/]]) {
    const error = Object.assign(new Error('private-secret recipient@example.invalid'), { code, response: 'private-secret' });
    const message = mailDiagnostic(error);
    assert.match(message, expected);
    assert.doesNotMatch(message, /private-secret|recipient@example.invalid/);
  }
  assert.doesNotMatch(mailDiagnostic(new TypeError('invalid URL with private-secret')), /private-secret/);
  assert.ok(mailDiagnostic(null));
});

const config = { user: 'sender@example.invalid', password: 'test-only-secret', port: 465, appUrl: 'http://localhost:3000' };
const recipient = { nombre: 'María Prueba', email: 'recipient@example.invalid', rol: 'cliente' };
const payload = (rol = 'cliente') => ({ nombre: recipient.nombre, email: recipient.email, password: 'Clave de prueba 2026', telefono: '912345678', rol });

test('correo deshabilitado por defecto, sin exigir credenciales', () => {
  assert.equal(mailConfig({}), null);
  assert.equal(mailConfig({ MAIL_ENABLED: 'false' }), null);
});

test('valida configuración SMTP, puertos TLS y URL sin credenciales', () => {
  const env = { MAIL_ENABLED: 'true', SMTP_USER: config.user, SMTP_APP_PASSWORD: 'abcd efgh ijkl mnop' };
  assert.equal(mailConfig(env).password, 'abcdefghijklmnop');
  assert.equal(mailConfig(env).port, 465);
  assert.equal(mailConfig({ ...env, SMTP_PORT: '587' }).port, 587);
  for (const patch of [{ SMTP_USER: 'bad\r\n@example.invalid' }, { SMTP_APP_PASSWORD: '' }, { SMTP_PORT: '25' }, { APP_URL: 'javascript:alert(1)' }, { APP_URL: 'https://user:secret@example.invalid' }, { MAIL_ENABLED: 'yes' }]) {
    assert.throws(() => mailConfig({ ...env, ...patch }));
  }
});

test('transporte Gmail exige TLS, limita esperas y desactiva logs y accesos externos', async t => {
  const captured = [];
  t.mock.method(nodemailer, 'createTransport', options => { captured.push(options); return { verify: async () => true }; });
  for (const port of [465, 587]) await mail.createEmailService({ ...config, port }).verify();
  for (const [index, port] of [465, 587].entries()) {
    const options = captured[index];
    assert.equal(options.host, 'smtp.gmail.com');
    assert.equal(options.port, port);
    assert.equal(options.secure, port === 465);
    assert.equal(options.requireTLS, true);
    assert.equal(options.tls.minVersion, 'TLSv1.2');
    assert.equal(options.disableFileAccess, true);
    assert.equal(options.disableUrlAccess, true);
    assert.equal(options.logger, false);
    assert.equal(options.debug, false);
    assert.ok(options.connectionTimeout <= 15000 && options.socketTimeout <= 15000);
  }
});

for (const rol of ['cliente', 'barbero']) {
  test(`${rol}: correo HTML, texto y logo con transporte JSON simulado`, async () => {
    const service = mail.createEmailService(config, nodemailer.createTransport({ jsonTransport: true }));
    const info = await service.send(welcomeEmail({ ...recipient, rol }, config.appUrl));
    const message = JSON.parse(info.message);
    assert.equal(message.from.address, config.user);
    assert.equal(message.to[0].address, recipient.email);
    assert.ok(message.text.includes(recipient.nombre));
    assert.ok(message.text.includes('http://localhost:3000/login'));
    assert.match(message.html, /name="viewport"/);
    assert.match(message.html, /max-width:600px/);
    assert.match(message.html, /#ffc928/);
    assert.match(message.html, /cid:conce-barber-logo/);
    assert.equal(message.attachments[0].cid, 'conce-barber-logo');
    assert.ok(message.attachments[0].content.length > 0);
    if (rol === 'barbero') {
      assert.match(message.text, /pendiente de aprobación administrativa/);
      assert.match(message.html, /pendiente de aprobación administrativa/);
      assert.doesNotMatch(message.text, /Ya puedes.*reservar/);
    } else {
      assert.match(message.text, /cuenta de cliente fue creada correctamente/);
    }
  });
}

test('escapa nombres y enlaces HTML', () => {
  const message = welcomeEmail({ ...recipient, nombre: '<img src=x onerror="alert(1)">' }, config.appUrl);
  assert.match(message.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.doesNotMatch(message.html, /<img src=x/);
});

test('genera MIME multipart con texto, HTML e imagen adjunta sin red', async () => {
  const service = mail.createEmailService(config, nodemailer.createTransport({ streamTransport: true, buffer: true }));
  const info = await service.send(welcomeEmail(recipient, config.appUrl));
  const mime = info.message.toString();
  assert.match(mime, /Content-Type: multipart\/alternative/);
  assert.match(mime, /Content-Type: text\/plain/);
  assert.match(mime, /Content-Type: text\/html/);
  assert.match(mime, /Content-ID: <conce-barber-logo>/);
  assert.match(mime, /Content-Disposition: inline/);
});

test('verify propaga fallos y send detecta destinatarios rechazados', async () => {
  const service = mail.createEmailService(config, { verify: async () => { throw Error('offline'); }, sendMail: async () => ({ rejected: [recipient.email] }) });
  await assert.rejects(service.verify());
  await assert.rejects(service.send(welcomeEmail(recipient, config.appUrl)), /rechazó/);
});

test('bienvenida deshabilitada no intenta enviar', async t => {
  const getService = t.mock.method(mail, 'getEmailService', () => null);
  await sendWelcomeEmail(recipient);
  assert.equal(getService.mock.callCount(), 1);
});

test('errores de configuración y SMTP se absorben sin exponer datos', async t => {
  const logs = [];
  t.mock.method(console, 'error', line => logs.push(line));
  const getService = t.mock.method(mail, 'getEmailService', () => { throw Error(config.password); });
  await sendWelcomeEmail(recipient);
  getService.mock.mockImplementation(() => ({ appUrl: config.appUrl, send: async () => { throw Error(`${config.password} ${recipient.email}`); } }));
  await sendWelcomeEmail(recipient);
  assert.equal(logs.length, 2);
  assert.ok(logs.every(line => !line.includes(config.password) && !line.includes(recipient.email)));
});

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

for (const rol of ['cliente', 'barbero']) {
  test(`registro ${rol}: confirma transacción antes del correo y responde sin esperar SMTP`, async t => {
    let committed = false, sent = false, saved, finish;
    const pending = new Promise(resolve => { finish = resolve; });
    t.mock.method(prisma, '$transaction', async callback => {
      const result = await callback({
        $executeRaw: async () => 1,
        user: { findFirst: async () => null, create: async ({ data }) => { saved = data; return { id: 123, ...data }; } },
      });
      committed = true;
      return result;
    });
    t.mock.method(mail, 'getEmailService', () => ({ appUrl: config.appUrl, send: async message => {
      assert.equal(committed, true);
      assert.equal(message.to.address, recipient.email);
      sent = true;
      await pending;
    } }));
    const res = response();
    try {
      await createUser({ body: payload(rol) }, res);
      assert.equal(res.statusCode, 201);
      assert.equal(sent, true);
      assert.equal(res.body.password, undefined);
      assert.equal(saved.rol, rol);
      assert.equal(saved.aprobado, rol !== 'barbero');
      assert.equal(Boolean(saved.solicitudProfesional?.create), rol === 'barbero');
    } finally { finish(); }
  });
}

test('registro mantiene 201 y cuenta creada cuando SMTP falla', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(prisma, '$transaction', async () => ({ id: 123, ...recipient, password: 'hash', aprobado: true }));
  t.mock.method(mail, 'getEmailService', () => ({ appUrl: config.appUrl, send: async () => { throw Error('SMTP offline'); } }));
  const res = response();
  await createUser({ body: payload() }, res);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.id, 123);
});

test('validación, duplicado y rollback no generan correos', async t => {
  const send = t.mock.method(mail, 'getEmailService', () => { throw Error('No debería enviarse'); });
  t.mock.method(console, 'error', () => {});
  let res = response();
  await createUser({ body: {} }, res);
  assert.equal(res.statusCode, 400);
  const transaction = t.mock.method(prisma, '$transaction', async () => { throw Object.assign(Error('duplicate'), { code: 'P2002' }); });
  res = response();
  await createUser({ body: payload() }, res);
  assert.equal(res.statusCode, 409);
  transaction.mock.mockImplementation(async () => { throw Error('rollback'); });
  res = response();
  await createUser({ body: payload() }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(send.mock.callCount(), 0);
});
