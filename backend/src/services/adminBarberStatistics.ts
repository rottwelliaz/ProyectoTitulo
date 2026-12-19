import { Temporal } from '@js-temporal/polyfill';
import prisma from '../config/prisma';
import { BUSINESS_TIME_ZONE, businessDate, businessRange } from './businessTime';

export function adminStatisticsRange(query: Record<string, unknown>) {
  const { desde, hasta } = query;
  if (Object.keys(query).some(key => !['desde', 'hasta'].includes(key)) ||
      typeof desde !== 'string' || typeof hasta !== 'string' ||
      !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(desde) || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    throw new RangeError('Indica solamente desde y hasta con formato YYYY-MM-DD y año mayor que cero');
  }
  const days = Temporal.PlainDate.from(desde).until(Temporal.PlainDate.from(hasta)).days;
  if (days < 0 || days > 365) throw new RangeError('El período debe tener entre 1 y 366 días');
  return { start: businessRange(desde).start, end: businessRange(hasta).end };
}

interface Attention {
  fecha: Date; servicioId: string; servicio: string; precio: number | null; comision: number | null;
}

export async function adminBarberStatistics(barberoId: number, start: Date, end: Date, now = new Date()) {
  // One snapshot, no client/payment projection and no join to the current price.
  // A confirmed reservation alone is not proof that the service took place.
  // The old lifecycle migration backfilled catalog prices: its baseline marks
  // those amounts as unverifiable. Preserve the rows, but exclude their amounts.
  const rows = await prisma.$queryRaw<Attention[]>`
    WITH realizadas AS (SELECT c."fecha_hora" AS fecha, c."id" AS orden,
      COALESCE(c."servicioId", 'historico:' || COALESCE(NULLIF(c."nombreServicioReservado", ''), 'sin-nombre')) AS "servicioId",
      COALESCE(NULLIF(c."nombreServicioReservado", ''), 'Servicio histórico sin nombre') AS servicio,
      CASE WHEN c."precioReservado" >= 0 AND NOT EXISTS (
        SELECT 1 FROM "CitaCambioEstado" history WHERE history."citaId" = c."id" AND history."origen" = 'migracion'
      ) THEN c."precioReservado" END AS precio
    FROM "Cita" c
    LEFT JOIN "ClientAttendance" a ON a."citaId" = c."id" AND a."clienteId" = c."clienteId"
    WHERE c."barberoId" = ${barberoId}
      AND (c."estado" = 'finalizada' OR (c."estado" = 'confirmada' AND a."asistio" = TRUE))
      AND a."asistio" IS DISTINCT FROM FALSE
      AND c."duracionReservada" > 0
      AND c."fecha_hora" + c."duracionReservada" * INTERVAL '1 minute' <= (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC')
      AND c."fecha_hora" >= (${start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
      AND c."fecha_hora" < (${end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    ) SELECT fecha, "servicioId", servicio, precio, round(precio::numeric * 0.02)::float8 AS comision
    FROM realizadas ORDER BY fecha DESC, orden DESC`;
  const first = Temporal.PlainDate.from(businessDate(start));
  const last = Temporal.PlainDate.from(businessDate(new Date(+end - 1)));
  const agrupacion = first.until(last).days < 62 ? 'dia' : 'mes';
  const servicios = new Map<string, { id: string; nombre: string; atenciones: number; ingresosReferenciales: number; comision: number; atencionesSinPrecio: number; masSolicitado: boolean }>();
  const evolucion = new Map<string, { inicio: string; etiqueta: string; atenciones: number }>();
  for (let date = agrupacion === 'mes' ? first.with({ day: 1 }) : first;
    Temporal.PlainDate.compare(date, last) <= 0; date = date.add(agrupacion === 'mes' ? { months: 1 } : { days: 1 })) {
    const inicio = date.toString().slice(0, agrupacion === 'mes' ? 7 : 10);
    evolucion.set(inicio, { inicio, etiqueta: date.toLocaleString('es-CL', agrupacion === 'mes' ? { month: 'short', year: 'numeric' } : { day: '2-digit', month: 'short' }), atenciones: 0 });
  }
  let montoTotal = 0, comisionTotal = 0, atencionesSinPrecio = 0;
  for (const row of rows) {
    const item = servicios.get(row.servicioId) ?? { id: row.servicioId, nombre: row.servicio, atenciones: 0,
      ingresosReferenciales: 0, comision: 0, atencionesSinPrecio: 0, masSolicitado: false };
    item.atenciones++;
    item.ingresosReferenciales += row.precio ?? 0;
    item.comision += row.comision ?? 0;
    item.atencionesSinPrecio += Number(row.precio === null);
    servicios.set(row.servicioId, item);
    evolucion.get(businessDate(row.fecha).slice(0, agrupacion === 'mes' ? 7 : 10))!.atenciones++;
    montoTotal += row.precio ?? 0;
    comisionTotal += row.comision ?? 0;
    atencionesSinPrecio += Number(row.precio === null);
  }
  return { desde: first.toString(), hasta: last.toString(), zonaHoraria: BUSINESS_TIME_ZONE, agrupacion,
    resumen: { totalAtenciones: rows.length, montoTotal, comisionTotal, atencionesSinPrecio },
    servicios: [...servicios.values()].sort((a, b) => b.atenciones - a.atenciones || a.nombre.localeCompare(b.nombre)),
    evolucion: [...evolucion.values()],
    atenciones: rows.map(({ fecha, servicio, precio, comision }) => ({ fecha, servicio, precio, comision })) };
}
