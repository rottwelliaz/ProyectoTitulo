import { readFileSync } from 'fs';
import path from 'path';
export const escapeEmailHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
let logo: Buffer | undefined;
try { logo = readFileSync(path.join(__dirname, '../assets/mail-logo.png')); } catch { /* Text brand remains visible. */ }

// Same layout, CID logo, typography and palette as the existing account emails.
export function brandedEmail(title: string, body: string, url: string, action: string) {
  const e = escapeEmailHtml;
  return {
    html: `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(title)}</title></head><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#172033"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden"><tr><td align="center" style="padding:28px 20px;background:#061a45;border-bottom:4px solid #ffc928">${logo ? '<img src="cid:conce-barber-logo" alt="Conce Barber Club" width="144" style="display:block;max-width:100%;height:auto;margin:0 auto 12px">' : ''}<p style="color:#ffc928;font-size:22px;font-weight:bold">Conce Barber Club</p></td></tr><tr><td style="padding:28px 24px;font-size:16px;line-height:1.7"><h1 style="font-size:24px;color:#061a45">${e(title)}</h1>${body}<p style="margin:28px 0"><a href="${e(url)}" style="display:inline-block;padding:12px 24px;border-radius:8px;background:#1261d8;color:#fff;text-decoration:none;font-weight:bold">${e(action)}</a></p><p style="font-size:13px;overflow-wrap:anywhere">Si el botón no funciona, visita <a href="${e(url)}">${e(url)}</a>.</p></td></tr><tr><td style="background:#061a45;color:#fff;border-top:3px solid #39b54a;padding:20px 24px;font-size:12px">Este correo es automático. Conce Barber Club.</td></tr></table></td></tr></table></body></html>`,
    attachments: logo ? [{ filename: 'conce-barber-club.png', content: logo, contentType: 'image/png', cid: 'conce-barber-logo', contentDisposition: 'inline' as const }] : [],
  };
}
