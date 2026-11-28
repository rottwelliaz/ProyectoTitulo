import { MailConfigurationError } from '../config/mail';

export function mailDiagnostic(error: unknown): string {
  if (error instanceof MailConfigurationError) return error.message;
  // Never interpolate raw SMTP messages, responses, commands or error codes.
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'EAUTH': return 'Gmail rechazó la autenticación (EAUTH). Revisa SMTP_USER y la contraseña de aplicación SMTP_APP_PASSWORD; no uses tu contraseña habitual de Google.';
    case 'EDNS':
    case 'ENOTFOUND':
    case 'EAI_AGAIN': return 'No se pudo resolver smtp.gmail.com. Revisa la conexión a Internet y el DNS.';
    case 'ETIMEDOUT': return 'La conexión SMTP excedió el tiempo de espera (ETIMEDOUT). Revisa la red y el acceso al puerto configurado (465 o 587).';
    case 'ECONNECTION':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
    case 'ESOCKET': return 'No se pudo establecer o mantener la conexión SMTP. Revisa la red, el firewall y SMTP_PORT (465 o 587).';
    case 'ETLS':
    case 'CERT_HAS_EXPIRED':
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE': return 'Falló la validación TLS. Revisa los certificados y la fecha del equipo; no desactives la validación de certificados.';
    default: return 'No se pudo completar la prueba SMTP. Revisa la configuración y el acceso a Gmail; se omitieron los detalles para proteger datos sensibles.';
  }
}
