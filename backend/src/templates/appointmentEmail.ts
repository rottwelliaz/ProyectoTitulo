import { Prisma } from '@prisma/client';
import { BUSINESS_TIME_ZONE } from '../services/businessTime';
import type { EmailMessage } from '../services/mail';
import { brandedEmail, escapeEmailHtml as e } from './brandedEmail';

export const appointmentEmailInclude = { cliente: true, barbero: { include: { usuario: true, lugarTrabajo: true } }, servicio: true } as const;
export type EmailAppointment = Prisma.CitaGetPayload<{ include: typeof appointmentEmailInclude }>;
export function appointmentDetails(cita: EmailAppointment): string[][] {
  const date = new Intl.DateTimeFormat('es-CL', { timeZone: BUSINESS_TIME_ZONE, dateStyle: 'full', timeStyle: 'short' }).format(cita.fecha_hora);
  const price = cita.precioReservado ?? cita.servicio?.precio;
  return [
    ['Cliente', cita.cliente!.nombre], ['Barbero', cita.barbero.usuario.nombre],
    ['Servicio', cita.nombreServicioReservado ?? cita.servicio?.nombre_servicio ?? 'Servicio reservado'],
    ['Fecha y hora (Chile)', date],
    ['Precio', price == null ? 'Consulta el precio con tu barbero' : new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(price)],
    ['Dirección', cita.barbero.lugarTrabajo?.direccion || 'Confirma la dirección con tu barbero'],
    ['Estado', cita.estado === 'pendiente' ? 'Pendiente de confirmación' : cita.estado === 'confirmada' ? 'Confirmada' : cita.estado === 'cancelada' ? 'Cancelada' : cita.estado],
  ];
}
export function appointmentEmail(cita: EmailAppointment, kind: string, audience: string, appUrl: string): EmailMessage {
  const recipient = audience === 'cliente' ? cita.cliente! : cita.barbero.usuario;
  const title = kind === 'reminder' ? 'Recordatorio de tu próxima cita' : audience === 'cliente' ? 'Recibimos tu reserva' : 'Tienes una nueva reserva';
  const rows = appointmentDetails(cita);
  const note = cita.estado === 'pendiente' ? 'Tu reserva aún está pendiente de confirmación.' : 'Tu reserva está confirmada.';
  const punctual = kind === 'reminder' ? 'Recuerda asistir puntualmente. Revisa tu agenda para consultar cualquier cambio.' : 'Revisa tu agenda para consultar el estado actualizado de la reserva.';
  const url = new URL(audience === 'cliente' ? '/mis-citas' : '/perfil-profesional', appUrl).href;
  return {
    to: { name: recipient.nombre, address: recipient.email }, subject: `Conce Barber Club: ${title}`,
    text: `Hola, ${recipient.nombre}.\n\n${title}\n${note}\n\n${rows.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\n${punctual}\nConsultar reserva: ${url}`,
    ...brandedEmail(title, `<p>Hola, ${e(recipient.nombre)}.</p><p>${note}</p>${rows.map(([label, value]) => `<p><strong>${e(label)}:</strong> ${e(value)}</p>`).join('')}<p>${punctual}</p>`, url, 'Consultar reserva'),
  };
}
