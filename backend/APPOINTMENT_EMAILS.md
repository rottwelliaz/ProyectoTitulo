# Correos de reservas y recordatorios

Se reutilizan `getEmailService()`, `MAIL_ENABLED`, `SMTP_USER`, `SMTP_APP_PASSWORD`, `SMTP_PORT` y `APP_URL`. No hay dependencias nuevas ni endpoints para forzar envíos.

## Preparación local

Detén el backend antes de regenerar Prisma (Windows puede bloquear su DLL mientras Node está ejecutándose). Desde `backend`:

```powershell
npm.cmd run db:migrate
npm.cmd run prisma:generate
npm.cmd run mail:verify
npm.cmd run start:local
```

Configura `MAIL_ENABLED=true` y `APP_URL=http://localhost:3000` en `backend/.env`, conservando las credenciales SMTP existentes. En otra terminal, desde `Frontend`, ejecuta `npm.cmd run dev`.

La migración `20261127140000_appointment_emails` crea una cola y un trigger de PostgreSQL. No borra citas ni cambia su estado. El trigger inserta trabajos dentro de la transacción de la cita: si la reserva falla, también se revierte la cola. No se envían recibos históricos; se incorporan los recordatorios futuros elegibles de citas existentes.

## Comprobación del flujo

1. Usa cuentas de cliente y barbero con direcciones que controles.
2. Reserva una cita desde el flujo habitual. En un máximo aproximado de un minuto, ambos recibirán su correo. El estado mostrado es el de la cita cuando se procesa la entrega, sin confundir pendiente con confirmada.
3. Para verificar recordatorios sin esperar, ejecuta `npm.cmd run test:appointment-mail`. Usa un reloj simulado, base de datos simulada y transporte JSON de Nodemailer: comprueba antes y después del umbral de 24 horas sin enviar correos reales ni modificar citas.
4. Para comprobar el envío real, reserva con más de 24 horas de anticipación y deja el backend ejecutándose. Consulta la cola `AppointmentEmail` con Prisma Studio (`npx.cmd prisma studio`). Cada cita tiene dos trabajos `booking` y, si corresponde, dos `reminder`, uno por destinatario. No cambies fechas de citas reales para hacer pruebas.

## Funcionamiento y límites

- El backend revisa la cola al iniciar y cada 60 segundos. Debe permanecer ejecutándose; tras reiniciarlo, retoma los pendientes persistidos.
- Se restan 24 horas transcurridas al instante UTC almacenado por Prisma. La fecha del correo se presenta en `America/Santiago`, con horario de verano/invierno y moneda CLP.
- Los recordatorios tienen una tolerancia de 30 minutos después de su vencimiento. Fuera de esa ventana se omiten, evitando recordatorios tardíos después de una interrupción prolongada.
- Si se reserva o reprograma con menos de 24 horas de anticipación, no se crea el recordatorio de esa fecha. Cambiar la fecha cancela los trabajos pendientes anteriores y programa los nuevos recordatorios elegibles. Cancelar o terminar la cita invalida los pendientes.
- `FOR UPDATE SKIP LOCKED` y una actualización atómica permiten que solo una instancia reclame cada entrega; la restricción única evita duplicar su programación.
- Cada destinatario tiene su propio estado: `pending`, `sending`, `sent`, `cancelled`, `failed` o `unknown`. Un fallo no vuelve a enviar al destinatario que ya tuvo éxito.
- Los fallos identificados antes de la aceptación SMTP se reintentan hasta tres intentos, con esperas de 2 y 4 minutos. Los fallos ambiguos quedan `unknown`. También pasan a `unknown` los trabajos `sending` abandonados durante diez minutos.
- SMTP no ofrece entrega exactamente una vez: Gmail puede aceptar un mensaje aunque su respuesta se pierda. Por eso `unknown` no se reenvía automáticamente. Inspecciona la cuenta emisora antes de decidir cualquier intervención manual; no pongas masivamente esos trabajos en `pending`.
- Se bloquea la fila de la cita y se comprueban estado y fecha antes del envío. La cancelación concurrente espera a que termine el envío en curso; una vez confirmada la cancelación, ningún recordatorio puede superar esa comprobación. Un correo aceptado anteriormente por Gmail no puede retirarse.
- Los logs no incluyen destinatarios, contenido ni errores SMTP sin filtrar. Los errores del envío se procesan fuera de la reserva.
- El diseño compartido está en `templates/brandedEmail.ts`, extraído del correo de recuperación. Los correos de bienvenida permanecen sin cambios.

## Prueba de PostgreSQL

La prueba adicional requiere una base local desechable cuyo nombre empiece con `appointment_mail_tests_`. Configura su URL en `APPOINTMENT_MAIL_TEST_DATABASE_URL` en el entorno de la terminal y ejecuta:

```powershell
node --test tests/appointment-notifications-postgres.test.cjs
```

Utiliza `psql` (`PSQL_PATH` permite indicar otra ruta; por defecto PostgreSQL 17 en Windows). Crea un esquema aislado dentro de una transacción que termina en rollback. No usa la base habitual como alternativa. Comprueba programación, anticipación mínima, reprogramación, cancelación, ausencia de duplicados por cambio de estado y rollback de una reserva fallida.

## Correos de cancelación

Antes de aplicar `20261127160000_cancellation_emails`, detén todas las instancias del backend para evitar que un procesador antiguo interprete los nuevos trabajos. Ejecuta `npm.cmd run db:migrate`, `npm.cmd run prisma:generate` y luego `npm.cmd run start:local`.

La nueva migración amplía la cola existente con `kind=cancellation` y `cancelledByRole`. Un trigger del historial de estados genera dos entregas dentro de la transacción de cancelación, conservando el responsable como cliente, barbero o administrador. No genera avisos para cancelaciones históricas. El trigger existente invalida los recordatorios pendientes y el procesador vuelve a comprobar el estado bajo bloqueo de la cita. No se cambia ninguna regla de disponibilidad ni se publican bloques retirados.

Prueba desde localhost con cuentas cuyos correos controles: reserva una cita futura y cancélala desde Mis citas; después prueba otra cita desde el panel del barbero. Comprueba ambos correos en aproximadamente un minuto, el asunto según el responsable y `Estado: Cancelada`. Repetir una cancelación sigue sujeto a las reglas existentes y no añade entregas. Para administración se usan los mismos endpoints autorizados existentes, sin añadir interfaces.

Los fallos SMTP se gestionan en la cola después del commit de cancelación, con los mismos reintentos limitados y estados `unknown` existentes. No envíes manualmente trabajos `unknown` sin comprobar primero si Gmail los aceptó. Las pruebas automatizadas se ejecutan con `npm.cmd run test:appointment-mail` y un transporte simulado.
