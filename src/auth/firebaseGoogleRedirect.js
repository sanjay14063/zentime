import { getRedirectResult } from 'firebase/auth';
import { auth, authPersistenceReady } from '../firebase/config';

export const PENDING_GOOGLE_CALENDAR_REDIRECT_KEY = 'zentime.pendingGoogleCalendarRedirect';
export const GOOGLE_CALENDAR_NEEDS_SYNC_KEY = 'zentime.googleCalendarNeedsSync';
export const PENDING_GOOGLE_CALENDAR_REDIRECT_TTL_MS = 15 * 60 * 1000;

let redirectResultPromise = null;
let calendarRedirectProcessPromise = null;

function storage() {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function markPendingGoogleCalendarRedirect(uid) {
  const store = storage();
  if (!store || !uid) return;
  store.setItem(PENDING_GOOGLE_CALENDAR_REDIRECT_KEY, JSON.stringify({
    uid: String(uid),
    createdAt: Date.now(),
  }));
}

export function readPendingGoogleCalendarRedirect({ now = Date.now() } = {}) {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PENDING_GOOGLE_CALENDAR_REDIRECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const uid = String(parsed?.uid || '');
    const createdAt = Number(parsed?.createdAt || 0);
    if (!uid || !Number.isFinite(createdAt)) {
      clearPendingGoogleCalendarRedirect();
      return null;
    }
    if (now - createdAt > PENDING_GOOGLE_CALENDAR_REDIRECT_TTL_MS) {
      clearPendingGoogleCalendarRedirect();
      return null;
    }
    return { uid, createdAt };
  } catch {
    clearPendingGoogleCalendarRedirect();
    return null;
  }
}

export function clearPendingGoogleCalendarRedirect() {
  storage()?.removeItem(PENDING_GOOGLE_CALENDAR_REDIRECT_KEY);
}

export function markGoogleCalendarNeedsSync(uid) {
  const store = storage();
  if (!store || !uid) return;
  store.setItem(`${GOOGLE_CALENDAR_NEEDS_SYNC_KEY}.${uid}`, '1');
}

export function peekGoogleCalendarNeedsSync(uid) {
  const store = storage();
  if (!store || !uid) return false;
  return store.getItem(`${GOOGLE_CALENDAR_NEEDS_SYNC_KEY}.${uid}`) === '1';
}

export function consumeGoogleCalendarNeedsSync(uid) {
  const store = storage();
  if (!store || !uid) return false;
  const key = `${GOOGLE_CALENDAR_NEEDS_SYNC_KEY}.${uid}`;
  const pending = store.getItem(key) === '1';
  store.removeItem(key);
  return pending;
}

export function getFirebaseRedirectResultOnce(authInstance = auth) {
  if (!redirectResultPromise) {
    redirectResultPromise = Promise.resolve(authPersistenceReady)
      .then(() => getRedirectResult(authInstance));
  }
  return redirectResultPromise;
}

/**
 * Single startup path: consume Firebase redirect result once, then finish
 * Calendar token capture if this redirect was started for Calendar.
 *
 * @param {(result: import('firebase/auth').UserCredential | null) => Promise<unknown>} completeCalendarRedirect
 */
export function processFirebaseGoogleRedirectOnce(completeCalendarRedirect, authInstance = auth) {
  if (!calendarRedirectProcessPromise) {
    calendarRedirectProcessPromise = getFirebaseRedirectResultOnce(authInstance)
      .then((result) => completeCalendarRedirect(result))
      .catch((error) => {
        clearPendingGoogleCalendarRedirect();
        throw error;
      });
  }
  return calendarRedirectProcessPromise;
}

export function resetFirebaseGoogleRedirectForTests() {
  redirectResultPromise = null;
  calendarRedirectProcessPromise = null;
  clearPendingGoogleCalendarRedirect();
}
