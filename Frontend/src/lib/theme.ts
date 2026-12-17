export type InterfaceTheme = 'original' | 'light' | 'dark';

export const themeNames: Record<InterfaceTheme, string> = {
  original: 'Original CBC', light: 'Claro', dark: 'Oscuro',
};

export const isTheme = (value: unknown): value is InterfaceTheme =>
  value === 'original' || value === 'light' || value === 'dark';

/** Self-contained so Layout can also run it synchronously before the first paint. */
export function initializeTheme(userId?: number | null): InterfaceTheme {
  const valid = (value: unknown): value is InterfaceTheme =>
    value === 'original' || value === 'light' || value === 'dark';
  let theme: InterfaceTheme = valid(document.documentElement.dataset.theme)
    ? document.documentElement.dataset.theme : 'original';
  try {
    if (userId === undefined) {
      let user;
      try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch {}
      userId = localStorage.getItem('token') && Number.isInteger(user?.id) ? user.id : null;
    }
    const accountKey = userId ? `ui-theme-user:${userId}` : null;
    const legacy = localStorage.getItem('ui-theme');
    // Preserve the old device preference once, without assigning it to future accounts.
    if (!localStorage.getItem('ui-theme-version')) {
      if (accountKey && valid(legacy) && !localStorage.getItem(accountKey)) {
        localStorage.setItem(accountKey, legacy);
      }
      if (!localStorage.getItem('ui-theme-guest')) {
        localStorage.setItem('ui-theme-guest', !accountKey && valid(legacy) ? legacy : 'original');
      }
      localStorage.setItem('ui-theme-version', '1');
    }
    const guest = localStorage.getItem('ui-theme-guest');
    const account = accountKey ? localStorage.getItem(accountKey) : null;
    theme = valid(account) ? account : valid(guest) ? guest : 'original';
    // Keep the existing key as the effective theme for older integrations.
    localStorage.setItem('ui-theme', theme);
  } catch { /* The selector still works when browser storage is unavailable. */ }
  document.documentElement.dataset.theme = theme;
  const colors = { original: '#020b18', light: '#f4f7fb', dark: '#08090c' };
  document.querySelector<HTMLMetaElement>('#theme-color')?.setAttribute('content', colors[theme]);
  return theme;
}

export function currentTheme(): InterfaceTheme {
  const theme = document.documentElement.dataset.theme;
  return isTheme(theme) ? theme : 'original';
}

export function setTheme(theme: InterfaceTheme) {
  if (!isTheme(theme)) return;
  document.documentElement.dataset.theme = theme;
  try {
    let user;
    try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch {}
    const account = localStorage.getItem('token') && Number.isInteger(user?.id);
    localStorage.setItem(account ? `ui-theme-user:${user.id}` : 'ui-theme-guest', theme);
    localStorage.setItem('ui-theme', theme);
  } catch { /* Applying a theme does not depend on persistence being allowed. */ }
  window.dispatchEvent(new Event('ui-theme-change'));
}

export function syncAccountTheme(userId: number | null) {
  const theme = initializeTheme(userId);
  if (userId) {
    try { localStorage.setItem(`ui-theme-user:${userId}`, theme); } catch {}
  }
  window.dispatchEvent(new Event('ui-theme-change'));
}

export function watchTheme() {
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === 'user' || event.key === 'token'
      || event.key === 'ui-theme-guest' || event.key?.startsWith('ui-theme-user:')) {
      initializeTheme();
      window.dispatchEvent(new Event('ui-theme-change'));
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      initializeTheme();
      window.dispatchEvent(new Event('ui-theme-change'));
    }
  });
}
