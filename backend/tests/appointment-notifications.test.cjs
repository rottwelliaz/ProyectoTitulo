require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const { createEmailService } = require('../src/services/mail');
const { appointmentEmail } = require('../src/templates/appointmentEmail');
const { cancellationEmail } = require('../src/templates/cancellationEmail');
const { processAppointmentEmails, deliveryIsCurrent, failureStatus, DAY_MS } = require('../src/services/appointmentNotifications');

const start = new Date('2035-01-15T15:00:00Z');
const fixture = () => ({ id: 'test-cita', fecha_hora: start, duracionReservada:60, estado: 'confirmada', nombreServicioReservado: 'Corte <especial>', precioReservado: 12000,
  cliente: { nombre: 'Cliente Prueba', email: 'cliente@example.invalid' }, barbero: { usuario: { nombre: 'Barbero Prueba', email: 'barbero@example.invalid' }, lugarTrabajo: { direccion: 'Concepción 123' } }, servicio: null });
const job = (id = 1, kind = 'reminder', audience = 'cliente') => ({ id, citaId: 'test-cita', kind, audience, appointmentAt: start, dueAt: new Date(+start - DAY_MS), status: 'pending', attempts: 0 });
function database(jobs, appointment = fixture()) {
  const db = {
    cita: { findUnique: async () => appointment },
    $queryRaw: async (_sql, time) => {
      if (_sql.join('?').includes('FROM "Cita"')) return [{ id: appointment.id }];
      const row = jobs.find(j => j.status === 'pending' && j.dueAt <= time);
      if (!row) return [];
      row.status = 'sending'; row.attempts++; return [{ ...row }];
    },
    $executeRaw: async (sql, ...values) => {
      const query = sql.join('?');
      if (query.includes('claimedAt')) return 0;
      let row;
      if (query.includes("'sent'")) { row = jobs.find(j => j.id === values[1]); if (row?.status === 'sending') row.status = 'sent'; }
      else if (query.includes("'cancelled'")) { row = jobs.find(j => j.id === values[0]); if (row?.status === 'sending') row.status = 'cancelled'; }
      else { row = jobs.find(j => j.id === values[2]); if (row?.status === 'sending') { row.status = values[0]; row.dueAt = values[1]; } }
      return row ? 1 : 0;
    },
  };
  db.$transaction = async callback => callback(db);
  return db;
}
function simulatedMail() {
  const messages = [];
  const mail = createEmailService({ user: 'sender@example.invalid', password: 'test-only', port: 465, appUrl: 'http://localhost:3000' }, nodemailer.createTransport({ jsonTransport: true }));
  return { messages, service: { ...mail, send: async message => { const info = await mail.send(message); messages.push(JSON.parse(info.message)); return info; } } };
}

test('reserva envía un correo a cada destinatario con snapshots, dirección, CLP y estado real', async () => {
  const jobs = [job(1, 'booking'), job(2, 'booking', 'barbero')];
  const db = database(jobs), { messages, service } = simulatedMail();
  await processAppointmentEmails({ db, service, now: () => new Date(+start - DAY_MS) });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].to[0].address, 'cliente@example.invalid');
  assert.equal(messages[1].to[0].address, 'barbero@example.invalid');
  assert.match(messages[0].text, /12.000/);
  assert.match(messages[0].text, /Concepción 123/);
  assert.match(messages[0].text, /12:00/);
  assert.match(messages[0].html, /Corte &lt;especial&gt;/);
  assert.match(messages[0].text, /Confirmada/);
  assert.match(messages[0].html, /cid:conce-barber-logo/);
  assert.ok(messages.every(m => m.text && m.html));
  assert.ok(jobs.every(j => j.status === 'sent'));
});

test('la plantilla pendiente nunca comunica confirmación', () => {
  const message = appointmentEmail({ ...fixture(), estado: 'pendiente' }, 'booking', 'cliente', 'http://localhost:3000');
  assert.match(message.text, /Pendiente de confirmación/);
  assert.doesNotMatch(message.text, /está confirmada/);
});

