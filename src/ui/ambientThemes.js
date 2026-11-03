/**
 * Route → ambient atmosphere. Colours stay in ZenTime's navy/purple family:
 * purple primary, blue secondary — low opacity only. Green is reserved for success UI.
 */

export const AMBIENT_THEME_KEYS = Object.freeze([
  'login',
  'home',
  'tasks',
  'timetable',
  'pomodoro',
  'plan',
  'stats',
  'review',
  'settings',
  'search',
  'connections',
  'default',
]);

/** @typedef {{ a: string, b: string, c: string, veil: string }} AmbientSwatch */

/** @type {Record<string, AmbientSwatch>} */
export const AMBIENT_THEMES = Object.freeze({
  login: {
    a: 'rgba(124, 58, 237, 0.2)',
    b: 'rgba(59, 130, 246, 0.1)',
    c: 'rgba(139, 92, 246, 0.05)',
    veil: 'rgba(11, 16, 32, 0.18)',
  },
  home: {
    a: 'rgba(124, 58, 237, 0.13)',
    b: 'rgba(59, 130, 246, 0.07)',
    c: 'rgba(139, 92, 246, 0.04)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  tasks: {
    a: 'rgba(109, 40, 217, 0.14)',
    b: 'rgba(100, 116, 139, 0.1)',
    c: 'rgba(124, 58, 237, 0.06)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  timetable: {
    a: 'rgba(59, 130, 246, 0.14)',
    b: 'rgba(124, 58, 237, 0.1)',
    c: 'rgba(139, 92, 246, 0.05)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  pomodoro: {
    a: 'rgba(124, 58, 237, 0.18)',
    b: 'rgba(15, 23, 42, 0.2)',
    c: 'rgba(59, 130, 246, 0.06)',
    veil: 'rgba(8, 12, 24, 0.22)',
  },
  plan: {
    a: 'rgba(124, 58, 237, 0.12)',
    b: 'rgba(249, 115, 22, 0.06)',
    c: 'rgba(59, 130, 246, 0.05)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  stats: {
    a: 'rgba(59, 130, 246, 0.12)',
    b: 'rgba(124, 58, 237, 0.08)',
    c: 'rgba(100, 116, 139, 0.08)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  review: {
    a: 'rgba(249, 115, 22, 0.1)',
    b: 'rgba(124, 58, 237, 0.08)',
    c: 'rgba(59, 130, 246, 0.05)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  settings: {
    a: 'rgba(100, 116, 139, 0.12)',
    b: 'rgba(124, 58, 237, 0.07)',
    c: 'rgba(59, 130, 246, 0.04)',
    veil: 'rgba(11, 16, 32, 0.16)',
  },
  search: {
    a: 'rgba(124, 58, 237, 0.1)',
    b: 'rgba(59, 130, 246, 0.08)',
    c: 'rgba(100, 116, 139, 0.06)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  connections: {
    a: 'rgba(59, 130, 246, 0.12)',
    b: 'rgba(109, 40, 217, 0.08)',
    c: 'rgba(100, 116, 139, 0.06)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
  default: {
    a: 'rgba(124, 58, 237, 0.12)',
    b: 'rgba(59, 130, 246, 0.07)',
    c: 'rgba(139, 92, 246, 0.04)',
    veil: 'rgba(11, 16, 32, 0.14)',
  },
});

/** Light-mode swatches — softer so text contrast stays strong on pale canvas. */
export const AMBIENT_THEMES_LIGHT = Object.freeze({
  login: {
    a: 'rgba(124, 58, 237, 0.14)',
    b: 'rgba(59, 130, 246, 0.08)',
    c: 'rgba(234, 88, 12, 0.05)',
    veil: 'rgba(245, 247, 251, 0.35)',
  },
  home: {
    a: 'rgba(124, 58, 237, 0.12)',
    b: 'rgba(59, 130, 246, 0.07)',
    c: 'rgba(234, 88, 12, 0.04)',
    veil: 'rgba(245, 247, 251, 0.28)',
  },
  tasks: {
    a: 'rgba(124, 58, 237, 0.1)',
    b: 'rgba(100, 116, 139, 0.08)',
    c: 'rgba(139, 92, 246, 0.05)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  timetable: {
    a: 'rgba(59, 130, 246, 0.1)',
    b: 'rgba(124, 58, 237, 0.08)',
    c: 'rgba(109, 40, 217, 0.05)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  pomodoro: {
    a: 'rgba(124, 58, 237, 0.14)',
    b: 'rgba(15, 23, 42, 0.06)',
    c: 'rgba(59, 130, 246, 0.06)',
    veil: 'rgba(245, 247, 251, 0.32)',
  },
  plan: {
    a: 'rgba(124, 58, 237, 0.1)',
    b: 'rgba(234, 88, 12, 0.06)',
    c: 'rgba(59, 130, 246, 0.04)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  stats: {
    a: 'rgba(59, 130, 246, 0.1)',
    b: 'rgba(124, 58, 237, 0.07)',
    c: 'rgba(100, 116, 139, 0.06)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  review: {
    a: 'rgba(234, 88, 12, 0.08)',
    b: 'rgba(124, 58, 237, 0.07)',
    c: 'rgba(59, 130, 246, 0.04)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  settings: {
    a: 'rgba(100, 116, 139, 0.1)',
    b: 'rgba(124, 58, 237, 0.06)',
    c: 'rgba(59, 130, 246, 0.04)',
    veil: 'rgba(245, 247, 251, 0.32)',
  },
  search: {
    a: 'rgba(124, 58, 237, 0.09)',
    b: 'rgba(59, 130, 246, 0.07)',
    c: 'rgba(100, 116, 139, 0.05)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  connections: {
    a: 'rgba(59, 130, 246, 0.1)',
    b: 'rgba(124, 58, 237, 0.07)',
    c: 'rgba(100, 116, 139, 0.05)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
  default: {
    a: 'rgba(124, 58, 237, 0.1)',
    b: 'rgba(59, 130, 246, 0.06)',
    c: 'rgba(234, 88, 12, 0.04)',
    veil: 'rgba(245, 247, 251, 0.3)',
  },
});

/**
 * Home in-page phases — mix nudges orb/wash depth as sections enter view.
 * Higher mix → deeper far wash + phase-linked parallax.
 */
export const AMBIENT_PHASES = Object.freeze({
  welcome: { mix: 0 },
  forecast: { mix: 0.42 },
  empty: { mix: 0.28 },
  discover: { mix: 0.72 },
  default: { mix: 0 },
});

export function normalizeAmbientPath(pathname = '/') {
  const trimmed = String(pathname || '/').replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function resolveAmbientThemeKey(pathname = '/') {
  const path = normalizeAmbientPath(pathname);
  if (path === '/') return 'home';
  if (path.startsWith('/tasks')) return 'tasks';
  if (path.startsWith('/timetable')) return 'timetable';
  if (path.startsWith('/pomodoro')) return 'pomodoro';
  if (path.startsWith('/plan')) return 'plan';
  if (path.startsWith('/stats')) return 'stats';
  if (path.startsWith('/review')) return 'review';
  if (path.startsWith('/settings')) return 'settings';
  if (path.startsWith('/search')) return 'search';
  if (path.startsWith('/connections')) return 'connections';
  return 'default';
}

export function getAmbientSwatch(themeKey, { light = false } = {}) {
  const table = light ? AMBIENT_THEMES_LIGHT : AMBIENT_THEMES;
  return table[themeKey] || table.default;
}
