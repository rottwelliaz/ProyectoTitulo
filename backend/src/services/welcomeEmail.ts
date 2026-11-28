import { getEmailService, logMailFailure } from './mail';
import { welcomeEmail, WelcomeRecipient } from '../templates/welcomeEmail';

// Registration is already committed. SMTP failures must never undo it.
export async function sendWelcomeEmail(user: WelcomeRecipient): Promise<void> {
  try {
    const service = getEmailService();
    if (service) await service.send(welcomeEmail(user, service.appUrl));
  } catch {
    logMailFailure();
  }
}
