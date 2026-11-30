import { Request, Response } from 'express';
import Joi from 'joi';
import prisma from '../config/prisma';
import { AuthRequest } from '../middleware/auth';
import { ScheduleError, scheduleFailure } from '../services/schedule';

export const reviewValidation = Joi.object({
  puntuacion: Joi.number().integer().min(1).max(5).strict().required(),
  comentario: Joi.string().trim().max(500).pattern(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f]*$/).allow('').default(''),
  publicarComentario: Joi.boolean().strict().default(false),
}).required().unknown(false);
interface OwnedAppointment { id: string; clienteId: number; barberoId: number; estado: string; fecha_hora: Date; duracionReservada: number | null; profesional: string; servicio: string | null; profesionalUsuarioId: number }
export function assertReviewOwner(cita: OwnedAppointment | undefined, user: { id: number; rol: string }, now = new Date()) {
  if (!cita || user.rol !== 'cliente' || cita.clienteId !== user.id || cita.profesionalUsuarioId === user.id) throw new ScheduleError(404, 'Atención no disponible');
  if (!['confirmada','finalizada'].includes(cita.estado) || !cita.duracionReservada || cita.duracionReservada <= 0 || +cita.fecha_hora + cita.duracionReservada * 60_000 > +now) throw new ScheduleError(409, 'Podrás confirmar tu atención después de que termine el horario reservado');
}
function failure(res: Response, error: unknown) {
  const known = scheduleFailure(error);
  const code = error as { code?: string; meta?: { code?: string } };
  if (known) return res.status(known.status).json({ message: known.message });
  if (code.code === 'P2002' || code.meta?.code === '23505') return res.status(409).json({ message: 'Ya enviaste una reseña para esta cita' });
  console.error('[reviews] No se pudo procesar la solicitud');
  return res.status(500).json({ message: 'No se pudo procesar la reseña. Inténtalo nuevamente.' });
}
export const myReviewedAppointments = async (req: AuthRequest, res: Response) => {
  try { return res.json(await prisma.$queryRaw`SELECT "citaId" FROM "Review" WHERE "clienteId"=${req.user!.id}`); }
  catch (error) { return failure(res, error); }
};
const attendanceValidation = Joi.object({ asistio: Joi.boolean().strict().required() }).required().unknown(false);
export const appointmentReview = (publish: boolean, confirmAttendance = false) => async (req: AuthRequest, res: Response) => {
  if (req.params.id.length > 100) return res.status(400).json({ message: 'Cita inválida' });
  const validation = confirmAttendance ? attendanceValidation.validate(req.body) : publish ? reviewValidation.validate(req.body) : null;
  if (validation?.error) return res.status(400).json({ message: confirmAttendance ? 'Responde si se realizó tu atención con sí o no.' : 'Selecciona de 1 a 5 estrellas. El comentario es opcional, de hasta 500 caracteres, y la autorización de publicación debe ser verdadera o falsa, sin campos adicionales.' });
  try {
    const result = await prisma.$transaction(async tx => {
      const citas = await tx.$queryRaw<OwnedAppointment[]>`SELECT c."id", c."clienteId", c."barberoId", c."estado",c."fecha_hora",c."duracionReservada",p."usuarioId" AS "profesionalUsuarioId",u."nombre" AS "profesional",COALESCE(c."nombreServicioReservado",s."nombre_servicio") AS "servicio"
        FROM "Cita" c JOIN "BarberProfile" p ON p."id"=c."barberoId" JOIN "User" u ON u."id"=p."usuarioId" LEFT JOIN "Service" s ON s."id"=c."servicioId"
        WHERE c."id"=${req.params.id} FOR UPDATE OF c`;
      const cita = citas[0];
      assertReviewOwner(cita, req.user!);
      const attendance = await tx.$queryRaw<{ asistio: boolean }[]>`SELECT "asistio" FROM "ClientAttendance" WHERE "citaId"=${cita.id}`;
      if (confirmAttendance) {
        if (attendance.length && attendance[0].asistio !== validation!.value.asistio) throw new ScheduleError(409, 'Ya registraste tu respuesta para esta atención');
        if (!attendance.length) await tx.$executeRaw`INSERT INTO "ClientAttendance" ("citaId","clienteId","asistio") VALUES (${cita.id},${req.user!.id},${validation!.value.asistio})`;
        return { asistio: validation!.value.asistio, message: validation!.value.asistio ? 'Gracias por confirmar. Ahora puedes dejar tu reseña.' : 'Gracias por avisarnos. No se publicará ninguna reseña ni se cambiará el estado de la cita.' };
      }
      const existing = await tx.$queryRaw<{ id: number; puntuacion: number; comentario: string; publicarComentario: boolean }[]>`SELECT "id","puntuacion","comentario","publicarComentario" FROM "Review" WHERE "citaId"=${cita.id}`;
      if (!publish) return { id: cita.id, profesional: cita.profesional, servicio: cita.servicio, fecha_hora: cita.fecha_hora, estado: cita.estado, asistio: attendance[0]?.asistio ?? null, resena: existing[0] ?? null };
      if (existing.length) throw new ScheduleError(409, 'Ya enviaste una reseña para esta cita');
      if (attendance[0]?.asistio !== true) throw new ScheduleError(409, 'Primero confirma que se realizó tu atención');
      const { puntuacion, comentario, publicarComentario } = validation!.value;
      await tx.$executeRaw`INSERT INTO "Review" ("citaId","clienteId","barberoId","puntuacion","comentario","publicarComentario") VALUES (${cita.id},${req.user!.id},${cita.barberoId},${puntuacion},${comentario},${publicarComentario && comentario.length > 0})`;
      return { message: '¡Gracias! Tu evaluación fue registrada correctamente.' };
    });
    return res.status(publish ? 201 : 200).json(result);
  } catch (error) { return failure(res, error); }
};
export const publicReviews = async (req: Request, res: Response) => {
  const id = Number(req.params.barberoId), page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(page) || page < 1 || page > 10000) return res.status(400).json({ message: 'Consulta inválida' });
  try {
    const profile = await prisma.barberProfile.findFirst({ where: { id, usuario: { rol: 'barbero', aprobado: true, activo: true } }, select: { id: true } });
    if (!profile) return res.status(404).json({ message: 'Perfil no disponible' });
    const result = await prisma.$transaction(async tx => {
      const [summary] = await tx.$queryRaw<{ total: number; promedio: number | null; totalComentarios: number }[]>`SELECT count(*)::int AS total,avg("puntuacion")::float8 AS promedio,count(*) FILTER (WHERE "publicarComentario" AND trim("comentario")<>'')::int AS "totalComentarios" FROM "Review" WHERE "barberoId"=${id}`;
      const items = await tx.$queryRaw`SELECT r."id",r."puntuacion",r."comentario",r."fecha_publicacion",split_part(trim(u."nombre"),' ',1) AS autor FROM "Review" r JOIN "User" u ON u."id"=r."clienteId" WHERE r."barberoId"=${id} AND r."publicarComentario"=true AND trim(r."comentario")<>'' ORDER BY r."fecha_publicacion" DESC,r."id" DESC LIMIT 10 OFFSET ${(page-1)*10}`;
      return { ...summary, page, items };
    });
    return res.json(result);
  } catch (error) { return failure(res, error); }
};
export const publicRatings = async (_req: Request, res: Response) => {
  try { return res.json(await prisma.$queryRaw`SELECT p."id" AS "barberoId",count(r."id")::int AS total,avg(r."puntuacion")::float8 AS promedio FROM "BarberProfile" p JOIN "User" u ON u."id"=p."usuarioId" LEFT JOIN "Review" r ON r."barberoId"=p."id" WHERE u."rol"='barbero' AND u."aprobado"=true AND u."activo"=true GROUP BY p."id"`); }
  catch (error) { return failure(res, error); }
};
