const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const databaseUrl = process.env.APPOINTMENT_MAIL_TEST_DATABASE_URL;
test('PostgreSQL: programación atómica, menos de 24h, cambios de fecha, cancelación y rollback', { skip: !databaseUrl }, () => {
  const url = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !/^\/appointment_mail_tests_[a-z0-9_]+$/.test(url.pathname)) throw Error('Usa una base local desechable appointment_mail_tests_*');
  const migration = readFileSync(path.join(__dirname, '../prisma/migrations/20261127140000_appointment_emails/migration.sql'), 'utf8');
  const cancellationMigration = readFileSync(path.join(__dirname, '../prisma/migrations/20261127160000_cancellation_emails/migration.sql'), 'utf8');
  const sql = `BEGIN;
CREATE SCHEMA mail_test_${process.pid};
SET LOCAL search_path TO mail_test_${process.pid};
CREATE TABLE "Cita" ("id" TEXT PRIMARY KEY, "clienteId" INTEGER, "estado" TEXT NOT NULL, "fecha_hora" TIMESTAMP(3) NOT NULL, "fecha_creacion" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'));
CREATE TABLE "User" ("id" INTEGER PRIMARY KEY, "rol" TEXT);
CREATE TABLE "CitaCambioEstado" ("citaId" TEXT, "estadoAnterior" TEXT, "estadoNuevo" TEXT, "responsableId" INTEGER);
${migration}
${cancellationMigration}
INSERT INTO "Cita" VALUES ('long',1,'pendiente',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '48 hours',DEFAULT);
INSERT INTO "Cita" VALUES ('short',1,'confirmada',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '23 hours',DEFAULT);
DO $$ BEGIN
IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='long') <> 4 THEN RAISE EXCEPTION 'Expected four deliveries'; END IF;
IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='short') <> 2 THEN RAISE EXCEPTION 'Short notice must omit reminder'; END IF;
IF EXISTS (SELECT 1 FROM "AppointmentEmail" WHERE "kind"='reminder' AND "dueAt" <> "appointmentAt" - INTERVAL '24 hours') THEN RAISE EXCEPTION 'Wrong due time'; END IF;
END $$;
UPDATE "Cita" SET "estado"='confirmada' WHERE "id"='long';
DO $$ BEGIN IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='long') <> 4 THEN RAISE EXCEPTION 'Duplicate status notification'; END IF; END $$;
UPDATE "Cita" SET "fecha_hora"="fecha_hora" + INTERVAL '1 hour' WHERE "id"='long';
DO $$ BEGIN
IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='long' AND "status"='cancelled') <> 4 THEN RAISE EXCEPTION 'Old deliveries not invalidated'; END IF;
IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='long' AND "kind"='reminder' AND "status"='pending') <> 2 THEN RAISE EXCEPTION 'New reminders missing'; END IF;
END $$;
UPDATE "Cita" SET "estado"='cancelada' WHERE "id"='long';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "AppointmentEmail" WHERE "citaId"='long' AND "status"='pending') THEN RAISE EXCEPTION 'Cancelled reminder still pending'; END IF; END $$;
SAVEPOINT failed_booking;
INSERT INTO "Cita" VALUES ('rolledback',1,'confirmada',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '48 hours',DEFAULT);
ROLLBACK TO SAVEPOINT failed_booking;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "AppointmentEmail" WHERE "citaId"='rolledback') THEN RAISE EXCEPTION 'Failed operation queued mail'; END IF; END $$;
INSERT INTO "User" VALUES (1,'cliente'),(2,'barbero'),(3,'admin');
DO $$ DECLARE actor INTEGER; booking TEXT; BEGIN
FOR actor IN 1..3 LOOP
booking := 'cancel-' || actor;
INSERT INTO "Cita" VALUES (booking,1,'confirmada',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '48 hours',DEFAULT);
UPDATE "Cita" SET "estado"='cancelada' WHERE "id"=booking;
INSERT INTO "CitaCambioEstado" VALUES (booking,'confirmada','cancelada',actor);
INSERT INTO "CitaCambioEstado" VALUES (booking,'confirmada','cancelada',actor);
IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"=booking AND "kind"='cancellation') <> 2 THEN RAISE EXCEPTION 'Missing or duplicate cancellation emails'; END IF;
IF EXISTS (SELECT 1 FROM "AppointmentEmail" WHERE "citaId"=booking AND "kind"='reminder' AND "status" IN ('pending','sending')) THEN RAISE EXCEPTION 'Active reminder after cancellation'; END IF;
IF EXISTS (SELECT 1 FROM "AppointmentEmail" WHERE "citaId"=booking AND "kind"='cancellation' AND "cancelledByRole" <> (SELECT "rol" FROM "User" WHERE "id"=actor)) THEN RAISE EXCEPTION 'Wrong actor'; END IF;
END LOOP;
END $$;
SAVEPOINT failed_cancellation;
UPDATE "Cita" SET "estado"='cancelada' WHERE "id"='short';
INSERT INTO "CitaCambioEstado" VALUES ('short','confirmada','cancelada',1);
ROLLBACK TO SAVEPOINT failed_cancellation;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "AppointmentEmail" WHERE "citaId"='short' AND "kind"='cancellation') THEN RAISE EXCEPTION 'Rolled-back cancellation queued email'; END IF; END $$;
ROLLBACK;`;
  const result = spawnSync(process.env.PSQL_PATH || 'C:/Program Files/PostgreSQL/17/bin/psql.exe', ['-X', '-v', 'ON_ERROR_STOP=1'], {
    input: sql, encoding: 'utf8', timeout: 30000,
    env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1) },
  });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
});
