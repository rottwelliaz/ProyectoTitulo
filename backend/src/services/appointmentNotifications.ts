import prisma from '../config/prisma';
import { getEmailService, EmailService } from './mail';
import { appointmentEmail, appointmentEmailInclude, EmailAppointment } from '../templates/appointmentEmail';
import { cancellationEmail } from '../templates/cancellationEmail';
import { reviewInvitation } from '../templates/reviewInvitation';

export const DAY_MS = 24 * 60 * 60_000;
export const REMINDER_GRACE_MS = 30 * 60_000;
export interface AppointmentEmailJob {
  id: number; citaId: string; kind: string; audience: string;
  appointmentAt: Date; dueAt: Date; attempts: number;
  cancelledByRole?: string | null;
}
export function deliveryIsCurrent(job: AppointmentEmailJob, cita: EmailAppointment | null, now: Date): boolean {
  if (job.kind === 'review') return Boolean(cita?.cliente && ['confirmada','finalizada'].includes(cita.estado) && cita.duracionReservada && cita.duracionReservada > 0 && +cita.fecha_hora + cita.duracionReservada * 60_000 <= +now && job.audience === 'cliente');
  if (job.kind === 'cancellation') return Boolean(cita?.cliente && cita.estado === 'cancelada' && +cita.fecha_hora === +job.appointmentAt);
  return Boolean(cita?.cliente && ['pendiente', 'confirmada'].includes(cita.estado)
    && +cita.fecha_hora === +job.appointmentAt && +cita.fecha_hora > +now
    && (job.kind !== 'reminder' || (+now >= +job.appointmentAt - DAY_MS && +now <= +job.appointmentAt - DAY_MS + REMINDER_GRACE_MS)));
}
export function failureStatus(error: unknown, attempts: number): 'pending' | 'failed' | 'unknown' {
  const code = (error as { code?: string } | null)?.code;
  // Retry only failures known to occur before message acceptance. A timeout or
  // disconnect after DATA is ambiguous: automatic retry could duplicate email.
  if (code && ['EDNS', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNECTION', 'ECONNREFUSED', 'EAUTH', 'EENVELOPE'].includes(code)) return attempts < 3 ? 'pending' : 'failed';
  return 'unknown';
}

export async function processAppointmentEmails(options: { now?: () => Date; service?: EmailService; db?: typeof prisma; limit?: number } = {}) {
  const db = options.db ?? prisma;
  const service = options.service ?? getEmailService();
  if (!service) return 0;
  const clock = options.now ?? (() => new Date());
  const now = clock();
  // A crashed sender is never automatically resent: acceptance by Gmail may
  // have happened before the process stopped. Keep it for explicit inspection.
  await db.$executeRaw`UPDATE "AppointmentEmail" SET "status" = 'unknown' WHERE "status" = 'sending' AND "claimedAt" < (${new Date(+now - 10 * 60_000)}::timestamptz AT TIME ZONE 'UTC')`;
  let processed = 0;
  for (let i = 0; i < (options.limit ?? 10); i++) {
    const time = clock();
    // Atomic claim + SKIP LOCKED coordinates all backend instances. Only one
    // worker can ever own a pending delivery; state survives backend restarts.
    const jobs = await db.$queryRaw<AppointmentEmailJob[]>`
      WITH candidate AS (
        SELECT "id" FROM "AppointmentEmail" WHERE "status" = 'pending' AND "dueAt" <= (${time}::timestamptz AT TIME ZONE 'UTC')
        ORDER BY "dueAt", "id" FOR UPDATE SKIP LOCKED LIMIT 1
      ) UPDATE "AppointmentEmail" j SET "status" = 'sending', "claimedAt" = (${time}::timestamptz AT TIME ZONE 'UTC'), "attempts" = "attempts" + 1
      FROM candidate WHERE j."id" = candidate."id" RETURNING j.*`;
    const job = jobs[0];
    if (!job) break;
    processed++;
    try {
      // Lock the appointment before the final check and SMTP send. A concurrent
      // cancellation waits for an in-flight send; after cancellation commits,
      // no reminder can pass this check. The lock order matches status updates.
      await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Cita" WHERE "id" = ${job.citaId} FOR UPDATE`;
      const cita = await tx.cita.findUnique({ where: { id: job.citaId }, include: appointmentEmailInclude });
      if (job.kind === 'review') {
        const answered = await tx.$queryRaw<{ citaId: string }[]>`SELECT "citaId" FROM "ClientAttendance" WHERE "citaId"=${job.citaId} UNION SELECT "citaId" FROM "Review" WHERE "citaId"=${job.citaId}`;
        if (answered.length) {
          await tx.$executeRaw`UPDATE "AppointmentEmail" SET "status" = 'cancelled' WHERE "id" = ${job.id} AND "status" = 'sending'`;
          return;
        }
      }
      if (!deliveryIsCurrent(job, cita, clock())) {
        await tx.$executeRaw`UPDATE "AppointmentEmail" SET "status" = 'cancelled' WHERE "id" = ${job.id} AND "status" = 'sending'`;
        return;
      }
      await service.send(job.kind === 'review' ? reviewInvitation(cita!, service.appUrl) : job.kind === 'cancellation'
        ? cancellationEmail(cita!, job.audience, job.cancelledByRole, service.appUrl)
        : appointmentEmail(cita!, job.kind, job.audience, service.appUrl));
      await tx.$executeRaw`UPDATE "AppointmentEmail" SET "status" = 'sent', "sentAt" = (${clock()}::timestamptz AT TIME ZONE 'UTC') WHERE "id" = ${job.id} AND "status" = 'sending'`;
      }, { timeout: 60_000, maxWait: 10_000 });
    } catch (error) {
      const status = failureStatus(error, job.attempts);
      const retryAt = new Date(+clock() + job.attempts * 2 * 60_000);
      await db.$executeRaw`UPDATE "AppointmentEmail" SET "status" = ${status}, "dueAt" = (${retryAt}::timestamptz AT TIME ZONE 'UTC') WHERE "id" = ${job.id} AND "status" = 'sending'`;
      console.error('[appointment-mail] Falló una entrega; revisa la cola y mail:verify. No se imprimen destinatarios ni contenido.');
    }
  }
  return processed;
}

export function startAppointmentNotifications() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await processAppointmentEmails(); }
    catch { console.error('[appointment-mail] No se pudo procesar la cola. Revisa las migraciones y la configuración de correo.'); }
    finally { running = false; }
  };
  void tick();
  const timer = setInterval(() => { void tick(); }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
