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
import { InteractionRequiredAuthError } from '@azure/msal-browser';
import { auth, db } from '../firebase/config';
import {
  consumeMicrosoftRedirectResult,
  getMsalClientId,
  getMsalInstance,
  initializeMsal,
  MICROSOFT_GRAPH_SCOPES,
} from '../auth/msalConfig';
import { clearProviderScheduleConflicts } from './scheduleConflicts';
import { trackCalendarConnected } from './analytics';

export const MICROSOFT_CALENDAR_SOURCE = 'microsoft_calendar';
export { MICROSOFT_GRAPH_SCOPES };

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const ACCOUNT_LINK_BASE = 'zentime.microsoftAccount';
const PENDING_SYNC_KEY = 'zentime.microsoftPendingSync';

const sanitizeId = (value) => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_');

export const microsoftCalendarEventDocId = (userId, calendarId, externalEventId) => (
  `${sanitizeId(userId)}__${sanitizeId(calendarId)}__${sanitizeId(externalEventId)}`
);

const accountLinkKey = (userId) => `${ACCOUNT_LINK_BASE}.${userId}`;

const getMinutesFromDate = (date) => date.getHours() * 60 + date.getMinutes();

export function parseMicrosoftGraphDateTime(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const raw = value.dateTime;
  if (!raw) return null;
  const timeZone = String(value.timeZone || '');
  const text = String(raw);
  if (/Z|[+-]\d{2}:\d{2}$/.test(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (timeZone === 'UTC' || timeZone === 'Etc/GMT') {
    const parsed = new Date(`${text}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function toStoredMicrosoftCalendarEvent(event, userId, calendarId) {
  if (!event || event.isAllDay) return null;
  const start = parseMicrosoftGraphDateTime(event.start);
  const end = parseMicrosoftGraphDateTime(event.end);
  if (!start || !end) return null;

  const externalEventId = String(event.id || '');
  if (!externalEventId) return null;

  return {
    userId,
    sourceType: MICROSOFT_CALENDAR_SOURCE,
    provider: 'microsoft',
    calendarId,
    externalEventId,
    microsoftEventId: externalEventId,
    title: event.subject || 'Untitled event',
    description: event.bodyPreview || '',
    location: event.location?.displayName || '',
    status: event.showAs || 'busy',
    htmlLink: event.webLink || '',
    start: start.toISOString(),
    end: end.toISOString(),
    eventDate: start.toISOString().split('T')[0],
    day: start.getDay(),
    startMinutes: getMinutesFromDate(start),
    endMinutes: getMinutesFromDate(end),
    color: '#0078d4',
    category: 'calendar',
    readOnly: true,
    syncedAt: new Date().toISOString(),
  };
}

export function markPendingMicrosoftSync(uid) {
  if (typeof window === 'undefined' || !uid) return;
  window.sessionStorage.setItem(PENDING_SYNC_KEY, String(uid));
}

export function consumePendingMicrosoftSync() {
  if (typeof window === 'undefined') return null;
  const value = window.sessionStorage.getItem(PENDING_SYNC_KEY);
  if (value) window.sessionStorage.removeItem(PENDING_SYNC_KEY);
  return value;
}

export function peekPendingMicrosoftSync() {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage.getItem(PENDING_SYNC_KEY);
}

export function writeMicrosoftAccountLink(userId, account) {
  if (!userId || !account || typeof window === 'undefined') return;
  window.localStorage.setItem(accountLinkKey(userId), JSON.stringify({
    homeAccountId: account.homeAccountId,
    username: account.username || '',
    linkedAt: new Date().toISOString(),
  }));
}

export function readMicrosoftAccountLink(userId) {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(accountLinkKey(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function clearMsalAccounts() {
  if (typeof window === 'undefined' || !getMsalClientId()) return;
  try {
    const pca = getMsalInstance();
    await initializeMsal();
    pca.getAllAccounts().forEach((account) => {
      pca.removeAccount(account);
    });
  } catch {
    // MSAL may be unconfigured in tests or before the client ID exists.
  }
}

/**
 * Clears the local Microsoft calendar association for a Firebase UID.
 * Does not change the Firebase Auth session.
 */
export async function clearMicrosoftCalendarAssociation(userId) {
  if (typeof window !== 'undefined') {
    if (userId) window.localStorage.removeItem(accountLinkKey(userId));
    window.sessionStorage.removeItem(PENDING_SYNC_KEY);
  }
  await clearMsalAccounts();
}

export async function completeMicrosoftRedirect() {
  const result = await initializeMsal();
  const redirect = result ?? consumeMicrosoftRedirectResult();
  if (redirect?.account) {
    const uid = auth.currentUser?.uid
      || (typeof redirect.state === 'string' && redirect.state ? redirect.state : null);
    if (uid && uid !== 'after-signin') {
      writeMicrosoftAccountLink(uid, redirect.account);
      markPendingMicrosoftSync(uid);
    } else {
      markPendingMicrosoftSync('after-signin');
    }
  }
  return redirect;
}

function graphUrl(path, params = {}) {
  const url = new URL(`${GRAPH_BASE}${path}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== '') url.searchParams.set(key, String(value));
  });
  return url.toString();
}

export async function graphGet(url, accessToken) {
  const method = 'GET';
  if (method !== 'GET') {
    throw new Error('Microsoft Graph is read-only in ZenTime.');
  }

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Prefer: 'outlook.timezone="UTC"',
    },
  });

  if (!response.ok) {
    const text = await response.text();
    const error = new Error(text || `Microsoft Graph request failed with ${response.status}`);
    error.status = response.status;
    throw error;
  }

  return response.json();
}

