import { currentAuthUid, readUserScopedItem, writeUserScopedItem } from './authSession';

const STORAGE_KEY = 'zentime_user_preferences';

export const defaultLocalePreferences = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  timeFormat: '12h',
  dateFormat: 'MMM d, yyyy',
  locale: typeof navigator !== 'undefined' ? navigator.language : 'en-US',
};

export const loadLocalePreferences = () => {
  if (typeof window === 'undefined' || !currentAuthUid()) {
    return { ...defaultLocalePreferences };
  }
  try {
    const raw = readUserScopedItem(STORAGE_KEY);
    if (!raw) return { ...defaultLocalePreferences };
    const parsed = JSON.parse(raw);
    return { ...defaultLocalePreferences, ...parsed.locale };
  } catch {
    return { ...defaultLocalePreferences };
  }
};

export const saveLocalePreferences = (localePrefs) => {
  if (typeof window === 'undefined' || !currentAuthUid()) return;
  try {
    const raw = readUserScopedItem(STORAGE_KEY);
    const existing = raw ? JSON.parse(raw) : {};
    writeUserScopedItem(
      STORAGE_KEY,
      JSON.stringify({ ...existing, locale: localePrefs }),
    );
  } catch {
    // ignore
  }
};

export const defaultUiPreferences = {
  checklistSounds: true,
  tasksNavWidth: 168,
  tasksEditorWidth: 360,
};

export const loadUiPreferences = () => {
  if (typeof window === 'undefined' || !currentAuthUid()) {
    return { ...defaultUiPreferences };
  }
  try {
    const raw = readUserScopedItem(STORAGE_KEY);
    if (!raw) return { ...defaultUiPreferences };
    const parsed = JSON.parse(raw);
    return { ...defaultUiPreferences, ...parsed.ui };
  } catch {
    return { ...defaultUiPreferences };
  }
};

export const saveUiPreferences = (uiPrefs) => {
  if (typeof window === 'undefined' || !currentAuthUid()) return;
  try {
    const raw = readUserScopedItem(STORAGE_KEY);
    const existing = raw ? JSON.parse(raw) : {};
    writeUserScopedItem(
      STORAGE_KEY,
      JSON.stringify({ ...existing, ui: { ...defaultUiPreferences, ...uiPrefs } }),
    );
  } catch {
    // ignore
  }
};

export const formatWithPreferences = (date, prefs = loadLocalePreferences()) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '—';

  const timeOpts = {
    hour: 'numeric',
    minute: '2-digit',
    hour12: prefs.timeFormat === '12h',
    timeZone: prefs.timezone,
  };

  const dateOpts = {
    year: 'numeric',
    month: prefs.dateFormat?.includes('MMM') ? 'short' : 'numeric',
    day: 'numeric',
    timeZone: prefs.timezone,
  };

  return `${d.toLocaleDateString(prefs.locale, dateOpts)} ${d.toLocaleTimeString(prefs.locale, timeOpts)}`;
};
