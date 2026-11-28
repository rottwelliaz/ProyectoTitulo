CREATE TABLE "Review" (
 "id" SERIAL PRIMARY KEY,
 "citaId" TEXT NOT NULL REFERENCES "Cita"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "clienteId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "barberoId" INTEGER NOT NULL REFERENCES "BarberProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "puntuacion" INTEGER NOT NULL CHECK ("puntuacion" BETWEEN 1 AND 5),
 "comentario" TEXT NOT NULL CHECK (char_length(trim("comentario")) BETWEEN 10 AND 500),
 "fecha_publicacion" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
);
CREATE UNIQUE INDEX "Review_citaId_key" ON "Review"("citaId");
CREATE INDEX "Review_barberoId_fecha_publicacion_idx" ON "Review"("barberoId","fecha_publicacion");
CREATE FUNCTION verify_appointment_review() RETURNS TRIGGER AS $$
BEGIN
 PERFORM c."id" FROM "Cita" c JOIN "BarberProfile" p ON p."id"=c."barberoId"
 JOIN "User" u ON u."id"=c."clienteId"
 WHERE c."id"=NEW."citaId" AND c."estado"='finalizada'
 AND c."clienteId"=NEW."clienteId" AND c."barberoId"=NEW."barberoId"
 AND p."usuarioId" <> NEW."clienteId" AND u."rol"='cliente' FOR SHARE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review requires a completed owned appointment' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER verified_review BEFORE INSERT OR UPDATE ON "Review" FOR EACH ROW EXECUTE FUNCTION verify_appointment_review();

ALTER TABLE "AppointmentEmail" DROP CONSTRAINT "AppointmentEmail_kind_check";
ALTER TABLE "AppointmentEmail" ADD CONSTRAINT "AppointmentEmail_kind_check" CHECK ("kind" IN ('booking','reminder','cancellation','review'));
CREATE FUNCTION queue_review_invitation() RETURNS TRIGGER AS $$
BEGIN
 IF NEW."estadoNuevo"='finalizada' AND NEW."estadoAnterior"='confirmada' THEN
 INSERT INTO "AppointmentEmail" ("citaId","kind","audience","appointmentAt","dueAt")
 SELECT c."id",'review','cliente',c."fecha_hora",CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
 FROM "Cita" c WHERE c."id"=NEW."citaId" AND c."estado"='finalizada' AND c."clienteId" IS NOT NULL
 ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER review_invitation AFTER INSERT ON "CitaCambioEstado" FOR EACH ROW EXECUTE FUNCTION queue_review_invitation();
