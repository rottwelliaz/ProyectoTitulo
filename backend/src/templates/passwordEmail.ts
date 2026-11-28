import { brandedEmail, escapeEmailHtml as escape } from './brandedEmail';
import type { EmailMessage } from '../services/mail';

export function passwordEmail(user: { nombre: string; email: string }, appUrl: string, token?: string): EmailMessage {
  const url = new URL(token ? '/restablecer-contrasena' : '/login', appUrl);
  // Fragment keeps the bearer secret out of HTTP access logs and referrer headers.
  if (token) url.hash = `token=${token}`;
  const title = token ? 'Recupera tu contraseña' : 'Tu contraseña fue modificada';
  const content = token
    ? 'Se solicitó recuperar la contraseña de tu cuenta. El enlace expira en 15 minutos y solo puede utilizarse una vez. Si no solicitaste este cambio, ignora este mensaje: tu contraseña seguirá siendo la misma.'
    : 'Tu contraseña fue modificada correctamente. Las sesiones anteriores fueron cerradas. Si no realizaste este cambio, solicita recuperar tu contraseña de inmediato.';
  const action = token ? 'Restablecer contraseña' : 'Iniciar sesión';
  return {
    to: { name: user.nombre, address: user.email }, subject: `Conce Barber Club: ${title}`,
    text: `Hola, ${user.nombre}.\n\n${title}\n\n${content}\n\n${action}: ${url.href}\n\nConce Barber Club`,
    ...brandedEmail(title, `<p>Hola, ${escape(user.nombre)}.</p><p>${content}</p>`, url.href, action),
  };
}
