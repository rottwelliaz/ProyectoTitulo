import { ScheduleError } from './schedule';

// Shared by forward and reverse geocoding in a single backend process.
export function createGeocodingGate(now = Date.now) {
  let busy = false, next = 0;
  return {
    enter() {
      if (busy || now() < next) throw new ScheduleError(429, 'Espera un momento antes de buscar otra dirección.');
      busy = true; next = now() + 1100;
      return () => { busy = false; };
    },
    defer(milliseconds: number) { next = Math.max(next, now() + milliseconds); },
  };
}
export const workplaceGeocodingGate = createGeocodingGate();
