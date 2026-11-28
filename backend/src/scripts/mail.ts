import { mailConfig, MailConfigurationError } from '../config/mail';
import { mailDiagnostic } from '../services/mailDiagnostic';
import { getEmailService } from '../services/mail';
import { welcomeEmail } from '../templates/welcomeEmail';

async function main() {
  const [command, role, ...extra] = process.argv.slice(2);
  if (process.env.NODE_ENV === 'production') throw new MailConfigurationError('Las pruebas manuales de correo solo están habilitadas fuera de producción');
  if (extra.length || !['verify', 'send'].includes(command) || (command === 'verify' && role) || (command === 'send' && role && !['cliente', 'barbero'].includes(role))) {
    throw new MailConfigurationError('Uso: npm run mail:verify | npm run mail:test -- [cliente|barbero]');
  }
  const config = mailConfig();
  const service = getEmailService();
  if (!config || !service) throw new MailConfigurationError('El envío está deshabilitado. Configura MAIL_ENABLED=true, SMTP_USER y SMTP_APP_PASSWORD en backend/.env');
  await service.verify();
  console.log('Conexión y autenticación SMTP correctas.');
  if (command === 'send') {
    // Fixed recipient: this command cannot send to arbitrary third parties.
    await service.send(welcomeEmail({ nombre: 'Prueba local', email: config.user, rol: role === 'barbero' ? 'barbero' : 'cliente' }, config.appUrl));
    console.log('Correo de prueba aceptado por Gmail para la propia cuenta SMTP. Revisa Recibidos y Spam.');
  }
}

main().catch((error: unknown) => {
  console.error(`Prueba fallida. ${mailDiagnostic(error)}`);
  process.exitCode = 1;
});
