import { readFileSync } from 'fs';
import path from 'path';
import type { EmailMessage } from '../services/mail';

export interface WelcomeRecipient {
  nombre: string;
  email: string;
  rol: 'cliente' | 'barbero';
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}

// A local CID image also works when the backend runs without the frontend.
let logo: Buffer | undefined;
try { logo = readFileSync(path.join(__dirname, '../assets/mail-logo.png')); } catch { /* Brand text remains visible. */ }

export function welcomeEmail(user: WelcomeRecipient, appUrl: string): EmailMessage {
  const pending = user.rol === 'barbero';
  const title = pending ? 'Tu registro como barbero está pendiente de aprobación' : '¡Bienvenido a Conce Barber Club!';
  const content = pending
    ? 'Recibimos tu registro como barbero. Tu cuenta está pendiente de aprobación administrativa. El equipo revisará tu solicitud antes de habilitar tus funciones profesionales.'
    : 'Tu cuenta de cliente fue creada correctamente. Ya puedes iniciar sesión, conocer a nuestros barberos y reservar tu próxima visita.';
  const loginUrl = new URL('/login', appUrl).href;
  return {
    to: { name: user.nombre, address: user.email },
    subject: pending ? 'Conce Barber Club: registro pendiente de aprobación' : 'Bienvenido a Conce Barber Club',
    text: `Hola, ${user.nombre}.\n\n${title}\n\n${content}\n\nIniciar sesión: ${loginUrl}\n\nGracias por ser parte de Conce Barber Club.\nEste correo es automático. Si no creaste esta cuenta, puedes ignorarlo.`,
    html: `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#172033;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td align="center" style="padding:28px 20px;background-color:#061a45;border-bottom:4px solid #ffc928;">
${logo ? '<img src="cid:conce-barber-logo" alt="Conce Barber Club" width="144" style="display:block;max-width:100%;height:auto;margin:0 auto 12px;">' : ''}
<p style="margin:0;color:#ffc928;font-size:22px;font-weight:bold;">Conce Barber Club</p></td></tr>
<tr><td style="padding:28px 24px;font-size:16px;line-height:1.7;">
<p style="margin-top:0;">Hola, ${escapeHtml(user.nombre)}.</p>
<h1 style="font-size:24px;line-height:1.3;color:#061a45;">${title}</h1>
<p>${content}</p>
<p style="margin:28px 0;"><a href="${escapeHtml(loginUrl)}" style="display:inline-block;background-color:#1261d8;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:8px;">Iniciar sesión</a></p>
<p>Gracias por ser parte de Conce Barber Club.</p>
<p style="font-size:13px;overflow-wrap:anywhere;">Si el botón no funciona, visita <a href="${escapeHtml(loginUrl)}" style="color:#1261d8;">${escapeHtml(loginUrl)}</a>.</p>
</td></tr><tr><td style="padding:20px 24px;background-color:#061a45;color:#ffffff;font-size:12px;line-height:1.6;border-top:3px solid #39b54a;">Este correo es automático. Si no creaste esta cuenta, puedes ignorarlo.</td></tr>
</table></td></tr></table></body></html>`,
    attachments: logo ? [{ filename: 'conce-barber-club.png', content: logo, contentType: 'image/png', cid: 'conce-barber-logo', contentDisposition: 'inline' }] : [],
  };
}
