import type { Response } from 'express';
import prisma from '../config/prisma';
import type { AuthRequest } from '../middleware/auth';
import { professionalSelect } from '../services/professionalPrivacy';
import { getOwnBarberProfile } from '../services/barberProfile';
import { toNumber } from '../utils/number';
import { workplaceCoordinates } from '../services/geolocation';
import { scheduleFailure } from '../services/schedule';
import { reverseGeocodeWorkplace } from '../services/reverseGeocoding';
import { searchWorkplaceAddress } from '../services/forwardGeocoding';

export const searchAddress = async (req: AuthRequest, res: Response) => {
  res.set('Cache-Control', 'no-store');
  try { return res.json({ resultados: await searchWorkplaceAddress(req.body?.direccion) }); }
  catch(error) {
    const failure = scheduleFailure(error);
    if (failure?.status === 429) res.set('Retry-After','2');
    return res.status(failure?.status ?? 503).json({message:failure?.message ?? 'No se pudo buscar la dirección.'});
  }
};

export const lookupWorkplaceAddress = async (req: AuthRequest, res: Response) => {
  try {
    const point = workplaceCoordinates(req.body);
    if (typeof point.latitud !== 'number' || typeof point.longitud !== 'number') {
      return res.status(400).json({ message: 'Selecciona un punto válido para buscar la dirección.' });
    }
    const address = await reverseGeocodeWorkplace({ latitud: point.latitud, longitud: point.longitud });
    res.set('Cache-Control', 'no-store');
    return res.json(address ?? { direccion: null, tieneNumero: false });
  } catch (error) {
    const failure = scheduleFailure(error);
    if (failure?.status === 429) res.set('Retry-After', '2');
    return res.status(failure?.status ?? 503).json({ message: failure?.message ?? 'No se pudo buscar la dirección. Escríbela manualmente.' });
  }
};

const canAccessLugarTrabajo = async (lugarTrabajoId: number, req: AuthRequest) => {
  const lugarTrabajo = await prisma.lugarTrabajo.findUnique({
    where: { id: lugarTrabajoId },
    include: {
      barberos: { select: professionalSelect },
    },
  });

  if (!lugarTrabajo) {
    return { lugarTrabajo: null, allowed: false };
  }

  if (req.user?.rol === 'admin') {
    return { lugarTrabajo, allowed: true };
  }

  const allowed = lugarTrabajo.barberos.some((barbero) => barbero.usuarioId === req.user?.id);
  return { lugarTrabajo, allowed };
};

export const createLugarTrabajo = async (req: AuthRequest, res: Response) => {
  try {
    const { nombre_barberia, direccion, perfilBarberoId } = req.body;
    const coordinates = workplaceCoordinates(req.body);

    if (typeof nombre_barberia !== 'string' || !nombre_barberia.trim() ||
        typeof direccion !== 'string' || !direccion.trim()) {
      return res.status(400).json({ message: 'Nombre de la barbería y dirección son requeridos' });
    }

    let barberProfileId: number;

    if (req.user?.rol === 'barbero') {
      const barberProfile = await getOwnBarberProfile(req.user.id);
      if (!barberProfile) {
        return res.status(404).json({ message: 'No tienes perfil de barbero creado' });
      }
      barberProfileId = barberProfile.id;
      if (barberProfile.lugarTrabajoId) {
        return res.status(409).json({
          message: 'Ya tienes un lugar de trabajo. Puedes editarlo o eliminarlo antes de crear otro.',
        });
      }
    } else {
      barberProfileId = toNumber(perfilBarberoId);
      if (!Number.isSafeInteger(barberProfileId) || barberProfileId <= 0) {
        return res.status(400).json({ message: 'perfilBarberoId debe ser válido' });
      }

      const barberProfile = await prisma.barberProfile.findUnique({
        where: { id: barberProfileId },
      });

      if (!barberProfile) {
        return res.status(404).json({ message: 'Perfil de barbero no encontrado' });
      }

      if (barberProfile.lugarTrabajoId) {
        return res.status(409).json({
          message: 'El barbero ya tiene un lugar de trabajo asignado.',
        });
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const lugarTrabajo = await tx.lugarTrabajo.create({
        data: {
          nombre_barberia: nombre_barberia.trim(),
          direccion: direccion.trim(),
          ...coordinates,
        },
      });

      await tx.barberProfile.update({
        where: { id: barberProfileId },
        data: { lugarTrabajoId: lugarTrabajo.id },
      });

      return tx.lugarTrabajo.findUnique({
        where: { id: lugarTrabajo.id },
        include: { barberos: { select: professionalSelect } },
      });
    });

    return res.status(201).json(created);
  } catch (error) {
    const failure = scheduleFailure(error);
    if (failure) return res.status(failure.status).json({ message: failure.message });
    console.error('createLugarTrabajo error', error);
    return res.status(500).json({ message: 'Error al crear lugar de trabajo' });
  }
};

