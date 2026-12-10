require('./security-env.cjs');
require('ts-node/register');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../src/config/prisma').default;
const { reviewValidation, assertReviewOwner, appointmentReview, publicReviews } = require('../src/controllers/reviews');
const { reviewInvitation } = require('../src/templates/reviewInvitation');
const { createEmailService } = require('../src/services/mail');
const { deliveryIsCurrent } = require('../src/services/appointmentNotifications');
const nodemailer = require('nodemailer');
const cita = { id: 'owned', clienteId: 1, barberoId: 7, profesionalUsuarioId: 2, profesional: 'Barbero', servicio: 'Corte', estado: 'finalizada', duracionReservada:60, fecha_hora: new Date('2026-11-26T15:00:00Z') };
const actor = { id: 1, rol: 'cliente' };
const res = () => ({ statusCode: 200, status(code) { this.statusCode=code; return this; }, json(body) { this.body=body; return this; } });
test('puntuación obligatoria 1 a 5, comentario opcional hasta 500 y consentimiento booleano explícito', () => {
  for (const puntuacion of [1,2,3,4,5]) assert.equal(reviewValidation.validate({ puntuacion, comentario: 'Excelente atención' }).error, undefined);
  for (const puntuacion of [0,6,1.2,'5',null]) assert.ok(reviewValidation.validate({ puntuacion, comentario:'Excelente atención' }).error);
  for (const comentario of ['', '   ', 'corto', 'x'.repeat(500)]) assert.equal(reviewValidation.validate({ puntuacion:5, comentario }).error, undefined);
  for (const comentario of ['x'.repeat(501), '\u0001', null, 42]) assert.ok(reviewValidation.validate({ puntuacion:5, comentario }).error);
  assert.ok(reviewValidation.validate({ comentario:'Sin puntuación' }).error);
  assert.deepEqual(reviewValidation.validate({ puntuacion:4 }).value, { puntuacion:4, comentario:'', publicarComentario:false });
  for (const publicarComentario of ['true', 'false', 0, 1, null]) assert.ok(reviewValidation.validate({ puntuacion:5, publicarComentario }).error);
  for (const field of ['clienteId','barberoId','citaId']) assert.ok(reviewValidation.validate({ puntuacion:5, comentario:'Excelente atención', [field]:99 }).error);
});

for (const [puntuacion, comentario, publicarComentario, storedVisibility] of [
  [5, 'Excelente atención', true, true],
  [4, 'Comentario solo para mí', false, false],
  [5, '', false, false],
  [3, '', true, false],
]) test(`guarda puntuación ${puntuacion}, comentario ${JSON.stringify(comentario)} y visibilidad ${storedVisibility}`, async t => {
  let inserted;
  t.mock.method(prisma,'$transaction',async callback=>callback({
    $queryRaw:async sql=>sql.join('').includes('FROM "Cita"')?[cita]:sql.join('').includes('ClientAttendance')?[{asistio:true}]:[],
    $executeRaw:async (_sql,...values)=>{inserted=values;return 1;},
  }));
  const result=res();await appointmentReview(true)({user:actor,params:{id:'owned'},body:{puntuacion,comentario,publicarComentario}},result);
  assert.equal(result.statusCode,201);
  assert.deepEqual(inserted,['owned',1,7,puntuacion,comentario,storedVisibility]);
});

test('el propietario puede consultar su comentario privado con la autenticación existente', async t => {
  const review={id:1,puntuacion:4,comentario:'Solo para el autor',publicarComentario:false};
  t.mock.method(prisma,'$transaction',async callback=>callback({
    $queryRaw:async sql=>sql.join('').includes('FROM "Cita"')?[cita]:sql.join('').includes('ClientAttendance')?[{asistio:true}]:[review],
  }));
  const result=res();await appointmentReview(false)({user:actor,params:{id:'owned'}},result);
  assert.equal(result.statusCode,200);assert.deepEqual(result.body.resena,review);
});
for (const estado of ['pendiente','cancelada','rechazada','inasistencia','disponible']) test(`${estado} no permite reseñas`, () => {
  assert.throws(() => assertReviewOwner({ ...cita, estado }, actor));
});
test('solo el cliente propietario, sin autorreseñas ni referencias manipuladas', () => {
  assert.doesNotThrow(() => assertReviewOwner(cita, actor));
  assert.throws(() => assertReviewOwner(cita, { ...actor, id:3 }));
  assert.throws(() => assertReviewOwner(cita, { ...actor, rol:'barbero' }));
  assert.throws(() => assertReviewOwner({ ...cita, profesionalUsuarioId:1 }, actor));
});
test('publicación usa dueño y barbero de la cita; repetición devuelve 409 y no vuelve a insertar', async t => {
  let saved=false, writes=0;
  t.mock.method(prisma,'$transaction', async callback => callback({
    $queryRaw: async sql => sql.join('').includes('FROM "Cita"') ? [cita] : sql.join('').includes('ClientAttendance') ? [{asistio:true}] : saved ? [{ id:1 }] : [],
    $executeRaw: async (_sql,...values) => { assert.deepEqual(values.slice(0,3),['owned',1,7]); writes++; saved=true; return 1; },
  }));
  const handler=appointmentReview(true), request={user:actor,params:{id:'owned'},body:{puntuacion:5,comentario:'Excelente atención'}};
  const first=res(); await handler(request,first); assert.equal(first.statusCode,201);
  const second=res(); await handler(request,second); assert.equal(second.statusCode,409); assert.equal(writes,1);
});