async function graphGetAllPages(url, accessToken) {
  const items = [];
  let next = url;
  while (next) {
    const payload = await graphGet(next, accessToken);
    items.push(...(payload.value || []));
    next = payload['@odata.nextLink'] || null;
  }
  return items;
}

function accountForUser(pca, userId) {
  const accounts = pca.getAllAccounts();
  if (accounts.length === 0) return null;
  const linked = readMicrosoftAccountLink(userId);
  if (linked?.homeAccountId) {
    return accounts.find((account) => account.homeAccountId === linked.homeAccountId) || accounts[0];
  }
  return accounts[0];
}

async function acquireGraphToken(userId) {
  const pca = getMsalInstance();
  await initializeMsal();
  const account = accountForUser(pca, userId);
  if (!account) return { account: null, accessToken: null };

  const request = {
    account,
    scopes: [...MICROSOFT_GRAPH_SCOPES],
  };

  try {
    const result = await pca.acquireTokenSilent(request);
    return { account: result.account || account, accessToken: result.accessToken };
  } catch (error) {
    if (error instanceof InteractionRequiredAuthError) {
      return { account, accessToken: null, interactionRequired: true };
    }
    throw error;
  }
}

export async function connectAndSyncMicrosoftCalendar(user) {
  if (!user?.uid) {
    throw new Error('You need to be signed in before connecting Outlook Calendar.');
  }
  if (!getMsalClientId()) {
    throw new Error('Outlook Calendar is not configured. Set VITE_MSAL_CLIENT_ID.');
  }

  const pca = getMsalInstance();
  await initializeMsal();
  const token = await acquireGraphToken(user.uid);
  if (!token.accessToken) {
    markPendingMicrosoftSync(user.uid);
    await pca.loginRedirect({
      scopes: [...MICROSOFT_GRAPH_SCOPES],
      prompt: 'select_account',
      state: user.uid,
    });
    return { redirected: true };
  }

  writeMicrosoftAccountLink(user.uid, token.account);
  const result = await syncMicrosoftCalendarEvents({
    userId: user.uid,
    accessToken: token.accessToken,
  });
  trackCalendarConnected({ provider: 'microsoft' });
  return result;
}

export async function refreshMicrosoftCalendar(user) {
  if (!user?.uid) {
    throw new Error('You need to be signed in before refreshing Outlook Calendar.');
  }

  const token = await acquireGraphToken(user.uid);
  if (!token.accessToken) {
    const error = new Error('Outlook Calendar needs reconnecting. Connect Outlook again to refresh.');
    error.code = 'calendar/reconnect-required';
    await setDoc(doc(db, 'microsoft_calendar_connections', user.uid), {
      userId: user.uid,
      provider: MICROSOFT_CALENDAR_SOURCE,
      status: 'needs_reconnect',
      reconnectRequiredAt: new Date().toISOString(),
      readOnly: true,
    }, { merge: true });
    throw error;
  }

  try {
    return await syncMicrosoftCalendarEvents({
      userId: user.uid,
      accessToken: token.accessToken,
    });
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      await setDoc(doc(db, 'microsoft_calendar_connections', user.uid), {
        userId: user.uid,
        provider: MICROSOFT_CALENDAR_SOURCE,
        status: 'needs_reconnect',
        reconnectRequiredAt: new Date().toISOString(),
        readOnly: true,
      }, { merge: true });
      const reconnectError = new Error('Outlook Calendar session expired. Please reconnect.');
      reconnectError.code = 'calendar/reconnect-required';
      throw reconnectError;
    }
    throw error;
  }
}

