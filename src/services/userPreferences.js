const STORAGE_KEY = 'zentime_user_preferences';

export const defaultLocalePreferences = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  timeFormat: '12h',
  dateFormat: 'MMM d, yyyy',
  locale: typeof navigator !== 'undefined' ? navigator.language : 'en-US',
};

export const loadLocalePreferences = () => {
  if (typeof window === 'undefined') return { ...defaultLocalePreferences };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaultLocalePreferences };
    const parsed = JSON.parse(raw);
    return { ...defaultLocalePreferences, ...parsed.locale };
  } catch {
    return { ...defaultLocalePreferences };
  }
};

export const saveLocalePreferences = (localePrefs) => {
  if (typeof window === 'undefined') return;
  try {
    const existing = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...existing, locale: localePrefs })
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
