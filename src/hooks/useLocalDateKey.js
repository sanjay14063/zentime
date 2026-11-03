import { useEffect, useState } from 'react';
import { msUntilNextLocalMidnight, toLocalDateKey } from '../execution/utils/dates.js';

export const LOCAL_DATE_CHANGED_EVENT = 'zentime:local-date-changed';

function readLocalDateKey(now = new Date()) {
  return toLocalDateKey(now);
}

function emitDateChange(dateKey) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LOCAL_DATE_CHANGED_EVENT, { detail: { dateKey } }));
}

/**
 * Local calendar day that updates at midnight and when the tab becomes visible.
 * @returns {string} YYYY-MM-DD
 */
export function useLocalDateKey() {
  const [dateKey, setDateKey] = useState(() => readLocalDateKey());

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    let timeoutId;

    const apply = (next) => {
      setDateKey((prev) => {
        if (prev === next) return prev;
        emitDateChange(next);
        return next;
      });
    };

    const refresh = () => apply(readLocalDateKey());

    const scheduleMidnight = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        refresh();
        scheduleMidnight();
      }, msUntilNextLocalMidnight());
    };

    scheduleMidnight();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);

    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return dateKey;
}
