import { useEffect, useState, type FormEvent } from 'react';
import { API_URL, requireSession, authFetch } from '../lib/session';

export default function ReviewForm() {
  const [appointment, setAppointment] = useState<any>(null);
  const [error, setError] = useState('');
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const [publishComment, setPublishComment] = useState(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [retry, setRetry] = useState(0);
  const [attendanceNotice, setAttendanceNotice] = useState('');
  const confirmAttendance = async (asistio: boolean) => {
    if (busy || appointment?.asistio != null) return;
    setBusy(true); setError('');
    try {
      const response = await authFetch(`${API_URL}/citas/${encodeURIComponent(appointment.id)}/asistencia`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` }, body: JSON.stringify({ asistio }) });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || 'No se pudo registrar tu respuesta.');
      setAppointment((value: any) => ({ ...value, asistio: data.asistio }));
      setAttendanceNotice(data.message);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo conectar.'); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!(await requireSession())) return;
        const id = new URLSearchParams(location.search).get('cita');
        if (!id || id.length > 100) throw Error('El enlace de la atención no es válido.');
        const response = await authFetch(`${API_URL}/citas/${encodeURIComponent(id)}/resena`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
        const data = await response.json();
        if (!response.ok) throw Error(data.message || 'No se pudo cargar la atención.');
        if (active) { setAppointment(data); setError(''); }
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : 'No se pudo cargar la atención.'); }
    })();
    return () => { active = false; };
  }, [retry]);
  const publish = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || success || appointment?.resena || appointment?.asistio !== true) return;
    if (!score || comment.trim().length > 500) { setError('Selecciona de 1 a 5 estrellas. Si escribes un comentario, utiliza hasta 500 caracteres.'); return; }
    setBusy(true); setError('');
    try {
      const response = await authFetch(`${API_URL}/citas/${encodeURIComponent(appointment.id)}/resena`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` }, body: JSON.stringify({ puntuacion: score, comentario: comment.trim(), publicarComentario: publishComment && comment.trim().length > 0 }) });
      const data = await response.json();
      if (!response.ok) { if (response.status === 409) setRetry(v => v + 1); throw Error(data.message || 'No se pudo publicar.'); }
      setSuccess(data.message);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo conectar. Inténtalo nuevamente.'); }
    finally { setBusy(false); }
  };
  return <section className="review-panel">
    <a href="/mis-citas">← Volver a mis citas</a>
    <p className="review-eyebrow">Conce Barber Club</p><h1>Califica tu atención</h1>
    {error && <p role="alert">{error}</p>}
    {!appointment ? <><p role="status">{error ? 'No se pudo abrir esta atención.' : 'Cargando atención...'}</p>{error && <button onClick={() => setRetry(v => v + 1)}>Reintentar</button>}</> : <>
      <h2>{appointment.profesional}</h2><p>{appointment.servicio || 'Servicio realizado'}</p>
      <p>{new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short' }).format(new Date(appointment.fecha_hora))}</p>
      <p className="review-verified">{appointment.resena || appointment.asistio === true ? 'Atención confirmada por el cliente · Atención verificada' : 'Horario de la reserva terminado'}</p>
      {attendanceNotice && <p role="status">{attendanceNotice}</p>}
      {success ? <p role="status">{success}</p> : appointment.resena ? <>
        <p role="status">Reseña enviada. Gracias por compartir tu experiencia.</p>
        <p className="review-rating">Tu puntuación: {appointment.resena.puntuacion}/5</p>
        {appointment.resena.comentario && <>
          <p className="review-comment">{appointment.resena.comentario}</p>
          <p className="review-visibility-label">{appointment.resena.publicarComentario ? 'Autorizaste la publicación de tu comentario.' : 'Tu comentario es privado.'}</p>
        </>}
      </> :
        appointment.asistio == null ? <section aria-busy={busy}>
          <h2>¿Se realizó tu atención?</h2><p>Confirma si asististe antes de evaluar tu experiencia.</p>
          <div className="attendance-actions"><button type="button" disabled={busy} onClick={() => void confirmAttendance(true)}>Sí, recibí la atención</button><button type="button" disabled={busy} onClick={() => void confirmAttendance(false)}>No, no se realizó</button></div>
        </section> : appointment.asistio === false ? <p>No registraremos una reseña para esta cita. Puedes volver a tus reservas.</p> :
        <form onSubmit={publish} aria-busy={busy}>
          <fieldset disabled={busy}><legend>¿Qué te pareció el servicio recibido?</legend><div className="review-score"><div className="review-stars">
            {[1,2,3,4,5].map(value => <label key={value} className={value <= score ? 'selected' : ''}>
              <input type="radio" name="puntuacion" value={value} required checked={score === value} onChange={() => setScore(value)} aria-label={`${value} ${value === 1 ? 'estrella' : 'estrellas'}`} /><span aria-hidden="true">★</span>
            </label>)}
          </div><span className="review-score-value" aria-live="polite">{score}/5</span></div></fieldset>
          <label htmlFor="review-comment">Cuéntanos cómo fue tu atención (opcional)</label>
          <textarea id="review-comment" maxLength={500} rows={4} value={comment} disabled={busy} onChange={event => setComment(event.target.value)} aria-describedby="review-counter" />
          <p id="review-counter">{comment.length}/500 caracteres · Comentario opcional</p>
          <label className="review-consent" htmlFor="review-publish-comment">
            <input id="review-publish-comment" type="checkbox" checked={publishComment} disabled={busy || !comment.trim()} onChange={event => setPublishComment(event.target.checked)} aria-describedby="review-privacy-help review-privacy-state" />
            <span>Publicar mi comentario en el perfil del barbero</span>
          </label>
          <div className="review-privacy">
            <p id="review-privacy-state" className="review-privacy-title" aria-live="polite"><span aria-hidden="true">ⓘ</span> {!comment.trim() ? 'Tu puntuación cuenta' : publishComment ? 'Tu comentario será público' : 'Tu comentario será privado'}</p>
            <p id="review-privacy-help">Tu puntuación siempre se utilizará para calcular la calificación del profesional. Si no autorizas la publicación, tu comentario no será visible públicamente.</p>
          </div>
          <button type="submit" disabled={busy}>{busy ? 'Enviando...' : 'Enviar evaluación'}</button>
        </form>}
    </>}
  </section>;
}
