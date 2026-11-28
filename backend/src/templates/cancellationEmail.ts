import { EmailAppointment, appointmentDetails } from './appointmentEmail';
import { brandedEmail, escapeEmailHtml as e } from './brandedEmail';
import type { EmailMessage } from '../services/mail';

export function cancellationEmail(cita: EmailAppointment, audience: string, actor: string | null | undefined, appUrl: string): EmailMessage {
  const client = audience === 'cliente';
  const byClient = actor === 'cliente';
  const byBarber = actor === 'barbero';
  const title = client
    ? byClient ? 'Tu reserva ha sido cancelada' : byBarber ? 'Tu cita ha sido cancelada por el profesional' : 'Tu cita ha sido cancelada por administración'
    : byClient ? 'Un cliente ha cancelado su reserva' : byBarber ? 'Cancelaste la cita correctamente' : 'Administración ha cancelado una cita';
  const note = byClient ? 'El cliente canceló su reserva correctamente.' : byBarber ? 'El profesional canceló esta cita.' : 'La administración canceló esta cita.';
  const invitation = client
    ? byClient ? 'Puedes realizar una nueva reserva desde la plataforma.' : 'Lamentamos las molestias. Te invitamos a reservar otro horario o buscar otro profesional.'
    : 'El horario puede volver a reservarse si la agenda publicada y los bloqueos actuales lo permiten. La cancelación no vuelve a publicar horarios retirados.';
  // Reuse existing snapshots, date/CLP formatting and recipient projection.
  const rows = appointmentDetails(cita);
  const details = rows.map(([label, value]) => `${label}: ${value}`).join('\n');
  const recipient = client ? cita.cliente! : cita.barbero.usuario;
  const url = new URL(client ? '/mis-citas' : '/perfil-profesional', appUrl).href;
  return {
    to: { name: recipient.nombre, address: recipient.email }, subject: `${title} | Conce Barber Club`,
    text: `Hola, ${recipient.nombre}.\n\n${title}\n${note}\n\n${details}\n\n${invitation}\nConsultar agenda: ${url}`,
    ...brandedEmail(title, `<p>Hola, ${e(recipient.nombre)}.</p><p>${note}</p><p style="color:#E5484D;font-weight:bold">Estado: Cancelada</p>${details.split('\n').filter(row => !row.startsWith('Estado:')).map(row => `<p>${e(row)}</p>`).join('')}<p>${invitation}</p>`, url, client ? 'Consultar mis reservas' : 'Consultar agenda'),
  };
}