export async function maybeSyncPendingMicrosoftCalendar(user) {
  if (!user?.uid) return null;
  const pending = peekPendingMicrosoftSync();
  if (!pending) return null;
  if (pending !== user.uid && pending !== 'after-signin') return null;
  consumePendingMicrosoftSync();
  const result = await refreshMicrosoftCalendar(user);
  trackCalendarConnected({ provider: 'microsoft' });
  return result;
}

export async function syncMicrosoftCalendarEvents({
  userId,
  accessToken,
  daysBefore = 7,
  daysAfter = 28,
}) {
  const ownerId = auth.currentUser?.uid;
  if (!ownerId || !accessToken) {
    throw new Error('Missing Microsoft Calendar sync credentials.');
  }
  if (userId && userId !== ownerId) {
    throw new Error('The Outlook connection must belong to the signed-in ZenTime account.');
  }

  const profile = await graphGet(`${GRAPH_BASE}/me?$select=id,displayName,userPrincipalName,mail`, accessToken);
  const calendar = await graphGet(`${GRAPH_BASE}/me/calendar?$select=id,name`, accessToken);
  const calendarId = calendar.id || 'calendar';

  const startDateTime = formatISO(startOfDay(subDays(new Date(), daysBefore)));
  const endDateTime = formatISO(startOfDay(addDays(new Date(), daysAfter)));
  const viewUrl = graphUrl('/me/calendar/calendarView', {
    startDateTime,
    endDateTime,
    $select: 'id,subject,bodyPreview,location,start,end,isAllDay,webLink,showAs',
    $top: '100',
  });

  const events = await graphGetAllPages(viewUrl, accessToken);

  const existingQuery = query(
    collection(db, 'microsoft_calendar_events'),
    where('userId', '==', ownerId)
  );
  const existingDocs = await getDocs(existingQuery);
  await Promise.all(
    existingDocs.docs
      .filter((snapshot) => snapshot.data().sourceType === MICROSOFT_CALENDAR_SOURCE)
      .map((snapshot) => deleteDoc(snapshot.ref))
  );

  const storedEvents = events
    .map((event) => toStoredMicrosoftCalendarEvent(event, ownerId, calendarId))
    .filter(Boolean);

  await Promise.all(
    storedEvents.map((event) => {
      const eventDocId = microsoftCalendarEventDocId(ownerId, calendarId, event.externalEventId);
      return setDoc(doc(db, 'microsoft_calendar_events', eventDocId), event);
    })
  );

  await setDoc(doc(db, 'microsoft_calendar_connections', ownerId), {
    userId: ownerId,
    provider: MICROSOFT_CALENDAR_SOURCE,
    status: 'connected',
    readOnly: true,
    scope: MICROSOFT_GRAPH_SCOPES.join(' '),
    microsoftAccountId: profile.id || null,
    microsoftUsername: profile.userPrincipalName || profile.mail || null,
    microsoftDisplayName: profile.displayName || null,
    primaryCalendarId: calendarId,
    primaryCalendarSummary: calendar.name || 'Calendar',
    lastConnectedAt: new Date().toISOString(),
    lastSyncedAt: new Date().toISOString(),
    syncedEventCount: storedEvents.length,
  }, { merge: true });

  writeMicrosoftAccountLink(ownerId, {
    homeAccountId: readMicrosoftAccountLink(ownerId)?.homeAccountId || profile.id,
    username: profile.userPrincipalName || profile.mail || '',
  });

  return {
    importedCount: storedEvents.length,
    skippedCount: events.length - storedEvents.length,
  };
}

export async function disconnectMicrosoftCalendar() {
  const userId = auth.currentUser?.uid;
  if (!userId) {
    throw new Error('You need to be signed in before disconnecting Outlook Calendar.');
  }

  const existingQuery = query(
    collection(db, 'microsoft_calendar_events'),
    where('userId', '==', userId)
  );
  const existingDocs = await getDocs(existingQuery);
  await Promise.all(
    existingDocs.docs
      .filter((snapshot) => snapshot.data().sourceType === MICROSOFT_CALENDAR_SOURCE)
      .map((snapshot) => deleteDoc(snapshot.ref))
  );

  await setDoc(doc(db, 'microsoft_calendar_connections', userId), {
    userId,
    provider: MICROSOFT_CALENDAR_SOURCE,
    status: 'disconnected',
    readOnly: true,
    primaryCalendarId: null,
    syncedEventCount: 0,
    disconnectedAt: new Date().toISOString(),
  }, { merge: true });

  await clearMicrosoftCalendarAssociation(userId);
  await clearProviderScheduleConflicts(userId, 'microsoft');
}
