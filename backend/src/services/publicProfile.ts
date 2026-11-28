export const publicServiceSelect = {
  id: true, nombre_servicio: true, descripcion: true, precio: true,
} as const;
export const publicProfileSelect = {
  id: true, biografia: true, especialidades: true, foto_perfil: true,
  lugarTrabajo: { select: { nombre_barberia: true, direccion: true, latitud: true, longitud: true } },
  servicios: { where: { activo: true }, select: publicServiceSelect, orderBy: { nombre_servicio: 'asc' as const } },
} as const;
export const publicUserSelect = {
  id: true, nombre: true, foto_perfil: true, rol: true, aprobado: true,
  perfilBarbero: { select: publicProfileSelect },
} as const;