test('reloj simulado: no envía antes de 24h y envía ambos recordatorios al llegar', async () => {
  const jobs = [job(), job(2, 'reminder', 'barbero')], db = database(jobs), { messages, service } = simulatedMail();
  await processAppointmentEmails({ db, service, now: () => new Date(+start - DAY_MS - 1) });
  assert.equal(messages.length, 0);
  await processAppointmentEmails({ db, service, now: () => new Date(+start - DAY_MS + 60000) });
  assert.equal(messages.length, 2);
  assert.match(messages[0].text, /puntualmente/);
});

test('reinicio y dos workers concurrentes no repiten la entrega reclamada', async () => {
  const jobs = [job()], db = database(jobs), { messages, service } = simulatedMail();
  const options = { db, service, now: () => new Date(+start - DAY_MS) };
  await Promise.all([processAppointmentEmails(options), processAppointmentEmails(options)]);
  await processAppointmentEmails(options);
  assert.equal(messages.length, 1);
});

for (const estado of ['cancelada', 'finalizada', 'rechazada', 'inasistencia', 'disponible']) test(`${estado}: no envía recordatorio`, async () => {
  const jobs = [job()], { messages, service } = simulatedMail();
  await processAppointmentEmails({ db: database(jobs, { ...fixture(), estado }), service, now: () => new Date(+start - DAY_MS) });
  assert.equal(messages.length, 0);
  assert.equal(jobs[0].status, 'cancelled');
});

test('fecha cambiada invalida entrega vieja; recordatorio fuera de ventana o pasado se omite', () => {
  assert.equal(deliveryIsCurrent(job(), { ...fixture(), fecha_hora: new Date(+start + DAY_MS) }, new Date(+start - DAY_MS)), false);
  assert.equal(deliveryIsCurrent(job(), fixture(), new Date(+start - DAY_MS + 31 * 60000)), false);
  assert.equal(deliveryIsCurrent(job(), fixture(), new Date(+start + 1)), false);
});

test('SMTP falla sin afectar cita; reintenta fallos previos a aceptación y limita intentos', async t => {
  t.mock.method(console, 'error', () => {});
  const cita = fixture(), jobs = [job()], db = database(jobs, cita);
  const { service } = simulatedMail();
  service.send = async () => { throw Object.assign(Error('synthetic'), { code: 'ECONNECTION' }); };
  await processAppointmentEmails({ db, service, now: () => new Date(+start - DAY_MS) });
  assert.equal(jobs[0].status, 'pending');
  assert.equal(cita.estado, 'confirmada');
  assert.equal(jobs[0].attempts, 1);
  assert.equal(failureStatus({ code: 'ECONNECTION' }, 3), 'failed');
  assert.equal(failureStatus({ code: 'ETIMEDOUT' }, 1), 'unknown');
  assert.equal(failureStatus(Error('connection lost after DATA'), 1), 'unknown');
});

test('America/Santiago considera horario de verano e invierno', () => {
  const summer = appointmentEmail(fixture(), 'reminder', 'cliente', 'http://localhost:3000');
  const winter = appointmentEmail({ ...fixture(), fecha_hora: new Date('2035-07-15T15:00:00Z') }, 'reminder', 'cliente', 'http://localhost:3000');
  assert.match(summer.text, /12:00/);
  assert.match(winter.text, /11:00/);
});

for (const actor of ['cliente', 'barbero', 'admin']) test(`cancelación por ${actor}: ambos reciben correo, estado rojo, fecha Chile y sin duplicados`, async () => {
  const appointment = { ...fixture(), estado: 'cancelada' };
  const jobs = [job(1, 'cancellation'), job(2, 'cancellation', 'barbero')].map(j => ({ ...j, cancelledByRole: actor }));
  const db = database(jobs, appointment), { messages, service } = simulatedMail();
  const options = { db, service, now: () => new Date(+start - DAY_MS) };
  await processAppointmentEmails(options);
  await processAppointmentEmails(options);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].to[0].address, appointment.cliente.email);
  assert.equal(messages[1].to[0].address, appointment.barbero.usuario.email);
  for (const message of messages) {
    assert.match(message.html, /#E5484D/);
    assert.match(message.text, /Estado: Cancelada/);
    assert.match(message.text, /12:00/);
    assert.match(message.text, /12.000/);
    assert.doesNotMatch(message.text, /reserva está confirmada/);
  }
  if (actor === 'cliente') {
    assert.equal(messages[0].subject, 'Tu reserva ha sido cancelada | Conce Barber Club');
    assert.equal(messages[1].subject, 'Un cliente ha cancelado su reserva | Conce Barber Club');
    assert.match(messages[0].text, /nueva reserva/);
    assert.match(messages[1].text, /bloqueos actuales/);
  } else if (actor === 'barbero') {
    assert.equal(messages[0].subject, 'Tu cita ha sido cancelada por el profesional | Conce Barber Club');
    assert.match(messages[0].text, /Lamentamos las molestias/);
  } else assert.match(messages[0].subject, /administración/);
});

