import type { EmailMessage } from '../services/mail';
import { EmailAppointment, appointmentDetails } from './appointmentEmail';
import { brandedEmail, escapeEmailHtml as e } from './brandedEmail';
export function reviewInvitation(cita: EmailAppointment, appUrl: string): EmailMessage {
  const title = '¿Cómo fue tu atención? Déjanos tu reseña';
  const url = new URL('/resena', appUrl); url.searchParams.set('cita', cita.id);
  const details = appointmentDetails(cita).filter(([label]) => ['Barbero', 'Servicio', 'Fecha y hora (Chile)'].includes(label));
  const note = 'El horario reservado ya terminó. ¿Se realizó tu atención? Confírmalo desde la plataforma y, si asististe, podrás calificar tu experiencia. Inicia sesión con la cuenta que realizó esta reserva.';
  return { to: { name: cita.cliente!.nombre, address: cita.cliente!.email }, subject: `${title} | Conce Barber Club`,
    text: `Hola, ${cita.cliente!.nombre}.\n\n${note}\n${details.map(([k,v]) => `${k}: ${v}`).join('\n')}\n\nDejar una reseña: ${url.href}`,
    ...brandedEmail(title, `<p>Hola, ${e(cita.cliente!.nombre)}.</p><p>${note}</p>${details.map(([k,v])=>`<p><strong>${e(k)}:</strong> ${e(v)}</p>`).join('')}`, url.href, 'Dejar una reseña') };
}
