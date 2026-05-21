import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { addDays, formatISO, startOfDay, subDays } from 'date-fns';
import { auth, db, createGoogleCalendarProvider } from '../firebase/config';

const GOOGLE_CALENDAR_SOURCE = 'google_calendar';
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';

const getMinutesFromDate = (date) => date.getHours() * 60 + date.getMinutes();

const sanitizeId = (value) => value.replace(/[^a-zA-Z0-9_-]/g, '_');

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
    throw new Error(text || `Google Calendar request failed with ${response.status}`);
  }

  return response.json();
};

export const connectAndSyncGoogleCalendar = async (user) => {
  if (!user) {
    throw new Error('You need to be signed in before connecting Google Calendar.');
  }

  const provider = createGoogleCalendarProvider();
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new Error('Google Calendar access token not returned. Please try again.');
  }

  const primaryCalendar = await fetchJson(`${CALENDAR_API_BASE}/users/me/calendarList/primary`, accessToken);
  const syncResult = await syncPrimaryGoogleCalendar({
    userId: result.user.uid,
    accessToken,
    calendarId: primaryCalendar.id,
  });

  await setDoc(doc(db, 'calendar_connections', result.user.uid), {
    userId: result.user.uid,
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
};
