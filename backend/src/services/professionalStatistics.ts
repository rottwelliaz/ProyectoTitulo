import { Temporal } from '@js-temporal/polyfill';
import prisma from '../config/prisma';
import { BUSINESS_TIME_ZONE, businessDate } from './businessTime';

interface ServiceTotal {
  id: string; nombre: string; atenciones: number; ingresosReferenciales: number; atencionesSinPrecio: number;
}
interface RevenueTotal {
  inicio: string; atenciones: number; ingresosReferenciales: number; atencionesSinPrecio: number;
}
interface Aggregates { total: number; estados: Record<string, number>; servicios: ServiceTotal[]; ingresos: RevenueTotal[] }

export async function professionalStatistics(barberoId: number, start: Date, end: Date, now = new Date()) {
  const first = Temporal.PlainDate.from(businessDate(start));
  const last = Temporal.PlainDate.from(businessDate(new Date(+end - 1)));
  const days = first.until(last).days + 1;
  const agrupacion = days === 1 ? 'hora' : days <= 62 ? 'dia' : 'mes';
  const format = agrupacion === 'hora' ? 'YYYY-MM-DD"T"HH24' : agrupacion === 'dia' ? 'YYYY-MM-DD' : 'YYYY-MM';
  // One statement gives all projections the same PostgreSQL snapshot. The
  // attendance PK prevents fan-out; reviews and state history are never joined.
  const [data] = await prisma.$queryRaw<Aggregates[]>`
    WITH base AS (
      SELECT c."id", c."estado", c."fecha_hora",
        COALESCE(c."servicioId", 'historico:' || COALESCE(NULLIF(c."nombreServicioReservado", ''), 'sin-nombre')) AS servicio,
        COALESCE(NULLIF(c."nombreServicioReservado", ''), s."nombre_servicio", 'Servicio histórico sin nombre') AS nombre,
        CASE WHEN c."precioReservado" >= 0 THEN c."precioReservado" END AS precio,
        ((c."estado" = 'finalizada' AND a."asistio" IS DISTINCT FROM FALSE)
          OR (c."estado" = 'confirmada' AND a."asistio" = TRUE))
          AND c."duracionReservada" > 0
          AND c."fecha_hora" + c."duracionReservada" * INTERVAL '1 minute' <= (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC') AS realizada
      FROM "Cita" c
      LEFT JOIN "Service" s ON s."id" = c."servicioId"
      LEFT JOIN "ClientAttendance" a ON a."citaId" = c."id" AND a."clienteId" = c."clienteId"
      WHERE c."barberoId" = ${barberoId} AND c."estado" <> 'disponible'
        AND c."fecha_hora" >= (${start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
        AND c."fecha_hora" < (${end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    ), realizadas AS (SELECT * FROM base WHERE realizada),
    servicios AS (
      SELECT servicio AS id, (array_agg(nombre ORDER BY "fecha_hora" DESC, "id" DESC))[1] AS nombre,
        count(*)::int AS atenciones, COALESCE(sum(precio), 0)::float8 AS "ingresosReferenciales",
        count(*) FILTER (WHERE precio IS NULL)::int AS "atencionesSinPrecio"
      FROM realizadas GROUP BY servicio
    ), ingresos AS (
      SELECT to_char("fecha_hora" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Santiago', ${format}) AS inicio,
        count(*)::int AS atenciones, COALESCE(sum(precio), 0)::float8 AS "ingresosReferenciales",
        count(*) FILTER (WHERE precio IS NULL)::int AS "atencionesSinPrecio"
      FROM realizadas GROUP BY inicio
    )
    SELECT (SELECT count(*)::int FROM base) AS total,
      COALESCE((SELECT jsonb_object_agg(estado, cantidad) FROM
        (SELECT estado, count(*)::int AS cantidad FROM base GROUP BY estado) counts), '{}'::jsonb) AS estados,
      COALESCE((SELECT jsonb_agg(servicios ORDER BY atenciones DESC, nombre, id) FROM servicios), '[]'::jsonb) AS servicios,
      COALESCE((SELECT jsonb_agg(ingresos ORDER BY inicio) FROM ingresos), '[]'::jsonb) AS ingresos`;
  const estados = { pendiente: 0, confirmada: 0, cancelada: 0, rechazada: 0, finalizada: 0, inasistencia: 0, ...data.estados };
  const totalAtenciones = data.servicios.reduce((sum, item) => sum + item.atenciones, 0);
  const ingresosReferenciales = data.servicios.reduce((sum, item) => sum + item.ingresosReferenciales, 0);
  const atencionesSinPrecio = data.servicios.reduce((sum, item) => sum + item.atencionesSinPrecio, 0);
  const atencionesConPrecio = totalAtenciones - atencionesSinPrecio;
  const maximum = data.servicios.reduce((max, item) => Math.max(max, item.atenciones), 0);
  const leaders = data.servicios.filter(item => item.atenciones === maximum);
  const recorded = new Map(data.ingresos.map(item => [item.inicio, item]));
  const ingresos: (RevenueTotal & { etiqueta: string })[] = [];
  const add = (key: string, etiqueta: string) => ingresos.push({ inicio: key, etiqueta,
    atenciones: 0, ingresosReferenciales: 0, atencionesSinPrecio: 0, ...recorded.get(key) });
  if (agrupacion === 'hora') {
    // Repeated civil hours at DST end share one bucket; no attention is lost.
    for (let hour = 0; hour < 24; hour++) add(`${first}T${String(hour).padStart(2, '0')}`, `${String(hour).padStart(2, '0')}:00`);
  } else {
    for (let date = agrupacion === 'mes' ? first.with({ day: 1 }) : first;
      Temporal.PlainDate.compare(date, last) <= 0; date = date.add(agrupacion === 'mes' ? { months: 1 } : { days: 1 })) {
      add(agrupacion === 'mes' ? date.toString().slice(0, 7) : date.toString(),
        date.toLocaleString('es-CL', agrupacion === 'mes' ? { month: 'short', year: 'numeric' } : { day: '2-digit', month: 'short' }));
    }
  }
  return { desde: first.toString(), hasta: last.toString(), zonaHoraria: BUSINESS_TIME_ZONE, agrupacion,
    total: data.total, estados,
    resumen: { totalAtenciones, ingresosReferenciales, atencionesConPrecio, atencionesSinPrecio,
      ingresoPromedio: atencionesConPrecio ? Math.round(ingresosReferenciales / atencionesConPrecio) : 0,
      servicioMasSolicitado: leaders.length ? { ...leaders[0], empatado: leaders.length > 1 } : null },
    servicios: data.servicios.map(item => ({ ...item, masSolicitado: item.atenciones === maximum })), ingresos };
}
