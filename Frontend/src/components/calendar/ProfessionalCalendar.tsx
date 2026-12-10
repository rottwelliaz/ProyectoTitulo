import { useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction, notifyError, notifySuccess } from '../../lib/notifications';
import { Temporal } from '@js-temporal/polyfill';
import { addDays, businessDate, businessTime, dayStart, formatDay, slotInstant, startOfWeek, reservationEnd } from '../../lib/businessTime';
import { professionalApi, errorMessage, reservationLabels } from '../../lib/professionalApi';
import AppointmentDetails, { type CalendarAppointment } from './AppointmentDetails';
import '../../styles/professional-calendar-panel.css';
type Entry = CalendarAppointment & { block?: boolean };
type View = 'dia' | 'semana' | 'mes';

export default function ProfessionalCalendar() {
  const [view, setView] = useState<View>('semana'), [date, setDate] = useState(businessDate());
  const [events, setEvents] = useState<Entry[]>([]), [error, setError] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const removing = useRef(false);
  const blockForm = useRef<HTMLDetailsElement>(null);
  const [blockFormOpen, setBlockFormOpen] = useState(false);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<CalendarAppointment | null>(null);
  const [configurations, setConfigurations] = useState<Record<string, { blockMinutes: number }>>({});
  const range = useMemo(() => {
    const day = Temporal.PlainDate.from(date);
    const start = view === 'dia' ? date : view === 'semana' ? startOfWeek(date) : day.with({ day: 1 }).toString();
    const count = view === 'dia' ? 1 : view === 'semana' ? 7 : day.daysInMonth;
    return { start, end: addDays(start, count - 1), days: Array.from({ length: count }, (_, i) => addDays(start, i)) };
  }, [date, view]);
  useEffect(() => { setExpandedDays({}); }, [range]);
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener('professional-calendar-updated', refresh);
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => { clearInterval(timer); window.removeEventListener('professional-calendar-updated', refresh); window.removeEventListener('focus', refresh); };
  }, []);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setEvents([]); setError('');
    professionalApi(`/profesional/calendario?desde=${range.start}&hasta=${range.end}`, 'GET', undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.citas) || !Array.isArray(data?.bloqueos)) throw new Error('No se pudo leer el calendario.');
        setConfigurations(data.configuraciones || (data.configuracion ? { [startOfWeek(range.start)]: data.configuracion } : {}));
        setEvents([
          ...data.citas.filter((c: any) => c.estado !== 'disponible' && c.estado !== 'cancelada').map((c: any) => ({ ...c, inicio: c.fecha_hora, fin: c.fin || reservationEnd(c)?.toISOString() || null })),
          ...(data.disponibilidad || []).map((c: any) => ({ ...c, id: `available-${c.inicio}`, estado: 'disponible' })),
          ...data.bloqueos.map((b: any) => ({ ...b, estado: b.tipo, block: true })),
        ].sort((a, b) => a.inicio.localeCompare(b.inicio)));
      }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [range, revision]);
  const move = (amount: number) => setDate(Temporal.PlainDate.from(date).add(view === 'mes' ? { months: amount } : { days: amount * (view === 'semana' ? 7 : 1) }).toString());
  return <section id="agenda-profesional" className="professional-agenda">
    <article className="pro-panel">
      <div className="pro-panel-header"><h2>Citas y bloqueos</h2><label>Vista del calendario<select aria-label="Vista del calendario" value={view} onChange={e => setView(e.target.value as View)}><option value="dia">Diaria</option><option value="semana">Semanal</option><option value="mes">Mensual</option></select></label></div>
      <div className="professional-period"><button onClick={() => move(-1)} aria-label="Período anterior">← Anterior</button><label>Fecha del calendario<input type="date" value={date} required onChange={e => { if (e.target.value) setDate(e.target.value); }} /></label><button onClick={() => setDate(businessDate())}>Ir a hoy</button><button onClick={() => move(1)} aria-label="Período siguiente">Siguiente →</button><button type="button" className="professional-add-block" aria-controls="professional-block-form" aria-expanded={blockFormOpen} onClick={() => {
        if (!blockForm.current) return;
        blockForm.current.open = true;
        const dateInput = blockForm.current.querySelector('input');
        dateInput?.focus({ preventScroll: true });
        dateInput?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }}>+ Bloquear horario</button></div>
      <p className="professional-calendar-range">{formatDay(range.start, { day: 'numeric', month: 'long', year: 'numeric' })} — {formatDay(range.end, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <ul className="professional-calendar-legend" aria-label="Estados del calendario">
        {['disponible', 'pendiente', 'confirmada', 'finalizada', 'cancelada', 'rechazada', 'bloqueado', 'descanso', 'inasistencia'].map(state => <li key={state} className={`is-${state}`}><i aria-hidden="true" />{reservationLabels[state]}</li>)}
      </ul>
      <details className="professional-calendar-help"><summary>Cómo interpretar la disponibilidad</summary><p>Los intervalos verdes muestran disponibilidad publicada sin reservas pendientes o confirmadas ni bloqueos. Pueden incluir horas pasadas y atenciones ya completadas del historial. Solo los horarios futuros pueden reservarse; la disponibilidad se verifica al confirmar. Las citas canceladas se conservan en Historial.</p></details>
      {loading && <p role="status">Cargando calendario...</p>}{error && <p role="alert">{error} <button onClick={() => setRevision(n => n + 1)}>Reintentar</button></p>}
      {!loading && !error && <div className="professional-calendar-scroll" role="region" aria-label="Días del calendario" tabIndex={0}><div className={`professional-calendar-grid view-${view}`}>
        {range.days.map(day => {
          const start = +dayStart(day), end = +dayStart(addDays(day, 1));
          const entries = events.filter(e => +new Date(e.inicio) < end && +(e.fin ? new Date(e.fin) : new Date(+new Date(e.inicio) + 1)) > start);
          const expanded = Boolean(expandedDays[day]);
          const visibleEntries = view === 'dia' || expanded ? entries : entries.slice(0, 3);
          return <section className="professional-calendar-day" key={day} aria-label={day}>
            <button className="professional-day-title" onClick={() => { setDate(day); setView('dia'); }}>{formatDay(day, { weekday: 'short', day: 'numeric' })}</button>
            {configurations[startOfWeek(day)] && <small>Bloques de {configurations[startOfWeek(day)].blockMinutes} min</small>}
            {!entries.length && <p>Sin citas ni disponibilidad publicada.</p>}
            <div id={`professional-day-events-${day}`} className="professional-day-events">{visibleEntries.map(entry => <div key={entry.id} className={`professional-event is-${entry.estado}`}>
              <strong>{reservationLabels[entry.estado] || entry.estado}</strong><time>{businessTime(entry.inicio)}–{entry.fin ? businessTime(entry.fin) : 'Duración por verificar'}</time>
              {entry.estado === 'disponible' && <small className="professional-availability-note">{entry.fin && +new Date(entry.fin) <= Date.now() ? 'Intervalo publicado · pasado' : 'Disponibilidad publicada'}</small>}
              {entry.cliente && <span>{entry.cliente.nombre}</span>}{entry.servicio && <span>{entry.servicio.nombre_servicio}</span>}
              {!entry.block && entry.estado !== 'disponible' && <button type="button" onClick={() => setSelected(entry)}>Ver cita</button>}
              {entry.block && <button disabled={busy || +new Date(entry.inicio) <= Date.now()} onClick={async () => {
                if (removing.current || busy) return;
                removing.current = true; setBusy(true);
                try {
                  if (!await confirmAction('¿Retirar este bloqueo? Las reservas existentes se conservan.', 'Sí, retirar bloqueo')) return;
                  await professionalApi(`/profesional/bloqueos/${entry.id}`, 'DELETE'); void notifySuccess('Bloqueo retirado.'); window.dispatchEvent(new Event('professional-calendar-updated')); window.dispatchEvent(new Event('professional-blocks-updated'));
                } catch { void notifyError('No se pudo retirar el bloqueo. Inténtalo nuevamente.'); }
                finally { removing.current = false; setBusy(false); }
              }}>Retirar bloqueo</button>}
            </div>)}</div>
            {view !== 'dia' && entries.length > 3 && <button type="button" className="professional-day-toggle" aria-expanded={expanded} aria-controls={`professional-day-events-${day}`} onClick={event => {
              const toggle = event.currentTarget;
              setExpandedDays(current => ({ ...current, [day]: !expanded }));
              if (expanded) requestAnimationFrame(() => toggle.scrollIntoView({ block: 'nearest', behavior: 'instant' }));
            }}>{expanded ? 'Mostrar menos' : `Ver todas (${entries.length})`}</button>}
          </section>;
        })}
      </div></div>}
      <details id="professional-block-form" className="professional-block-form" ref={blockForm} open={blockFormOpen} onToggle={event => setBlockFormOpen(event.currentTarget.open)}><summary>Agregar bloqueo o descanso</summary>
        <p>Impide nuevas reservas en ese intervalo. Las citas ya agendadas se mantienen.</p>
        {/* Preserve hash navigation so the panel opens before the layout tries to scroll to it. */}
        <a className="professional-day-block-link" href="#disponibilidad-profesional" onClick={event => event.stopPropagation()}>Bloquear o desbloquear un día completo</a>
        <form className="professional-period" onSubmit={async event => {
          event.preventDefault(); const values = new FormData(event.currentTarget); setBusy(true); setError('');
          const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
          try {
            const payload = { inicio: slotInstant(String(values.get('dia')), minutes(String(values.get('inicio')))).toISOString(), fin: slotInstant(String(values.get('dia')), minutes(String(values.get('fin')))).toISOString(), tipo: values.get('tipo') };
            try { await professionalApi('/profesional/bloqueos', 'POST', payload); }
            catch (error) {
              if (!Array.isArray((error as { conflictos?: string[] }).conflictos)) throw error;
              if (!await confirmAction(errorMessage(error), 'Conservar citas y bloquear')) return;
              await professionalApi('/profesional/bloqueos', 'POST', { ...payload, conservarReservas: true });
            }
            void notifySuccess('Bloqueo guardado.'); window.dispatchEvent(new Event('professional-calendar-updated')); window.dispatchEvent(new Event('professional-blocks-updated'));
          } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
        }}><label>Día del bloqueo<input type="date" name="dia" defaultValue={date} min={businessDate()} required /></label><label>Inicio del bloqueo<input type="time" name="inicio" required /></label><label>Fin del bloqueo<input type="time" name="fin" required /></label><label>Tipo<select name="tipo"><option value="bloqueado">Bloqueo</option><option value="descanso">Descanso</option></select></label><button disabled={busy}>Guardar bloqueo</button></form>
      </details>
    </article>
    {selected && <AppointmentDetails appointment={selected} onClose={() => setSelected(null)} />}
  </section>;
}
