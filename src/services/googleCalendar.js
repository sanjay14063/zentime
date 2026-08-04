import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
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

const GOOGLE_CALENDAR_SOURCE = 'google_calendar';
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const TOKEN_TTL_MS = 50 * 60 * 1000;
const TOKEN_REFRESH_WINDOW_MS = 90 * 1000;

const getMinutesFromDate = (date) => date.getHours() * 60 + date.getMinutes();

const sanitizeId = (value) => value.replace(/[^a-zA-Z0-9_-]/g, '_');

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

const getCachedAccessToken = (userId) => readStoredToken(userId)?.accessToken || null;

const requestCalendarAccessToken = async ({ forceConsent = false } = {}) => {
  await authPersistenceReady;
  const provider = createGoogleCalendarProvider({ forceConsent });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new Error('Google Calendar access token not returned. Please try again.');
  }

  writeStoredToken(result.user.uid, accessToken);
  return { accessToken, user: result.user };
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

export const connectAndSyncGoogleCalendar = async (user) => {
  if (!user) {
    throw new Error('You need to be signed in before connecting Google Calendar.');
  }

  const { accessToken, user: connectedUser } = await requestCalendarAccessToken({ forceConsent: true });

  const primaryCalendar = await fetchJson(`${CALENDAR_API_BASE}/users/me/calendarList/primary`, accessToken);
  const syncResult = await syncPrimaryGoogleCalendar({
    userId: connectedUser.uid,
    accessToken,
    calendarId: primaryCalendar.id,
  });

  await setDoc(doc(db, 'calendar_connections', connectedUser.uid), {
    userId: connectedUser.uid,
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

  return {
    ...syncResult,
    primaryCalendar,
  };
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
  if (!userId || !accessToken) {
    throw new Error('Missing Google Calendar sync credentials.');
  }

  const timeMin = formatISO(startOfDay(subDays(new Date(), daysBefore)));
  const timeMax = formatISO(startOfDay(addDays(new Date(), daysAfter)));
  const url = `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;
  const payload = await fetchJson(url, accessToken);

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

  const storedEvents = (payload.items || [])
    .map((event) => toStoredCalendarEvent(event, userId, calendarId))
    .filter(Boolean);

  await Promise.all(
    storedEvents.map((event) => {
      const eventDocId = `${sanitizeId(calendarId)}__${sanitizeId(event.externalEventId)}`;
      return setDoc(doc(db, 'google_calendar_events', eventDocId), event);
    })
  );

  await setDoc(doc(db, 'calendar_connections', userId), {
    userId,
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

export const disconnectGoogleCalendar = async (userId) => {
  if (!userId) {
    throw new Error('Missing user id for Google Calendar disconnect.');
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
};
