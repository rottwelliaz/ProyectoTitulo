import { Prisma } from '@prisma/client';
import { businessRange } from './businessTime';
import { availabilitySnapshot } from './availability';
import { activeStates, durationOf, endOf, freeIntervals } from './schedule';

// Existing individual blocks keep their origins (manual/agenda). No schema change.
export const dayBlockOrigin = (day: string) => `jornada:${day}`;

export async function dayBlockingSnapshot(tx: Prisma.TransactionClient, barberId: number, day: string) {
  const { start, end } = businessRange(day);
  const now = Date.now();
  const windows = await tx.cita.findMany({ where: { barberoId: barberId, estado: 'disponible',
    fecha_hora: { lt: end }, disponibleHasta: { gt: start } } });
  const appointments = await tx.cita.findMany({ where: { barberoId: barberId,
    estado: { in: activeStates }, fecha_hora: { lt: end } } });
  const blocks = await tx.agendaBloqueo.findMany({ where: { barberoId: barberId, inicio: { lt: end }, fin: { gt: start } } });
  // Preserve elapsed time and clip legacy windows crossing midnight. A long
  // published window may have started while still containing future slots.
  const available = freeIntervals(windows.filter(w => +w.disponibleHasta! > now + 1).map(w => ({
    fecha_hora: new Date(Math.max(+start, +w.fecha_hora, now + 1)),
    disponibleHasta: new Date(Math.min(+end, +w.disponibleHasta!)),
  })), appointments, blocks);
  const reservations = appointments.filter(c => !durationOf(c) || endOf(c.fecha_hora, durationOf(c)!) > start);
  const ownBlocks = blocks.filter(b => b.origen === dayBlockOrigin(day) && b.tipo === 'bloqueado' && b.inicio >= start && b.fin <= end);
  const { revision } = await availabilitySnapshot(tx, barberId, start, end);
  return { revision, available, ownBlocks, reservasExistentes: reservations.length };
}
