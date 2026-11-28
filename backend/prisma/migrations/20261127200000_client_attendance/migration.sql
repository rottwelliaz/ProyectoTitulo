CREATE TABLE "ClientAttendance" (
 "citaId" TEXT PRIMARY KEY REFERENCES "Cita"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "clienteId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "asistio" BOOLEAN NOT NULL,
 "fecha_confirmacion" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
);
CREATE FUNCTION verify_client_attendance() RETURNS TRIGGER AS $$
BEGIN
 PERFORM c."id" FROM "Cita" c JOIN "BarberProfile" p ON p."id"=c."barberoId" JOIN "User" u ON u."id"=c."clienteId"
 WHERE c."id"=NEW."citaId" AND c."clienteId"=NEW."clienteId" AND u."rol"='cliente' AND p."usuarioId"<>NEW."clienteId"
 AND c."estado" IN ('confirmada','finalizada') AND c."duracionReservada">0
 AND c."fecha_hora" + c."duracionReservada" * INTERVAL '1 minute' <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') FOR SHARE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Attendance requires an ended owned appointment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER verified_attendance BEFORE INSERT OR UPDATE ON "ClientAttendance" FOR EACH ROW EXECUTE FUNCTION verify_client_attendance();
CREATE OR REPLACE FUNCTION verify_appointment_review() RETURNS TRIGGER AS $$
BEGIN
 PERFORM c."id" FROM "Cita" c JOIN "BarberProfile" p ON p."id"=c."barberoId" JOIN "User" u ON u."id"=c."clienteId"
 JOIN "ClientAttendance" a ON a."citaId"=c."id" AND a."clienteId"=c."clienteId" AND a."asistio"=true
 WHERE c."id"=NEW."citaId" AND c."estado" IN ('confirmada','finalizada') AND c."duracionReservada">0
 AND c."fecha_hora" + c."duracionReservada" * INTERVAL '1 minute' <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
 AND c."clienteId"=NEW."clienteId" AND c."barberoId"=NEW."barberoId" AND p."usuarioId"<>NEW."clienteId" AND u."rol"='cliente' FOR SHARE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review requires client attendance confirmation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER review_invitation ON "CitaCambioEstado";
DROP FUNCTION queue_review_invitation();
CREATE FUNCTION schedule_client_review() RETURNS TRIGGER AS $$
BEGIN
 UPDATE "AppointmentEmail" SET "status"='cancelled' WHERE "citaId"=NEW."id" AND "kind"='review' AND "status" IN ('pending','sending')
 AND ("appointmentAt"<>NEW."fecha_hora" OR NEW."estado" NOT IN ('confirmada','finalizada'));
 IF NEW."clienteId" IS NOT NULL AND NEW."estado" IN ('confirmada','finalizada') AND NEW."duracionReservada">0 THEN
 INSERT INTO "AppointmentEmail" ("citaId","kind","audience","appointmentAt","dueAt")
 VALUES (NEW."id",'review','cliente',NEW."fecha_hora",NEW."fecha_hora" + NEW."duracionReservada" * INTERVAL '1 minute')
 ON CONFLICT ("citaId","kind","audience","appointmentAt") DO UPDATE SET "dueAt"=EXCLUDED."dueAt", "status"='pending'
 WHERE "AppointmentEmail"."status" IN ('pending','cancelled');
 END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER review_confirmation_schedule AFTER INSERT OR UPDATE OF "fecha_hora","estado","duracionReservada","clienteId" ON "Cita"
FOR EACH ROW EXECUTE FUNCTION schedule_client_review();
-- Schedule upcoming appointments only; do not send a historical email backlog.
INSERT INTO "AppointmentEmail" ("citaId","kind","audience","appointmentAt","dueAt")
SELECT "id",'review','cliente',"fecha_hora","fecha_hora" + "duracionReservada" * INTERVAL '1 minute' FROM "Cita"
WHERE "clienteId" IS NOT NULL AND "estado" IN ('confirmada','finalizada') AND "duracionReservada">0
AND "fecha_hora" + "duracionReservada" * INTERVAL '1 minute' >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') ON CONFLICT DO NOTHING;
