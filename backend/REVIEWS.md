# Reseñas verificadas

Al terminar el intervalo de una cita `confirmada` o `finalizada`, el cliente recibe una invitación para responder «¿Se realizó tu atención?». Una respuesta positiva persistida habilita la reseña; una negativa la bloquea. El profesional no necesita finalizar la cita. La confirmación del cliente no cambia el estado de la reserva ni la marca automáticamente como finalizada.

## Activación

Detén todas las instancias del backend antes de aplicar la migración para que un procesador antiguo no descarte trabajos del nuevo tipo `review`.

Desde `backend`:

```powershell
npm.cmd run db:migrate
npm.cmd run prisma:generate
npm.cmd run mail:verify
npm.cmd run start:local
```

Conserva las credenciales actuales en `backend/.env`, con `MAIL_ENABLED=true` y `APP_URL=http://localhost:3000`. No hay variables ni dependencias nuevas. Desde `Frontend`, en otra terminal, ejecuta `npm.cmd run dev`.

La migración `20261127180000_verified_reviews` agrega `Review`. La migración posterior `20261127200000_client_attendance` agrega `ClientAttendance` y programa la invitación al final de la duración reservada, utilizando los instantes UTC existentes. Se programan citas próximas, sin enviar masivamente invitaciones históricas. El historial permite acceder a citas anteriores elegibles sin correo. Las reseñas existentes se conservan. Las reseñas y confirmaciones siguen la eliminación administrativa de su cita, tal como la política existente de eliminación de cuentas.

## Flujo local

1. Usa una cita de prueba confirmada de un cliente y barbero con direcciones que controles. Debe terminar el intervalo completo, incluida la duración reservada; no basta con su hora de inicio. No alteres fechas ni estados de citas reales para hacer pruebas.
2. El barbero no necesita pulsar Finalizar. Al terminar la cita, el historial muestra «Confirmar atención» y el procesador envía la invitación en aproximadamente un minuto.
3. Responde «Sí, recibí la atención» para habilitar la reseña, o «No, no se realizó» para registrar que no corresponde evaluar. La respuesta se guarda una sola vez; repetir la misma respuesta es seguro y cambiarla se rechaza. Una duración histórica desconocida no se inventa: esa cita requiere revisión antes de poder confirmar.
4. El enlace `/resena?cita=...` exige la cuenta de cliente propietaria. Sin sesión, el login conserva el destino y vuelve al formulario después de autenticar.
5. Después de confirmar positivamente, selecciona de 1 a 5 estrellas, escribe entre 10 y 500 caracteres y publica. El backend obtiene cliente y profesional desde la cita; no acepta esas referencias en el cuerpo de la solicitud ni una confirmación de asistencia dentro de la publicación.
6. Comprueba `Reseña enviada` en Mis citas, el comentario en el perfil público del barbero y su promedio/cantidad en el catálogo. Las reseñas públicas muestran solo el nombre de pila y se paginan de 10 en 10.
7. Un cliente distinto, un barbero, una cita pendiente o cancelada y una segunda publicación deben ser rechazados. No hay endpoints para que el profesional edite o elimine comentarios negativos.

Los comentarios se almacenan como texto y se muestran con el escape de React. No se interpretan como HTML. El servidor y PostgreSQL comprueban propietario, horario terminado, estado permitido y confirmación positiva persistida, además de la unicidad de la reseña. Las citas canceladas, rechazadas, pendientes o con inasistencia no habilitan confirmación ni reseña. Reprogramar actualiza la invitación pendiente y cancelar la invalida. Si el cliente ya respondió o publicó, el procesador omite la invitación pendiente.

Los fallos de Gmail no alteran la reserva ni la confirmación del cliente. Se conservan los reintentos limitados y el tratamiento de entregas ambiguas `unknown` de la cola actual. Los otros correos no cambian.

## Pruebas

```powershell
# Desde backend: validaciones, permisos, invitaciones y transporte simulado
node --test tests/reviews.test.cjs tests/appointment-notifications.test.cjs
npm.cmd test

# Desde Frontend: formulario móvil/escritorio, login, privacidad, historial y catálogo
npx.cmd playwright test tests/reviews.spec.ts
npm.cmd run build
```

`tests/reviews-postgres.test.cjs` requiere `APPOINTMENT_MAIL_TEST_DATABASE_URL` con una base local desechable cuyo nombre empiece por `appointment_mail_tests_`. Usa `psql` (ruta configurable mediante `PSQL_PATH`) y prueba las migraciones en un esquema aislado dentro de una transacción que termina en rollback. Comprueba promedio real, profesional correcto, unicidad, permisos en PostgreSQL y ausencia de invitaciones duplicadas o de operaciones revertidas. No utiliza la base habitual como alternativa.
