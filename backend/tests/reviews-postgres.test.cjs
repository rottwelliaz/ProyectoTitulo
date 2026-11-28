const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const databaseUrl=process.env.APPOINTMENT_MAIL_TEST_DATABASE_URL;
test('PostgreSQL: reseñas verificadas, unicidad, promedio real e invitaciones tras finalizar', {skip:!databaseUrl},()=>{
 const url=new URL(databaseUrl);
 if(!['localhost','127.0.0.1'].includes(url.hostname)||!/^\/appointment_mail_tests_[a-z0-9_]+$/.test(url.pathname)) throw Error('Usa una base local desechable appointment_mail_tests_*');
 const sql=`BEGIN; CREATE SCHEMA review_test_${process.pid}; SET LOCAL search_path TO review_test_${process.pid};
 CREATE TABLE "User" ("id" INTEGER PRIMARY KEY,"rol" TEXT,"nombre" TEXT);
 CREATE TABLE "BarberProfile" ("id" INTEGER PRIMARY KEY,"usuarioId" INTEGER);
 CREATE TABLE "Cita" ("id" TEXT PRIMARY KEY,"clienteId" INTEGER,"barberoId" INTEGER,"estado" TEXT,"fecha_hora" TIMESTAMP,"duracionReservada" INTEGER DEFAULT 60,"fecha_creacion" TIMESTAMP DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'));
 CREATE TABLE "CitaCambioEstado" ("citaId" TEXT,"estadoAnterior" TEXT,"estadoNuevo" TEXT,"responsableId" INTEGER);
 ${readFileSync(path.join(__dirname,'../prisma/migrations/20261127140000_appointment_emails/migration.sql'),'utf8')}
 ${readFileSync(path.join(__dirname,'../prisma/migrations/20261127160000_cancellation_emails/migration.sql'),'utf8')}
 ${readFileSync(path.join(__dirname,'../prisma/migrations/20261127180000_verified_reviews/migration.sql'),'utf8')}
 INSERT INTO "User" VALUES(1,'cliente','María Cliente'),(2,'barbero','Barbero Uno'),(3,'cliente','Otro Cliente');
 INSERT INTO "BarberProfile" VALUES(7,2),(8,2);
 INSERT INTO "Cita"("id","clienteId","barberoId","estado","fecha_hora") VALUES ('a',1,7,'confirmada','2030-01-01'),('b',3,7,'finalizada','2030-01-01'),('pending',1,7,'pendiente','2030-01-01'),('cancelled',1,7,'cancelada','2030-01-01');
 DO $$ BEGIN IF EXISTS(SELECT 1 FROM "AppointmentEmail" WHERE "kind"='review') THEN RAISE EXCEPTION 'Invitation without transition'; END IF; END $$;
 UPDATE "Cita" SET "estado"='finalizada' WHERE "id"='a';
 INSERT INTO "CitaCambioEstado" VALUES('a','confirmada','finalizada',2),('a','confirmada','finalizada',2);
 DO $$ BEGIN IF (SELECT count(*) FROM "AppointmentEmail" WHERE "kind"='review')<>1 THEN RAISE EXCEPTION 'Missing or duplicated invitation'; END IF; END $$;
 INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('a',1,7,5,'Excelente atención'),('b',3,7,4,'Muy buen servicio');
 DO $$ BEGIN
 IF (SELECT avg("puntuacion") FROM "Review" WHERE "barberoId"=7)<>4.5 THEN RAISE EXCEPTION 'Wrong average'; END IF;
 IF EXISTS(SELECT 1 FROM "Review" WHERE "barberoId"=8) THEN RAISE EXCEPTION 'Wrong professional'; END IF;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('a',1,7,5,'Excelente atención'); RAISE EXCEPTION 'Duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('pending',1,7,5,'Excelente atención'); RAISE EXCEPTION 'Pending accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('cancelled',1,7,5,'Excelente atención'); RAISE EXCEPTION 'Cancelled accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('a',3,7,5,'Excelente atención'); RAISE EXCEPTION 'Wrong client accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('a',1,8,5,'Excelente atención'); RAISE EXCEPTION 'Wrong barber accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 END $$;
 SAVEPOINT failed_completion;
 UPDATE "Cita" SET "estado"='finalizada' WHERE "id"='pending';
 INSERT INTO "CitaCambioEstado" VALUES('pending','confirmada','finalizada',2);
 ROLLBACK TO SAVEPOINT failed_completion;
 DO $$ BEGIN IF EXISTS(SELECT 1 FROM "AppointmentEmail" WHERE "citaId"='pending' AND "kind"='review') THEN RAISE EXCEPTION 'Failed completion queued invitation'; END IF; END $$;
 ${readFileSync(path.join(__dirname,'../prisma/migrations/20261127200000_client_attendance/migration.sql'),'utf8')}
 INSERT INTO "Cita"("id","clienteId","barberoId","estado","fecha_hora") VALUES('client-yes',1,7,'confirmada',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')-INTERVAL '2 hours'),('client-no',1,7,'confirmada',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')-INTERVAL '2 hours'),('too-early',1,7,'confirmada',(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')+INTERVAL '1 hour');
 DO $$ BEGIN
 IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='client-yes' AND "kind"='review')<>1 THEN RAISE EXCEPTION 'Missing invitation without professional finalization'; END IF;
 IF EXISTS(SELECT 1 FROM "AppointmentEmail" WHERE "citaId"='client-yes' AND "kind"='review' AND "dueAt"<>"appointmentAt"+INTERVAL '60 minutes') THEN RAISE EXCEPTION 'Incorrect attendance invitation time'; END IF;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('client-yes',1,7,5,'Excelente atención'); RAISE EXCEPTION 'Missing confirmation accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO "ClientAttendance"("citaId","clienteId","asistio") VALUES('too-early',1,true); RAISE EXCEPTION 'Future attendance accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO "ClientAttendance"("citaId","clienteId","asistio") VALUES('client-yes',3,true); RAISE EXCEPTION 'Other client attendance accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 END $$;
 INSERT INTO "ClientAttendance"("citaId","clienteId","asistio") VALUES('client-yes',1,true),('client-no',1,false);
 INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('client-yes',1,7,5,'Excelente atención');
 DO $$ BEGIN
 IF (SELECT "estado" FROM "Cita" WHERE "id"='client-yes')<>'confirmada' THEN RAISE EXCEPTION 'Client confirmation changed reservation state'; END IF;
 BEGIN INSERT INTO "Review"("citaId","clienteId","barberoId","puntuacion","comentario") VALUES('client-no',1,7,5,'Excelente atención'); RAISE EXCEPTION 'Negative confirmation accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 END $$;
 UPDATE "Cita" SET "fecha_hora"="fecha_hora"+INTERVAL '1 hour' WHERE "id"='too-early';
 DO $$ BEGIN IF (SELECT count(*) FROM "AppointmentEmail" WHERE "citaId"='too-early' AND "kind"='review' AND "status"='pending')<>1 THEN RAISE EXCEPTION 'Rescheduled invitation duplicated'; END IF; END $$;
 UPDATE "Cita" SET "estado"='cancelada' WHERE "id"='too-early';
 DO $$ BEGIN IF EXISTS(SELECT 1 FROM "AppointmentEmail" WHERE "citaId"='too-early' AND "kind"='review' AND "status"='pending') THEN RAISE EXCEPTION 'Cancelled invitation active'; END IF; END $$;
 ROLLBACK;`;
 const r=spawnSync(process.env.PSQL_PATH||'C:/Program Files/PostgreSQL/17/bin/psql.exe',['-X','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8',timeout:30000,env:{...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:url.pathname.slice(1)}});
 assert.equal(r.status,0,r.error?.message||r.stderr);
});
