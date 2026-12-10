import { useEffect, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import ServiceAttentionChart from './ServiceAttentionChart';
import { professionalApi, errorMessage, reservationLabels } from '../lib/professionalApi';
import { statisticsPeriod, statisticsDateError, type StatisticsPeriod, type ProfessionalStatisticsData } from '../lib/statisticsPeriod';
import '../styles/professional-calendar-panel.css';
import '../styles/professional-statistics.css';

const money = (value: number) => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(value);
const compactMoney = (value: number) => value >= 1000000 ? `$${+(value / 1000000).toFixed(1)} M` : value >= 1000 ? `$${+(value / 1000).toFixed(1)} mil` : money(value);

export default function ProfessionalStatistics({ showHeading = true }: { showHeading?: boolean }) {
  const [preset, setPreset] = useState<StatisticsPeriod>('mes');
  const [period, setPeriod] = useState(() => statisticsPeriod('mes'));
  const [data, setData] = useState<ProfessionalStatisticsData | null>(null);
  const [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0), [selected, setSelected] = useState<string | null>(null);
  const dateError = statisticsDateError(period.from, period.to);
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener('professional-calendar-updated', refresh);
    return () => window.removeEventListener('professional-calendar-updated', refresh);
  }, []);
  useEffect(() => {
    setData(null); setError(''); setSelected(null);
    if (dateError) { setLoading(false); return; }
    const controller = new AbortController(); setLoading(true);
    professionalApi(`/profesional/estadisticas?desde=${period.from}&hasta=${period.to}`, 'GET', undefined, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) {
          if (!value?.resumen || !Array.isArray(value.servicios) || !Array.isArray(value.ingresos) || !value.estados) throw new Error('No se pudieron cargar las estadísticas. Inténtalo nuevamente.');
          setData(value);
        }
      }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [period, revision, dateError]);
  const changePreset = (next: StatisticsPeriod) => { setPreset(next); if (next !== 'personalizado') setPeriod(statisticsPeriod(next)); };
  const service = data?.servicios.find(item => item.id === selected);
  const tooltipStyle = { background: 'var(--pro-panel)', color: 'var(--pro-text)', border: '1px solid var(--pro-line)', borderRadius: '8px', maxWidth: '240px', whiteSpace: 'normal' as const };
  return <section className="pro-panel professional-statistics" aria-label="Estadísticas profesionales" aria-busy={loading}>
    <header className="statistics-heading">{showHeading ? <div><h2>Estadísticas profesionales</h2><p>Conoce las atenciones y el valor de tus servicios.</p></div> : <h2 className="sr-only">Rendimiento del período</h2>}<span className="statistics-zone">Hora de Santiago</span></header>
    <div className="statistics-filters">
      <label><span id="statistics-period-label">Período</span><select aria-labelledby="statistics-period-label" value={preset} onChange={e => changePreset(e.target.value as StatisticsPeriod)}>
        <option value="hoy">Hoy</option><option value="semana">Esta semana</option><option value="mes">Este mes</option><option value="anio">Este año</option><option value="personalizado">Período personalizado</option>
      </select></label>
      <label>Desde<input type="date" value={period.from} disabled={preset !== 'personalizado'} aria-invalid={Boolean(dateError)} aria-describedby={dateError ? 'statistics-date-error' : undefined} onChange={e => setPeriod(p => ({ ...p, from: e.target.value }))} /></label>
      <label>Hasta<input type="date" value={period.to} disabled={preset !== 'personalizado'} aria-invalid={Boolean(dateError)} aria-describedby={dateError ? 'statistics-date-error' : undefined} onChange={e => setPeriod(p => ({ ...p, to: e.target.value }))} /></label>
    </div>
    <p className="professional-stat-note">Los resultados se actualizan al cambiar el período. Máximo 366 días; semana de lunes a domingo.</p>
    {dateError && <p role="alert" id="statistics-date-error">{dateError}</p>}
    {loading && <p role="status">Cargando estadísticas…</p>}
    {error && <div className="statistics-error" role="alert"><p>{error}</p><button type="button" onClick={() => setRevision(n => n + 1)}>Reintentar</button></div>}
    {data && <>
      <div className="statistics-kpis">
        <article className="statistics-kpi"><h3>Total de atenciones realizadas</h3><strong data-stat="attentions">{data.resumen.totalAtenciones}</strong></article>
        <article className="statistics-kpi"><h3>Total de ingresos referenciales</h3><strong data-stat="revenue">{money(data.resumen.ingresosReferenciales)}</strong><small>Valor de servicios realizados</small></article>
        <article className="statistics-kpi is-leading"><h3>Servicio más solicitado</h3><strong data-stat="leader">{data.resumen.servicioMasSolicitado?.nombre ?? 'Sin atenciones'}</strong>{data.resumen.servicioMasSolicitado && <small>{data.resumen.servicioMasSolicitado.atenciones} atenciones{data.resumen.servicioMasSolicitado.empatado ? ' · Empate entre servicios' : ''}</small>}</article>
        <article className="statistics-kpi"><h3>Ingreso promedio por atención</h3><strong data-stat="average">{money(data.resumen.ingresoPromedio)}</strong><small>{data.resumen.atencionesSinPrecio ? `Calculado sobre ${data.resumen.atencionesConPrecio} atenciones con precio guardado` : 'Promedio del valor de los servicios'}</small></article>
      </div>
      <p className="statistics-revenue-notice">Los ingresos mostrados son referenciales y corresponden al valor de los servicios realizados. No representan pagos efectivamente verificados por la plataforma</p>
      {data.resumen.atencionesSinPrecio > 0 && <p className="statistics-price-notice" role="note">{data.resumen.atencionesSinPrecio} {data.resumen.atencionesSinPrecio === 1 ? 'atención no tiene' : 'atenciones no tienen'} precio histórico guardado. Se cuentan como atenciones, pero quedan fuera del total de ingresos y del promedio. El monto mostrado es parcial.</p>}
      {data.resumen.totalAtenciones === 0 ? <p className="statistics-empty" role="status">No hay atenciones realizadas en este período. Selecciona otro período para consultar tu actividad.</p> : <div className="statistics-charts">
        <section className="statistics-chart" aria-labelledby="statistics-services-title">
          <header className="statistics-chart-heading"><h3 id="statistics-services-title">Atenciones por servicio</h3><p>Distribución de atenciones realizadas. Selecciona un segmento o un servicio de la leyenda para ver su detalle.</p></header>
          <ServiceAttentionChart services={data.servicios} total={data.resumen.totalAtenciones}
            leadingServiceId={data.resumen.servicioMasSolicitado?.id} selectedId={selected} onSelect={setSelected} />
          {service && <p className="statistics-selection" role="status">{service.nombre}: {service.atenciones} {service.atenciones === 1 ? 'atención' : 'atenciones'} · {money(service.ingresosReferenciales)} referenciales{service.atencionesSinPrecio > 0 ? ` · ${service.atencionesSinPrecio} sin precio guardado` : ''}.</p>}
          <details className="statistics-data"><summary>Consultar valores por servicio</summary><div className="statistics-table-scroll" tabIndex={0} role="region" aria-label="Valores por servicio"><table><caption>Atenciones e ingresos referenciales por servicio</caption><thead><tr><th scope="col">Servicio</th><th scope="col">Atenciones</th><th scope="col">Ingresos referenciales</th></tr></thead><tbody>{data.servicios.map(item => <tr key={item.id}><th scope="row"><button type="button" aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>{item.nombre}{item.masSolicitado ? ' · Más solicitado' : ''}</button></th><td>{item.atenciones}</td><td>{money(item.ingresosReferenciales)}{item.atencionesSinPrecio > 0 && <small>{item.atencionesSinPrecio} sin precio guardado</small>}</td></tr>)}</tbody></table></div></details>
        </section>
        <section className="statistics-chart" aria-labelledby="statistics-revenue-title">
          <header className="statistics-chart-heading"><h3 id="statistics-revenue-title">Evolución de ingresos referenciales</h3><p>Agrupación por {data.agrupacion === 'hora' ? 'hora' : data.agrupacion === 'dia' ? 'día' : 'mes'}. Valores en pesos chilenos (CLP).</p></header>
          {data.resumen.atencionesConPrecio ? <div className="statistics-chart-canvas statistics-revenue-canvas">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={data.ingresos} margin={{ top: 15, right: 18, bottom: 12, left: 0 }} accessibilityLayer>
                <CartesianGrid stroke="var(--pro-line)" strokeDasharray="3 3" /><XAxis dataKey="etiqueta" minTickGap={25} stroke="var(--pro-muted)" tick={{ fontSize: 11 }} />
                <YAxis width={72} tickFormatter={compactMoney} stroke="var(--pro-muted)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--pro-text)' }} formatter={value => [money(Number(value)), 'Ingresos referenciales']} />
                <Line type="linear" dataKey="ingresosReferenciales" name="Ingresos referenciales" stroke="#0D6EFD" strokeWidth={3} dot={{ r: 3, fill: '#FFC400', stroke: '#0D6EFD' }} activeDot={{ r: 6 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div> : <p className="statistics-empty">No hay precios históricos guardados para calcular los ingresos de este período.</p>}
          <details className="statistics-data"><summary>Consultar valores de ingresos</summary><div className="statistics-table-scroll" tabIndex={0} role="region" aria-label="Valores de ingresos"><table><caption>Ingresos referenciales por {data.agrupacion === 'hora' ? 'hora' : data.agrupacion === 'dia' ? 'día' : 'mes'} de Santiago</caption><thead><tr><th scope="col">Período</th><th scope="col">Atenciones</th><th scope="col">Ingresos referenciales</th></tr></thead><tbody>{data.ingresos.map(item => <tr key={item.inicio}><th scope="row">{item.etiqueta}</th><td>{item.atenciones}</td><td>{money(item.ingresosReferenciales)}{item.atencionesSinPrecio > 0 && <small>{item.atencionesSinPrecio} sin precio guardado</small>}</td></tr>)}</tbody></table></div></details>
        </section>
      </div>}
      <details className="statistics-method"><summary>Cómo se calculan estas estadísticas</summary><p>Se cuentan las citas finalizadas y las citas confirmadas cuya atención fue confirmada por el cliente, una sola vez y después de terminar su intervalo reservado. Se excluyen las atenciones negadas por el cliente y los intervalos sin duración registrada. El período corresponde a la fecha de atención registrada en la cita, en America/Santiago, no a la fecha de publicación de la reseña.</p><p>Los ingresos suman exclusivamente el precio guardado en cada cita; el precio actual del catálogo no modifica este cálculo. Los períodos sin actividad se muestran en cero. No son ganancias netas ni registros contables.</p></details>
      <details className="professional-stat-details"><summary><span>Total de citas</span><strong>{data.total}</strong><span>Ver desglose por estado</span></summary><p className="professional-stat-note">Reservas según su fecha de atención, incluidas las pendientes, futuras y no realizadas. Este desglose se conserva separado de las atenciones realizadas.</p><div className="professional-stat-grid">{[['total', data.total], ...Object.entries(data.estados)].map(([key, count]) => <article className={`pro-stat-card is-${key}`} key={key}><div><p>{key === 'total' ? 'Total de citas' : reservationLabels[String(key)]}</p><strong>{count}</strong></div></article>)}</div></details>
    </>}
  </section>;
}
