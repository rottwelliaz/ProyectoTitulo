import { useEffect, useState } from 'react';
import { API_URL } from '../lib/session';
interface Reviews { total: number; totalComentarios: number; promedio: number | null; page: number; items: { id: number; autor: string; comentario: string; puntuacion: number; fecha_publicacion: string }[] }
export default function PublicReviews({ barberId }: { barberId: number }) {
  const [data, setData] = useState<Reviews | null>(null), [page, setPage] = useState(1), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setError('');
    void fetch(`${API_URL}/usuarios/barberos/${barberId}/resenas?page=${page}`, { signal: controller.signal }).then(async response => {
      const value = await response.json(); if (!response.ok) throw Error(value.message || 'No se pudieron cargar las reseñas.'); return value;
    }).then(setData).catch(reason => { if (!controller.signal.aborted) setError(reason.message || 'No se pudo conectar.'); });
    return () => controller.abort();
  }, [barberId, page, retry]);
  return <section className="public-panel reviews-section"><h2>Reseñas y calificaciones</h2>
    {error ? <><p role="alert">{error}</p><button onClick={() => setRetry(v => v + 1)}>Reintentar</button></> : !data ? <p role="status">Cargando reseñas...</p> : <>
      {data.total ? <p><span aria-hidden="true" className="review-rating">★</span> {data.promedio!.toLocaleString('es-CL', { maximumFractionDigits: 2 })} estrellas ({data.total} {data.total === 1 ? 'evaluación' : 'evaluaciones'})</p> : <p>Este profesional aún no ha recibido evaluaciones. Tu experiencia puede ser la primera.</p>}
      {data.items.map(item => <article key={item.id} className="review-item"><strong>{item.autor || 'Cliente'}</strong><p className="review-rating" aria-label={`${item.puntuacion} de 5 estrellas`}>{'★'.repeat(item.puntuacion)}{'☆'.repeat(5-item.puntuacion)}</p><p className="review-verified">Atención verificada</p><p className="review-comment">{item.comentario}</p><time dateTime={item.fecha_publicacion}>{new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long' }).format(new Date(item.fecha_publicacion))}</time></article>)}
      {data.totalComentarios > 10 && <nav aria-label="Páginas de reseñas"><button disabled={page === 1} onClick={() => setPage(v => v - 1)}>Anterior</button><span> Página {page} de {Math.ceil(data.totalComentarios/10)} </span><button disabled={page*10 >= data.totalComentarios} onClick={() => setPage(v => v + 1)}>Siguiente</button></nav>}
    </>}
  </section>;
}
