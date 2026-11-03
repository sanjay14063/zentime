import { GoogleAuthProvider, reauthenticateWithPopup, reauthenticateWithRedirect } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { addDays, formatISO, startOfDay, subDays } from 'date-fns';
import { auth, authPersistenceReady, db, createGoogleCalendarProvider } from '../firebase/config';
import { clearProviderScheduleConflicts } from './scheduleConflicts';
import { shouldUseRedirectOAuth } from '../auth/oauthEnvironment';
import { trackCalendarConnected } from './analytics';
import {
  clearPendingGoogleCalendarRedirect,
  consumeGoogleCalendarNeedsSync,
  markGoogleCalendarNeedsSync,
  markPendingGoogleCalendarRedirect,
  peekGoogleCalendarNeedsSync,
  readPendingGoogleCalendarRedirect,
} from '../auth/firebaseGoogleRedirect';

const GOOGLE_CALENDAR_SOURCE = 'google_calendar';
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const TOKEN_TTL_MS = 50 * 60 * 1000;
const TOKEN_REFRESH_WINDOW_MS = 90 * 1000;
export const CALENDAR_ACCOUNT_MISMATCH_MESSAGE =
  'The Google account used for Calendar must match the currently signed-in ZenTime account.';

const getMinutesFromDate = (date) => date.getHours() * 60 + date.getMinutes();

const sanitizeId = (value) => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_');

export const googleCalendarEventDocId = (userId, calendarId, externalEventId) => (
  `${sanitizeId(userId)}__${sanitizeId(calendarId)}__${sanitizeId(externalEventId)}`
);

const tokenStorageKey = (userId) => `zentime.googleCalendarToken.${userId}`;

