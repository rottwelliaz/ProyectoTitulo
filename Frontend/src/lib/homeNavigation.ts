import { roleStart } from './access';
import { getSession, type SessionUser } from './session';

type HomeUser = Pick<SessionUser, 'rol'> & { aprobado?: boolean };

/** Share the sign-in default while preserving guests' public anchors. */
export function homeDestination(user: HomeUser | null, publicHome = '/home'): string {
  return user ? roleStart(user.rol, user.aprobado !== false) : publicHome;
}

export function initializeHomeNavigation() {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-session-home]'));
  if (!links.length) return;
  let ready = false;
  let token: string | null = null;
  try { token = localStorage.getItem('token'); } catch {}
  // Reuse the session check shared by the navigation and private-page gate.
  const session = (token ? getSession() : Promise.resolve(null)).then(user => {
    links.forEach(link => {
      link.href = homeDestination(user, link.getAttribute('href') || '/home');
    });
    ready = true;
  });
  // The existing session navigation displays validation errors and retry controls.
  void session.catch(() => {});

  document.addEventListener('click', event => {
    if (ready || event.defaultPrevented || !(event.target instanceof Element)
      || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest<HTMLAnchorElement>('a[data-session-home]');
    if (!link) return;
    event.preventDefault();
    // A click during validation must also use the verified role, not cached user data.
    void session.then(() => link.click()).catch(() => {});
  });
}
