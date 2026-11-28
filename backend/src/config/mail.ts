export interface MailConfig {
  user: string;
  password: string;
  port: 465 | 587;
  appUrl: string;
}

// Only fixed, developer-authored messages belong in this error type.
export class MailConfigurationError extends Error {}

export function mailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | null {
  if (!env.MAIL_ENABLED || env.MAIL_ENABLED === 'false') return null;
  if (env.MAIL_ENABLED !== 'true') throw new MailConfigurationError('MAIL_ENABLED debe ser true o false');
  const user = env.SMTP_USER?.trim() || '';
  const password = env.SMTP_APP_PASSWORD?.replace(/\s/g, '') || '';
  const port = Number(env.SMTP_PORT || 465);
  if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(user)) {
    throw new MailConfigurationError('Configura SMTP_USER con un correo válido en backend/.env');
  }
  if (!password) throw new MailConfigurationError('Configura SMTP_APP_PASSWORD en backend/.env con una contraseña de aplicación de Google');
  if (port !== 465 && port !== 587) throw new MailConfigurationError('SMTP_PORT debe ser 465 o 587');
  let url: URL;
  try { url = new URL(env.APP_URL || 'http://localhost:3000'); } catch {
    throw new MailConfigurationError('APP_URL debe ser una URL HTTP o HTTPS válida');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new MailConfigurationError('APP_URL debe ser una URL HTTP o HTTPS sin credenciales');
  }
  return { user, password, port, appUrl: url.origin };
}
