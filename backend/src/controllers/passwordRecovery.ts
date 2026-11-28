import { Request, Response } from 'express';
import { randomBytes, createHash } from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '../config/prisma';
import { recoveryEmailValidation, resetPasswordValidation } from '../validations/usuarios';
import { getEmailService, logMailFailure } from '../services/mail';
import { passwordEmail } from '../templates/passwordEmail';

const generic = 'Si el correo está registrado, recibirás las instrucciones para restablecer tu contraseña.';
const invalid = 'El enlace no es válido o ha expirado. Solicita uno nuevo.';
export const resetTokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

// Both known and unknown accounts return before database/SMTP work to avoid timing enumeration.
export async function processRecovery(email: string): Promise<void> {
  try {
    const service = getEmailService();
    if (!service) { logMailFailure(); return; }
    const users = await prisma.user.findMany({ where: { email: { equals: email, mode: 'insensitive' }, activo: true }, take: 2 });
    if (users.length !== 1) return;
    const user = users[0];
    const token = randomBytes(32).toString('hex');
    // One token slot per account: replacing it invalidates every previous link.
    const saved = await prisma.user.updateMany({ where: { id: user.id, activo: true, password: user.password }, data: {
      passwordResetHash: resetTokenHash(token), passwordResetExpiresAt: new Date(Date.now() + 15 * 60_000),
    } });
    if (saved.count) await service.send(passwordEmail(user, service.appUrl, token));
  } catch { logMailFailure(); }
}

export const forgotPassword = (req: Request, res: Response) => {
  const { error, value } = recoveryEmailValidation.validate(req.body);
  if (error) return res.status(400).json({ message: 'Ingresa un correo electrónico válido.' });
  res.status(200).json({ message: generic });
  void processRecovery(value.email);
};

async function confirmation(user: { nombre: string; email: string }) {
  try {
    const service = getEmailService();
    if (service) await service.send(passwordEmail(user, service.appUrl));
  } catch { logMailFailure(); }
}

export const resetPassword = async (req: Request, res: Response) => {
  const { error, value } = resetPasswordValidation.validate(req.body, { abortEarly: false });
  if (error) return res.status(400).json({ message: error.details[0].path[0] === 'token' ? invalid : error.details[0].message });
  try {
    const hash = resetTokenHash(value.token);
    const user = await prisma.user.findUnique({ where: { passwordResetHash: hash } });
    if (!user || !user.activo || !user.passwordResetExpiresAt || user.passwordResetExpiresAt <= new Date()) return res.status(400).json({ message: invalid });
    const password = await bcrypt.hash(value.newPassword, 10);
    // A single conditional SQL UPDATE consumes the token and changes the password atomically.
    // Concurrent reset requests cannot both succeed, even after the initial read.
    const changed = await prisma.user.updateMany({ where: { id: user.id, activo: true, passwordResetHash: hash, passwordResetExpiresAt: { gt: new Date() } }, data: {
      password, passwordResetHash: null, passwordResetExpiresAt: null, sessionVersion: { increment: 1 },
    } });
    if (!changed.count) return res.status(400).json({ message: invalid });
    void confirmation(user);
    return res.json({ message: 'Contraseña restablecida correctamente. Inicia sesión con tu nueva contraseña.' });
  } catch {
    console.error('password reset failed');
    return res.status(500).json({ message: 'No se pudo restablecer la contraseña. Inténtalo nuevamente.' });
  }
};
