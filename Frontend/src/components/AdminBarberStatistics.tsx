import { useEffect, useRef, useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import ServiceAttentionChart from './ServiceAttentionChart';
import { professionalApi, errorMessage } from '../lib/professionalApi';
import { statisticsDateError, statisticsPeriod, type StatisticsService } from '../lib/statisticsPeriod';
import '../styles/professional-statistics.css';
import '../styles/admin-barber-statistics.css';

interface Barber { id: number; nombre: string; email: string; aprobado: boolean }
interface Data {
  barbero: Barber; desde: string; hasta: string; agrupacion: 'dia' | 'mes';
  resumen: { totalAtenciones: number; montoTotal: number; comisionTotal: number; atencionesSinPrecio: number };
  servicios: (StatisticsService & { comision: number })[];
  evolucion: { inicio: string; etiqueta: string; atenciones: number }[];
  atenciones: { fecha: string; servicio: string; precio: number | null; comision: number | null }[];
}
type Preset = 'mes' | 'anterior' | 'seleccion' | 'personalizado';
const money = (value: number | null) => value === null ? 'Sin precio histórico verificable' : new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
function monthPeriod(month: string) {
  const first = Temporal.PlainDate.from(`${month}-01`);
  return { from: first.toString(), to: first.add({ months: 1 }).subtract({ days: 1 }).toString() };
}
function StatIcon({ kind }: { kind: 'calendar' | 'money' | 'percent' }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'calendar' ? <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18m-12 5 2 2 4-4" /></> : kind === 'money' ? <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 9h18m-5 5h5M7 5V3h11" /></> : <><path d="m5 19 14-14" /><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /></>}
  </svg>;
}

