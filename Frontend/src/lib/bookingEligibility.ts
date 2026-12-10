interface BookableService { activo?: boolean }
interface BookableProfile {
  id?: number;
  servicios?: BookableService[];
  lugarTrabajo?: object | null;
}

// Public profiles and the catalog receive active services from the API. Also
// reject explicitly disabled services when consuming cached or older responses.
export const activeServices = <T extends BookableService>(services: T[] = []): T[] =>
  services.filter(service => service.activo !== false);

export const canReceiveBookings = (profile: BookableProfile | null | undefined): boolean =>
  Boolean(profile?.id && profile.lugarTrabajo && activeServices(profile.servicios).length);
