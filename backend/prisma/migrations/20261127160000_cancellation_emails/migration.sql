ALTER TABLE "AppointmentEmail" ADD COLUMN "cancelledByRole" TEXT;
ALTER TABLE "AppointmentEmail" DROP CONSTRAINT "AppointmentEmail_kind_check";
ALTER TABLE "AppointmentEmail" ADD CONSTRAINT "AppointmentEmail_kind_check" CHECK ("kind" IN ('booking','reminder','cancellation'));

-- History is inserted after the conditional status change, in the SAME transaction.
-- A rollback or repeated/invalid cancellation can never create deliveries.
CREATE FUNCTION queue_cancellation_emails() RETURNS TRIGGER AS $$
DECLARE actor_role TEXT;
BEGIN
  IF NEW."estadoNuevo" = 'cancelada' AND NEW."estadoAnterior" IN ('pendiente','confirmada') THEN
    SELECT "rol"::TEXT INTO actor_role FROM "User" WHERE "id" = NEW."responsableId";
    INSERT INTO "AppointmentEmail" ("citaId","kind","audience","appointmentAt","dueAt","cancelledByRole")
    SELECT c."id",'cancellation',a,c."fecha_hora",CURRENT_TIMESTAMP AT TIME ZONE 'UTC',COALESCE(actor_role,'admin')
    FROM "Cita" c CROSS JOIN unnest(ARRAY['cliente','barbero']) a
    WHERE c."id" = NEW."citaId" AND c."estado" = 'cancelada' AND c."clienteId" IS NOT NULL
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER cancellation_email_queue AFTER INSERT ON "CitaCambioEstado"
FOR EACH ROW EXECUTE FUNCTION queue_cancellation_emails();
