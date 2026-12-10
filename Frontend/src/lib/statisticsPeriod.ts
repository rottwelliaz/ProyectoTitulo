import { Temporal } from '@js-temporal/polyfill';
import { businessDate, startOfWeek, addDays } from './businessTime';

export type StatisticsPeriod = 'hoy' | 'semana' | 'mes' | 'anio' | 'personalizado';
export function statisticsPeriod(preset: Exclude<StatisticsPeriod, 'personalizado'>, now = new Date()) {
  const day = Temporal.PlainDate.from(businessDate(now));
  if (preset === 'hoy') return { from: day.toString(), to: day.toString() };
  if (preset === 'semana') { const from = startOfWeek(day.toString()); return { from, to: addDays(from, 6) }; }
  const first = day.with(preset === 'mes' ? { day: 1 } : { month: 1, day: 1 });
  return { from: first.toString(), to: first.add(preset === 'mes' ? { months: 1 } : { years: 1 }).subtract({ days: 1 }).toString() };
}
export function statisticsDateError(from: string, to: string) {
  try {
    if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(from) || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(to)) return 'Indica una fecha inicial y una fecha final válidas.';
    const days = Temporal.PlainDate.from(from).until(Temporal.PlainDate.from(to)).days;
    if (days < 0) return 'La fecha final debe ser igual o posterior a la inicial.';
    if (days > 365) return 'Selecciona un período de hasta 366 días.';
    return '';
  } catch { return 'Indica fechas válidas.'; }
}

export interface StatisticsService {
  id: string; nombre: string; atenciones: number; ingresosReferenciales: number; atencionesSinPrecio: number; masSolicitado: boolean;
}
export interface ProfessionalStatisticsData {
  desde: string; hasta: string; zonaHoraria: string; agrupacion: 'hora' | 'dia' | 'mes';
  total: number; estados: Record<string, number>;
  resumen: { totalAtenciones: number; ingresosReferenciales: number; ingresoPromedio: number; atencionesConPrecio: number;
    atencionesSinPrecio: number; servicioMasSolicitado: (StatisticsService & { empatado: boolean }) | null };
  servicios: StatisticsService[];
  ingresos: { inicio: string; etiqueta: string; ingresosReferenciales: number; atenciones: number; atencionesSinPrecio: number }[];
}