const readStoredToken = (userId) => {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(tokenStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.accessToken || Number(parsed.expiresAt || 0) <= Date.now() + TOKEN_REFRESH_WINDOW_MS) {
      window.localStorage.removeItem(tokenStorageKey(userId));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const writeStoredToken = (userId, accessToken) => {
  if (!userId || !accessToken || typeof window === 'undefined') return null;
  const token = {
    accessToken,
    expiresAt: Date.now() + TOKEN_TTL_MS,
    storedAt: Date.now(),
  };
  window.localStorage.setItem(tokenStorageKey(userId), JSON.stringify(token));
  return token;
};

const clearStoredToken = (userId) => {
  if (!userId || typeof window === 'undefined') return;
  window.localStorage.removeItem(tokenStorageKey(userId));
};

/** Clears the current user's Calendar OAuth token. Safe to call from logout. */
export const clearGoogleCalendarAccessToken = (userId) => {
  clearStoredToken(userId);
};

const getCachedAccessToken = (userId) => readStoredToken(userId)?.accessToken || null;

export const assertCalendarPopupMatchesUser = (expectedUid, resultUid) => {
  const expected = String(expectedUid || '');
  const result = String(resultUid || '');
  if (!expected || !result || expected !== result) {
    const error = new Error(CALENDAR_ACCOUNT_MISMATCH_MESSAGE);
    error.code = 'calendar/account-mismatch';
    throw error;
  }
};

const calendarAccountMismatchError = () => {
  const error = new Error(CALENDAR_ACCOUNT_MISMATCH_MESSAGE);
  error.code = 'calendar/account-mismatch';
  return error;
};

/**
 * Obtains a Google Calendar access token for the already signed-in Firebase user.
 * Desktop browsers use reauthenticateWithPopup. Standalone/iOS PWAs use
 * reauthenticateWithRedirect so a different Google account still cannot replace
 * the ZenTime Auth session (Firebase raises auth/user-mismatch instead).
 */
export const requestCalendarAccessToken = async ({ expectedUser, forceConsent = false } = {}) => {
  await authPersistenceReady;

  const expectedUid = expectedUser?.uid || auth.currentUser?.uid;
  if (!expectedUid || !auth.currentUser) {
    throw new Error('You need to be signed in before connecting Google Calendar.');
  }

  if (auth.currentUser.uid !== expectedUid) {
    throw calendarAccountMismatchError();
  }

  const provider = createGoogleCalendarProvider({ forceConsent });

  if (shouldUseRedirectOAuth()) {
    markPendingGoogleCalendarRedirect(expectedUid);
    try {
      await reauthenticateWithRedirect(auth.currentUser, provider);
    } catch (error) {
      clearPendingGoogleCalendarRedirect();
      if (error?.code === 'auth/user-mismatch' || error?.code === 'calendar/account-mismatch') {
        throw calendarAccountMismatchError();
      }
      throw error;
    }
    return { redirected: true };
  }

  let result;
  try {
    result = await reauthenticateWithPopup(auth.currentUser, provider);
  } catch (error) {
    if (error?.code === 'auth/user-mismatch' || error?.code === 'calendar/account-mismatch') {
      throw calendarAccountMismatchError();
    }
    throw error;
  }

  return storeCalendarCredentialFromResult(result, expectedUid);
};

const storeCalendarCredentialFromResult = (result, expectedUid) => {
  assertCalendarPopupMatchesUser(expectedUid, result.user?.uid);

  if (auth.currentUser?.uid && auth.currentUser.uid !== expectedUid) {
    throw calendarAccountMismatchError();
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new Error('Google Calendar access token not returned. Please try again.');
  }

  writeStoredToken(expectedUid, accessToken);
  return { accessToken, user: result.user };
};

/**
 * Apply a Firebase redirect result only when Calendar pending state is set.
 * Sign-in redirects have no pending flag and are ignored here.
 *
 * @param {import('firebase/auth').UserCredential | null} redirectResult
 */
export async function completePendingGoogleCalendarRedirect(redirectResult) {
  const pending = readPendingGoogleCalendarRedirect();
  if (!pending) {
    return { handled: false };
  }

  try {
    if (!redirectResult) {
      clearPendingGoogleCalendarRedirect();
      return { handled: true, cancelled: true };
    }

    if (redirectResult.user?.uid && pending.uid !== redirectResult.user.uid) {
      throw calendarAccountMismatchError();
    }

    storeCalendarCredentialFromResult(redirectResult, pending.uid);
    clearPendingGoogleCalendarRedirect();
    markGoogleCalendarNeedsSync(pending.uid);
    return { handled: true, uid: pending.uid };
  } catch (error) {
    clearPendingGoogleCalendarRedirect();
    if (error?.code === 'auth/user-mismatch' || error?.code === 'calendar/account-mismatch') {
      throw calendarAccountMismatchError();
    }
    throw error;
  }
}

export const finishGoogleCalendarConnection = async (user, accessToken) => {
  if (!user?.uid || !accessToken) {
    throw new Error('You need to be signed in before connecting Google Calendar.');
  }

  const primaryCalendar = await fetchJson(`${CALENDAR_API_BASE}/users/me/calendarList/primary`, accessToken);
  const syncResult = await syncPrimaryGoogleCalendar({
    userId: user.uid,
    accessToken,
    calendarId: primaryCalendar.id,
  });

  await setDoc(doc(db, 'calendar_connections', user.uid), {
    userId: user.uid,
    provider: GOOGLE_CALENDAR_SOURCE,
    status: 'connected',
    primaryCalendarId: primaryCalendar.id,
    primaryCalendarSummary: primaryCalendar.summary || 'Primary',
    calendarTimeZone: primaryCalendar.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    scope: 'calendar.readonly',
    lastConnectedAt: new Date().toISOString(),
    lastSyncedAt: new Date().toISOString(),
    syncedEventCount: syncResult.importedCount,
  }, { merge: true });

  trackCalendarConnected({ provider: 'google' });

  return {
    ...syncResult,
    primaryCalendar,
  };
};

export const connectAndSyncGoogleCalendar = async (user) => {
  if (!user?.uid) {
    throw new Error('You need to be signed in before connecting Google Calendar.');
  }

  const tokenResult = await requestCalendarAccessToken({
    expectedUser: user,
    forceConsent: true,
  });
  if (tokenResult.redirected) {
    return { redirected: true };
  }

  return finishGoogleCalendarConnection(user, tokenResult.accessToken);
};

const googleCalendarRedirectFinishByUid = new Map();

export const maybeFinishGoogleCalendarRedirect = async (user) => {
  if (!user?.uid) return null;
  const existing = googleCalendarRedirectFinishByUid.get(user.uid);
  if (existing) return existing;

  if (!peekGoogleCalendarNeedsSync(user.uid)) return null;

  const finishPromise = (async () => {
    const accessToken = getCachedAccessToken(user.uid);
    if (!accessToken) {
      consumeGoogleCalendarNeedsSync(user.uid);
      return null;
    }
    const result = await finishGoogleCalendarConnection(user, accessToken);
    consumeGoogleCalendarNeedsSync(user.uid);
    return result;
  })().finally(() => {
    googleCalendarRedirectFinishByUid.delete(user.uid);
  });

  googleCalendarRedirectFinishByUid.set(user.uid, finishPromise);
  return finishPromise;
};

const toStoredCalendarEvent = (event, userId, calendarId) => {
  if (!event.start?.dateTime || !event.end?.dateTime) {
    return null;
  }

  const start = new Date(event.start.dateTime);
  const end = new Date(event.end.dateTime);

  return {
    userId,
    sourceType: GOOGLE_CALENDAR_SOURCE,
    calendarId,
    externalEventId: event.id,
    title: event.summary || 'Untitled event',
    description: event.description || '',
    location: event.location || '',
    status: event.status || 'confirmed',
    htmlLink: event.htmlLink || '',
    start: start.toISOString(),
    end: end.toISOString(),
    eventDate: start.toISOString().split('T')[0],
    day: start.getDay(),
    startMinutes: getMinutesFromDate(start),
    endMinutes: getMinutesFromDate(end),
    color: '#34a853',
    category: 'calendar',
    readOnly: true,
    syncedAt: new Date().toISOString(),
  };
};

const fetchJson = async (url, accessToken) => {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    const error = new Error(text || `Google Calendar request failed with ${response.status}`);
    error.status = response.status;
    throw error;
  }

  return response.json();
};

export const refreshGoogleCalendar = async (user) => {
  if (!user) {
    throw new Error('You need to be signed in before refreshing Google Calendar.');
  }

  const token = getCachedAccessToken(user.uid);
  if (!token) {
    const error = new Error('Calendar needs reconnecting. Connect Google Calendar once, then refresh will run without a popup while the session is valid.');
    error.code = 'calendar/reconnect-required';
    await setDoc(doc(db, 'calendar_connections', user.uid), {
      userId: user.uid,
      provider: GOOGLE_CALENDAR_SOURCE,
      status: 'needs_reconnect',
      reconnectRequiredAt: new Date().toISOString(),
    }, { merge: true });
    throw error;
  }

  const connectionRef = doc(db, 'calendar_connections', user.uid);
  const connectionSnapshot = await getDoc(connectionRef);
  const calendarId = connectionSnapshot.exists()
    ? connectionSnapshot.data().primaryCalendarId || 'primary'
    : 'primary';
  try {
    return await syncPrimaryGoogleCalendar({
      userId: user.uid,
      accessToken: token,
      calendarId,
    });
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      clearStoredToken(user.uid);
      await setDoc(connectionRef, {
        userId: user.uid,
        provider: GOOGLE_CALENDAR_SOURCE,
        status: 'needs_reconnect',
        reconnectRequiredAt: new Date().toISOString(),
      }, { merge: true });
      const reconnectError = new Error('Calendar session expired. Please reconnect Google Calendar.');
      reconnectError.code = 'calendar/reconnect-required';
      throw reconnectError;
    }
    throw error;
  }
};