function Statistics({ barber }: { barber: Barber }) {
  const [preset, setPreset] = useState<Preset>('mes');
  const [period, setPeriod] = useState(() => statisticsPeriod('mes'));
  const [month, setMonth] = useState(() => statisticsPeriod('mes').from.slice(0, 7));
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [detailPage, setDetailPage] = useState(0);
  const dateError = statisticsDateError(period.from, period.to);
  useEffect(() => {
    setData(null); setError(''); setSelected(null); setDetailPage(0);
    if (dateError) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    professionalApi(`/usuarios/${barber.id}/atenciones?desde=${period.from}&hasta=${period.to}`, 'GET', undefined, controller.signal)
      .then((result: Data) => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(errorMessage(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [barber.id, period.from, period.to, dateError, revision]);
  const changePreset = (next: Preset) => {
    setPreset(next);
    if (next === 'mes') setPeriod(statisticsPeriod('mes'));
    if (next === 'anterior') setPeriod(monthPeriod(Temporal.PlainDate.from(statisticsPeriod('mes').from).subtract({ months: 1 }).toString().slice(0, 7)));
    if (next === 'seleccion') setPeriod(monthPeriod(month));
  };
  const selectedService = data?.servicios.find(item => item.id === selected);
  return <section className="professional-statistics admin-attentions-content" aria-label="Estadísticas del barbero" aria-busy={loading}>
    <div className="statistics-filters">
      <label><span id="admin-statistics-period-label">Período</span><select aria-labelledby="admin-statistics-period-label" value={preset} onChange={event => changePreset(event.target.value as Preset)}>
        <option value="mes">Mes actual</option><option value="anterior">Mes anterior</option><option value="seleccion">Seleccionar mes y año</option><option value="personalizado">Rango personalizado</option>
      </select></label>
      {preset === 'seleccion' ? <label>Mes y año<input type="month" min="0001-01" max="9999-12" value={month} onChange={event => {
        setMonth(event.target.value);
        if (/^(?!0000)\d{4}-\d{2}$/.test(event.target.value)) setPeriod(monthPeriod(event.target.value));
        else setPeriod({ from: '', to: '' });
      }} /></label> : <>
        <label>Desde<input type="date" value={period.from} disabled={preset !== 'personalizado'} aria-invalid={Boolean(dateError)} aria-describedby={dateError ? 'admin-statistics-date-error' : undefined} onChange={event => setPeriod(p => ({ ...p, from: event.target.value }))} /></label>
        <label>Hasta<input type="date" value={period.to} disabled={preset !== 'personalizado'} aria-invalid={Boolean(dateError)} aria-describedby={dateError ? 'admin-statistics-date-error' : undefined} onChange={event => setPeriod(p => ({ ...p, to: event.target.value }))} /></label>
      </>}
    </div>
    {dateError && <p role="alert" id="admin-statistics-date-error">{dateError}</p>}
    <div aria-live="polite">{loading && <p className="statistics-empty" role="status">Cargando atenciones…</p>}</div>
    {error && <div className="statistics-error" role="alert"><p>{error}</p><button type="button" onClick={() => setRevision(value => value + 1)}>Reintentar</button></div>}
    {data && !dateError && <>
      <div className="statistics-kpis">
        <article className="statistics-kpi"><StatIcon kind="calendar" /><h3>Atenciones realizadas</h3><strong data-stat="attentions">{data.resumen.totalAtenciones}</strong></article>
        <article className="statistics-kpi"><StatIcon kind="money" /><h3>Monto de atenciones</h3><strong data-stat="revenue">{money(data.resumen.montoTotal)}</strong><small>Precio registrado en cada reserva · CLP</small></article>
        <article className="statistics-kpi is-commission"><StatIcon kind="percent" /><h3>Comisión Conce Barber Club (2 %)</h3><strong data-stat="commission">{money(data.resumen.comisionTotal)}</strong><small>Monto calculado para consulta</small></article>
      </div>
      <p className="statistics-revenue-notice">La comisión es un cálculo administrativo. No representa una deuda confirmada ni un pago realizado.</p>
      {data.resumen.atencionesSinPrecio > 0 && <p className="statistics-price-notice" role="note">{data.resumen.atencionesSinPrecio} {data.resumen.atencionesSinPrecio === 1 ? 'atención sin precio histórico verificable' : 'atenciones sin precio histórico verificable'}. Se incluyen en la cantidad, pero no en los montos ni en la comisión. Los montos mostrados son parciales; no se utiliza el precio actual del catálogo.</p>}
      {data.resumen.totalAtenciones === 0 ? <p className="statistics-empty" role="status">No hay atenciones realizadas en este período. Selecciona otro período para consultar la actividad.</p> : <>
        <div className="statistics-charts">
          <section className="statistics-chart" aria-labelledby="admin-service-chart-title">
            <header className="statistics-chart-heading"><h3 id="admin-service-chart-title">Distribución de atenciones por servicio</h3><p>Selecciona un servicio para consultar sus valores.</p></header>
            <ServiceAttentionChart services={data.servicios} total={data.resumen.totalAtenciones} selectedId={selected} onSelect={setSelected} />
            {selectedService && <p className="statistics-selection" role="status">{selectedService.nombre}: {selectedService.atenciones} atenciones · {money(selectedService.ingresosReferenciales)} · Comisión: {money(selectedService.comision)}</p>}
          </section>
          <section className="statistics-chart" aria-labelledby="admin-evolution-title">
            <header className="statistics-chart-heading"><h3 id="admin-evolution-title">Evolución de atenciones</h3><p>Cantidad de atenciones por {data.agrupacion === 'mes' ? 'mes' : 'día'} de Santiago.</p></header>
            <div className="statistics-chart-canvas statistics-revenue-canvas">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart data={data.evolucion} margin={{ top: 15, right: 18, bottom: 12, left: 0 }} accessibilityLayer>
                  <CartesianGrid stroke="var(--pro-line)" strokeDasharray="3 3" /><XAxis dataKey="etiqueta" minTickGap={25} stroke="var(--pro-muted)" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} stroke="var(--pro-muted)" width={40} tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: 'var(--pro-panel)', borderColor: 'var(--pro-line)', color: 'var(--pro-text)' }} formatter={value => [Number(value), 'Atenciones']} />
                  <Line type="linear" dataKey="atenciones" name="Atenciones" stroke="#0D6EFD" strokeWidth={3} dot={{ r: 3, fill: '#FFC400', stroke: '#0D6EFD' }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <details className="statistics-data"><summary>Consultar evolución en tabla</summary><div className="statistics-table-scroll" tabIndex={0} role="region" aria-label="Evolución de atenciones"><table><caption>Atenciones por {data.agrupacion === 'mes' ? 'mes' : 'día'}</caption><thead><tr><th scope="col">Período</th><th scope="col">Atenciones</th></tr></thead><tbody>{data.evolucion.map(item => <tr key={item.inicio}><th scope="row">{item.etiqueta}</th><td>{item.atenciones}</td></tr>)}</tbody></table></div></details>
          </section>
        </div>
        <section className="statistics-chart admin-service-summary" aria-labelledby="admin-service-summary-title"><h3 id="admin-service-summary-title">Resumen por servicio</h3>
          <div className="statistics-table-scroll" tabIndex={0} role="region" aria-label="Resumen por servicio"><table><caption>Montos y comisión calculada en CLP</caption><thead><tr><th scope="col">Servicio</th><th scope="col">Atenciones</th><th scope="col">Monto total</th><th scope="col">Comisión (2 %)</th></tr></thead>
            <tbody>{data.servicios.map(item => <tr key={item.id}><th scope="row">{item.nombre}</th><td>{item.atenciones}</td><td>{money(item.ingresosReferenciales)}{item.atencionesSinPrecio > 0 && <small>{item.atencionesSinPrecio} sin precio histórico</small>}</td><td>{money(item.comision)}</td></tr>)}</tbody>
            <tfoot><tr><th scope="row">Total</th><td>{data.resumen.totalAtenciones}</td><td>{money(data.resumen.montoTotal)}</td><td className="admin-commission-value">{money(data.resumen.comisionTotal)}</td></tr></tfoot>
          </table></div>
        </section>
        <details className="statistics-data admin-attention-details"><summary>Ver detalle de atenciones realizadas ({data.atenciones.length})</summary>
          <div className="statistics-table-scroll" tabIndex={0} role="region" aria-label="Detalle de atenciones realizadas"><table><caption>Precios registrados y comisiones individuales · Hora de Santiago</caption><thead><tr><th scope="col">Fecha</th><th scope="col">Servicio</th><th scope="col">Precio registrado</th><th scope="col">Comisión (2 %)</th></tr></thead>
            <tbody>{data.atenciones.slice(detailPage * 25, (detailPage + 1) * 25).map((item, index) => <tr key={index}><td>{date(item.fecha)}</td><th scope="row">{item.servicio}</th><td>{money(item.precio)}</td><td>{item.comision === null ? 'No calculable' : money(item.comision)}</td></tr>)}</tbody>
          </table></div>
          {data.atenciones.length > 25 && <nav className="admin-detail-pagination" aria-label="Páginas de atenciones"><button type="button" disabled={detailPage === 0} onClick={() => setDetailPage(value => value - 1)}>Anterior</button><span>Página {detailPage + 1} de {Math.ceil(data.atenciones.length / 25)}</span><button type="button" disabled={(detailPage + 1) * 25 >= data.atenciones.length} onClick={() => setDetailPage(value => value + 1)}>Siguiente</button></nav>}
        </details>
      </>}
      <details className="statistics-method"><summary>Cómo se calcula</summary><p>Solo se cuentan citas finalizadas o confirmadas con asistencia positiva del cliente, después del término del intervalo reservado. Se excluyen las asistencias negadas, las citas futuras y las que no tienen una duración verificable. El período se filtra por la fecha de atención en America/Santiago.</p><p>Se usa exclusivamente el precio histórico registrado. El 2 % se redondea al peso chileno más cercano en cada atención y luego se suman las comisiones individuales. Los precios históricos ausentes no se reconstruyen. Los precios rellenados por la migración antigua tampoco se consideran verificables y se excluyen de los montos.</p></details>
    </>}
  </section>;
}

export default function AdminBarberStatistics() {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [barber, setBarber] = useState<Barber | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      const selectedBarber = (event as CustomEvent<Barber>).detail;
      opener.current = document.querySelector<HTMLButtonElement>(`[data-attentions-id="${selectedBarber.id}"]`);
      setBarber(selectedBarber);
      dialog.current?.showModal();
      document.body.classList.add('admin-attentions-open');
    };
    window.addEventListener('admin-view-attentions', open);
    return () => { window.removeEventListener('admin-view-attentions', open); document.body.classList.remove('admin-attentions-open'); };
  }, []);
  const close = () => {
    setBarber(null);
    document.body.classList.remove('admin-attentions-open');
    if (opener.current?.isConnected) opener.current.focus();
  };
  return <dialog ref={dialog} className="admin-attentions-dialog" aria-labelledby="admin-attentions-title" onClose={close} onClick={event => { if (event.target === dialog.current) dialog.current?.close(); }}>
    <div className="admin-attentions-panel">
      <header className="admin-modal-header"><div><span className="admin-kicker">Conce Barber Club · Consulta administrativa</span><h2 id="admin-attentions-title">Atenciones del profesional</h2>{barber && <p>{barber.nombre} · {barber.email}</p>}<span className="statistics-zone">Hora de Santiago · CLP</span></div><button type="button" className="admin-modal-close" aria-label="Cerrar atenciones" onClick={() => dialog.current?.close()}>×</button></header>
      {barber && <Statistics key={barber.id} barber={barber} />}
    </div>
  </dialog>;
}