test('confirmada al terminar el intervalo permite confirmar, nunca antes ni sin duración',()=>{
  const ended={...cita,estado:'confirmada'};
  assert.doesNotThrow(()=>assertReviewOwner(ended,actor,new Date(+cita.fecha_hora+3600000)));
  assert.throws(()=>assertReviewOwner(ended,actor,new Date(+cita.fecha_hora+3599999)));
  assert.throws(()=>assertReviewOwner({...ended,duracionReservada:null},actor));
});
for(const answer of [true,false]) test(`respuesta cliente ${answer}: se persiste sin cambiar estado ni permitir duplicados`,async t=>{
  let attendance=[],writes=0;
  const appointment={...cita,estado:'confirmada'};
  t.mock.method(prisma,'$transaction',async cb=>cb({
    $queryRaw:async sql=>sql.join('').includes('FROM "Cita"')?[appointment]:attendance,
    $executeRaw:async(_sql,...values)=>{writes++;attendance=[{asistio:values[2]}];return 1;},
  }));
  const req={user:actor,params:{id:'owned'},body:{asistio:answer}};
  const first=res();await appointmentReview(false,true)(req,first);assert.equal(first.statusCode,200);assert.equal(first.body.asistio,answer);
  const again=res();await appointmentReview(false,true)(req,again);assert.equal(again.statusCode,200);assert.equal(writes,1);
  const opposite=res();await appointmentReview(false,true)({...req,body:{asistio:!answer}},opposite);assert.equal(opposite.statusCode,409);
  assert.equal(appointment.estado,'confirmada');
});
for(const [scenario, attendance] of [['sin respuesta', []], ['atención no recibida', [{asistio:false}]]]) test(`no publica la reseña: ${scenario}`,async t=>{
  t.mock.method(prisma,'$transaction',async cb=>cb({$queryRaw:async sql=>sql.join('').includes('FROM "Cita"')?[cita]:sql.join('').includes('ClientAttendance')?attendance:[],$executeRaw:async()=>{throw Error('No debe publicar');}}));
  const result=res();await appointmentReview(true)({user:actor,params:{id:'owned'},body:{puntuacion:5,comentario:'Excelente atención'}},result);assert.equal(result.statusCode,409);
});
test('cita ajena no inserta ni devuelve datos privados', async t => {
  t.mock.method(prisma,'$transaction',async cb=>cb({$queryRaw:async()=>[{...cita,clienteId:99}],$executeRaw:async()=>{throw Error('No debe insertar');}}));
  const result=res(); await appointmentReview(false)({user:actor,params:{id:'owned'}},result);
  assert.equal(result.statusCode,404); assert.equal(result.body.profesional,undefined);
});
test('reseñas públicas filtran profesional correcto, resumen y privacidad de autor', async t => {
  const original=prisma.barberProfile.findFirst;
  prisma.barberProfile.findFirst=async ({where})=>{assert.equal(where.id,7);return {id:7};};
  t.after(()=>{prisma.barberProfile.findFirst=original;});
  t.mock.method(prisma,'$transaction',async cb=>cb({$queryRaw:async (sql,...values)=>{
    assert.ok(values.includes(7));
    return sql.join('').includes('count(*)') ? [{total:2,promedio:4.5}] : [{id:1,autor:'María',puntuacion:5,comentario:'Excelente atención'}];
  }}));
  const result=res();await publicReviews({params:{barberoId:'7'},query:{page:'1'}},result);
  assert.equal(result.body.promedio,4.5);assert.equal(result.body.items[0].autor,'María');
  assert.equal(result.body.items[0].clienteId,undefined);
});
test('invitación SMTP simulada usa APP_URL y cita, sin credenciales ni acceso anónimo', async () => {
  const appointment={...cita,cliente:{nombre:'Cliente <Prueba>',email:'client@example.invalid'},barbero:{usuario:{nombre:'Barbero'},lugarTrabajo:null},nombreServicioReservado:'Corte',precioReservado:12000,servicio:null};
  const service=createEmailService({user:'sender@example.invalid',password:'test-only',port:465,appUrl:'http://localhost:3000'},nodemailer.createTransport({jsonTransport:true}));
  const message=JSON.parse((await service.send(reviewInvitation(appointment,service.appUrl))).message);
  assert.equal(message.subject,'¿Cómo fue tu atención? Déjanos tu reseña | Conce Barber Club');
  assert.match(message.text,/http:\/\/localhost:3000\/resena\?cita=owned/);
  assert.match(message.text,/Inicia sesión/);assert.match(message.html,/Cliente &lt;Prueba&gt;/);
  assert.doesNotMatch(message.text,/token=/);
  assert.equal(deliveryIsCurrent({kind:'review',audience:'cliente'},appointment,new Date()),true);
  assert.equal(deliveryIsCurrent({kind:'review',audience:'cliente'},{...appointment,estado:'pendiente'},new Date()),false);
});
