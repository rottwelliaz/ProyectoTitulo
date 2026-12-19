import { Response } from 'express';
import prisma from '../config/prisma';
import { AuthRequest } from '../middleware/auth';
import { adminBarberStatistics, adminStatisticsRange } from '../services/adminBarberStatistics';

export async function getAdminBarberStatistics(req: AuthRequest, res: Response) {
  res.set('Cache-Control', 'no-store');
  if (req.user?.rol !== 'admin') return res.status(403).json({ message: 'No autorizado' });
  try {
    const id = Number(req.params.id);
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id) || id > 2147483647) throw new RangeError('Identificador de barbero inválido');
    const { start, end } = adminStatisticsRange(req.query);
    // The route takes User.id, never BarberProfile.id from the admin card.
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, nombre: true, email: true,
      rol: true, aprobado: true, perfilBarbero: { select: { id: true } } } });
    if (user?.rol !== 'barbero' || !user.perfilBarbero) return res.status(404).json({ message: 'Barbero no encontrado' });
    const data = await adminBarberStatistics(user.perfilBarbero.id, start, end);
    return res.json({ barbero: { id: user.id, nombre: user.nombre, email: user.email, aprobado: user.aprobado }, ...data });
  } catch (error) {
    if (error instanceof RangeError) return res.status(400).json({ message: error.message });
    console.error('admin barber statistics', error);
    return res.status(500).json({ message: 'No se pudieron cargar las atenciones del barbero' });
  }
}