test('cancelación: fallo SMTP conserva estado, no expone datos y permite reintento', async t => {
  const appointment = { ...fixture(), estado: 'cancelada' }, jobs = [{ ...job(1, 'cancellation'), cancelledByRole: 'cliente' }];
  const db = database(jobs, appointment), { service } = simulatedMail(), logs = [];
  t.mock.method(console, 'error', line => logs.push(line));
  service.send = async () => { throw Object.assign(Error('private recipient@example.invalid'), { code: 'ECONNECTION' }); };
  await processAppointmentEmails({ db, service, now: () => new Date(+start - DAY_MS) });
  assert.equal(appointment.estado, 'cancelada');
  assert.equal(jobs[0].status, 'pending');
  assert.equal(jobs[0].attempts, 1);
  assert.ok(logs.every(line => !line.includes('private') && !line.includes('@')));
});

test('cancelación: nunca afirma que un horario retirado se publicó nuevamente', () => {
  const message = cancellationEmail({ ...fixture(), estado: 'cancelada' }, 'barbero', 'cliente', 'http://localhost:3000');
  assert.match(message.text, /no vuelve a publicar horarios retirados/);
});

test('atención finalizada envía una invitación al cliente una sola vez', async () => {
  const appointment={...fixture(),estado:'finalizada'}, jobs=[job(1,'review')], db=database(jobs,appointment), {messages,service}=simulatedMail();
  const options={db,service,now:()=>new Date(+start+DAY_MS)};
  await processAppointmentEmails(options);await processAppointmentEmails(options);
  assert.equal(messages.length,1);assert.equal(messages[0].to[0].address,appointment.cliente.email);
  assert.match(messages[0].subject,/Déjanos tu reseña/);
});
test('SMTP fallido al invitar no altera la atención finalizada', async t => {
  t.mock.method(console,'error',()=>{});
  const appointment={...fixture(),estado:'finalizada'}, jobs=[job(1,'review')],db=database(jobs,appointment),{service}=simulatedMail();
  service.send=async()=>{throw Object.assign(Error('synthetic'),{code:'ECONNECTION'});};
  await processAppointmentEmails({db,service,now:()=>new Date(+start+DAY_MS)});
  assert.equal(appointment.estado,'finalizada');assert.equal(jobs[0].status,'pending');
});
test('invitación de cita confirmada espera al fin del intervalo sin exigir finalización profesional',()=>{
  const appointment=fixture(), emailJob=job(1,'review');
  assert.equal(deliveryIsCurrent(emailJob,appointment,new Date(+start+3599999)),false);
  assert.equal(deliveryIsCurrent(emailJob,appointment,new Date(+start+3600000)),true);
  assert.equal(deliveryIsCurrent(emailJob,{...appointment,estado:'cancelada'},new Date(+start+3600000)),false);
});
test('no invita si el cliente ya respondió o publicó',async()=>{
  const jobs=[job(1,'review')],db=database(jobs,fixture()),{messages,service}=simulatedMail();
  const original=db.$queryRaw;
  db.$queryRaw=async(sql,...values)=>sql.join('').includes('ClientAttendance')?[{citaId:'test-cita'}]:original(sql,...values);
  await processAppointmentEmails({db,service,now:()=>new Date(+start+DAY_MS)});
  assert.equal(messages.length,0);assert.equal(jobs[0].status,'cancelled');
});