export const syncPrimaryGoogleCalendar = async ({
  userId,
  accessToken,
  calendarId = 'primary',
  daysBefore = 7,
  daysAfter = 28,
}) => {
  const ownerId = auth.currentUser?.uid;
  if (!ownerId || !accessToken) {
    throw new Error('Missing Google Calendar sync credentials.');
  }
  if (userId && userId !== ownerId) {
    throw calendarAccountMismatchError();
  }

  const timeMin = formatISO(startOfDay(subDays(new Date(), daysBefore)));
  const timeMax = formatISO(startOfDay(addDays(new Date(), daysAfter)));
  const url = `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;
  const payload = await fetchJson(url, accessToken);

  const existingQuery = query(
    collection(db, 'google_calendar_events'),
    where('userId', '==', ownerId)
  );

  const existingDocs = await getDocs(existingQuery);
  await Promise.all(
    existingDocs.docs
      .filter((snapshot) => snapshot.data().sourceType === GOOGLE_CALENDAR_SOURCE)
      .map((snapshot) => deleteDoc(snapshot.ref))
  );

  const storedEvents = (payload.items || [])
    .map((event) => toStoredCalendarEvent(event, ownerId, calendarId))
    .filter(Boolean);

  await Promise.all(
    storedEvents.map((event) => {
      const eventDocId = googleCalendarEventDocId(ownerId, calendarId, event.externalEventId);
      return setDoc(doc(db, 'google_calendar_events', eventDocId), event);
    })
  );

  await setDoc(doc(db, 'calendar_connections', ownerId), {
    userId: ownerId,
    provider: GOOGLE_CALENDAR_SOURCE,
    status: 'connected',
    primaryCalendarId: calendarId,
    lastSyncedAt: new Date().toISOString(),
    syncedEventCount: storedEvents.length,
  }, { merge: true });

  return {
    importedCount: storedEvents.length,
    skippedCount: (payload.items || []).length - storedEvents.length,
  };
};

export const disconnectGoogleCalendar = async () => {
  const userId = auth.currentUser?.uid;
  if (!userId) {
    throw new Error('You need to be signed in before disconnecting Google Calendar.');
  }

  const existingQuery = query(
    collection(db, 'google_calendar_events'),
    where('userId', '==', userId)
  );
  const existingDocs = await getDocs(existingQuery);

  await Promise.all(
    existingDocs.docs
      .filter((snapshot) => snapshot.data().sourceType === GOOGLE_CALENDAR_SOURCE)
      .map((snapshot) => deleteDoc(snapshot.ref))
  );

  await setDoc(doc(db, 'calendar_connections', userId), {
    userId,
    provider: GOOGLE_CALENDAR_SOURCE,
    status: 'disconnected',
    primaryCalendarId: null,
    syncedEventCount: 0,
    disconnectedAt: new Date().toISOString(),
  }, { merge: true });

  clearStoredToken(userId);
  await clearProviderScheduleConflicts(userId, 'google');
};