export const getLugaresTrabajo = async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.rol === 'admin') {
      const lugaresTrabajo = await prisma.lugarTrabajo.findMany({
        include: {
          barberos: {
            select: {
              ...professionalSelect,
              usuario: {
                select: {
                  id: true,
                  nombre: true,
                  email: true,
                  rol: true,
                },
              },
            },
          },
        },
      });

      return res.json(lugaresTrabajo);
    }

    const barberProfile = await getOwnBarberProfile(req.user!.id);
    if (!barberProfile?.lugarTrabajoId) {
      return res.json([]);
    }

    const lugarTrabajo = await prisma.lugarTrabajo.findUnique({
      where: { id: barberProfile.lugarTrabajoId },
      include: { barberos: { select: professionalSelect } },
    });

    return res.json(lugarTrabajo ? [lugarTrabajo] : []);
  } catch (error) {
    console.error('getLugaresTrabajo error', error);
    return res.status(500).json({ message: 'Error al obtener lugares de trabajo' });
  }
};

export const getLugarTrabajoById = async (req: AuthRequest, res: Response) => {
  try {
    const id = toNumber(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID inválido' });
    }

    const { lugarTrabajo, allowed } = await canAccessLugarTrabajo(id, req);

    if (!lugarTrabajo) {
      return res.status(404).json({ message: 'Lugar de trabajo no encontrado' });
    }

    if (!allowed) {
      return res.status(403).json({ message: 'No autorizado para ver este lugar de trabajo' });
    }

    return res.json(lugarTrabajo);
  } catch (error) {
    console.error('getLugarTrabajoById error', error);
    return res.status(500).json({ message: 'Error al obtener lugar de trabajo' });
  }
};

export const updateLugarTrabajo = async (req: AuthRequest, res: Response) => {
  try {
    const id = toNumber(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID inválido' });
    }

    const { lugarTrabajo, allowed } = await canAccessLugarTrabajo(id, req);

    if (!lugarTrabajo) {
      return res.status(404).json({ message: 'Lugar de trabajo no encontrado' });
    }

    if (!allowed) {
      return res.status(403).json({ message: 'No autorizado para editar este lugar de trabajo' });
    }

    const nombreBarberia = req.body.nombre_barberia;
    const coordinates = workplaceCoordinates(req.body);
    const direccion = req.body.direccion;
    if ((nombreBarberia !== undefined && !String(nombreBarberia).trim()) ||
        (direccion !== undefined && !String(direccion).trim())) {
      return res.status(400).json({ message: 'El nombre y la dirección no pueden estar vacíos' });
    }

    const updated = await prisma.lugarTrabajo.update({
      where: { id },
      data: {
        nombre_barberia: nombreBarberia !== undefined ? String(nombreBarberia).trim() : undefined,
        direccion: direccion !== undefined ? String(direccion).trim() : undefined,
        ...coordinates,
      },
    });

    return res.json(updated);
  } catch (error) {
    const failure = scheduleFailure(error);
    if (failure) return res.status(failure.status).json({ message: failure.message });
    console.error('updateLugarTrabajo error', error);
    return res.status(500).json({ message: 'Error al editar lugar de trabajo' });
  }
};

export const deleteLugarTrabajo = async (req: AuthRequest, res: Response) => {
  try {
    const id = toNumber(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'ID inválido' });
    }

    const { lugarTrabajo, allowed } = await canAccessLugarTrabajo(id, req);

    if (!lugarTrabajo) {
      return res.status(404).json({ message: 'Lugar de trabajo no encontrado' });
    }

    if (!allowed) {
      return res.status(403).json({ message: 'No autorizado para eliminar este lugar de trabajo' });
    }

    await prisma.lugarTrabajo.delete({ where: { id } });
    return res.status(204).send();
  } catch (error) {
    console.error('deleteLugarTrabajo error', error);
    return res.status(500).json({ message: 'Error al eliminar lugar de trabajo' });
  }
};
