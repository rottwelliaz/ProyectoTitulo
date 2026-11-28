import nodemailer, { SendMailOptions, Transporter } from 'nodemailer';
import { mailConfig, MailConfig } from '../config/mail';

// Callers supply content, never sender credentials or arbitrary attachment paths.
export type EmailMessage = Pick<SendMailOptions, 'to' | 'subject' | 'html' | 'text' | 'attachments'>;

export function createEmailService(config: MailConfig, transport?: Transporter) {
  const smtp = transport ?? nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: config.port,
    secure: config.port === 465,
    requireTLS: true,
    auth: { user: config.user, pass: config.password },
    tls: { minVersion: 'TLSv1.2' },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    appUrl: config.appUrl,
    verify: () => smtp.verify(),
    send: async (message: EmailMessage) => {
      const info = await smtp.sendMail({
        ...message,
        from: { name: 'Conce Barber Club', address: config.user },
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      if (info.rejected?.length) throw new Error('SMTP rechazó el destinatario');
      return info;
    },
  };
}

export type EmailService = ReturnType<typeof createEmailService>;
let service: EmailService | undefined;

export function getEmailService(): EmailService | null {
  if (service) return service;
  const config = mailConfig();
  if (!config) return null;
  service = createEmailService(config);
  return service;
}

// Never print the raw SMTP error: it can contain recipients, credentials or content.
export function logMailFailure() {
  console.error('[mail] No se pudo enviar el correo. Revisa la configuración SMTP y ejecuta mail:verify.');
}
