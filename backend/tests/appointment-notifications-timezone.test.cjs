require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const nodemailer = require('nodemailer');
const { processAppointmentEmails } = require('../src/services/appointmentNotifications');
const { createEmailService } = require('../src/services/mail');
const url = process.env.APPOINTMENT_MAIL_TEST_DATABASE_URL;

test('Prisma y PostgreSQL America/Santiago: reclama correo vencido UTC y guarda fechas UTC', { skip: !url }, async () => {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw Error('Usa PostgreSQL local para esta prueba');
  const db = new PrismaClient({ datasources: { db: { url } } });
  const now = new Date('2035-01-15T15:00:00Z');
  const service = createEmailService({ user: 'sender@example.invalid', password: 'test-only', port: 465, appUrl: 'http://localhost:3000' }, nodemailer.createTransport({ jsonTransport: true }));
  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'America/Santiago'");
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "Cita" ("id" TEXT PRIMARY KEY) ON COMMIT DROP');
      await tx.$executeRawUnsafe("INSERT INTO \"Cita\" VALUES ('synthetic')");
      // Temp table shadows the real queue; neither real jobs nor real emails are touched.
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "AppointmentEmail" ("id" INTEGER, "citaId" TEXT, "kind" TEXT, "audience" TEXT, "appointmentAt" TIMESTAMP(3), "dueAt" TIMESTAMP(3), "status" TEXT, "attempts" INTEGER, "claimedAt" TIMESTAMP(3), "sentAt" TIMESTAMP(3)) ON COMMIT DROP');
      await tx.$executeRawUnsafe(`INSERT INTO "AppointmentEmail" VALUES (1,'synthetic','booking','cliente','2035-01-17 15:00:00','2035-01-15 14:59:00','pending',0,NULL,NULL)`);
      const mockedDb = { $queryRaw: tx.$queryRaw.bind(tx), $executeRaw: tx.$executeRaw.bind(tx), cita: { findUnique: async () => ({
        fecha_hora: new Date('2035-01-17T15:00:00Z'), estado: 'confirmada', nombreServicioReservado: 'Corte', precioReservado: 12000, servicio: null,
        cliente: { nombre: 'Prueba', email: 'client@example.invalid' }, barbero: { usuario: { nombre: 'Barbero', email: 'barber@example.invalid' }, lugarTrabajo: null },
      }) } };
      mockedDb.$transaction = async callback => callback(mockedDb);
      assert.equal(await processAppointmentEmails({ db: mockedDb, now: () => now, service, limit: 1 }), 1);
      const [row] = await tx.$queryRaw`SELECT "status", "claimedAt", "sentAt" FROM "AppointmentEmail"`;
      assert.equal(row.status, 'sent');
      assert.equal(row.claimedAt.toISOString(), now.toISOString());
      assert.equal(row.sentAt.toISOString(), now.toISOString());
    });
  } finally { await db.$disconnect(); }
});
