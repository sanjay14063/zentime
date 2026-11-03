import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from '../contexts/AuthContext';
import {
  connectAndSyncGoogleCalendar,
  disconnectGoogleCalendar,
  maybeFinishGoogleCalendarRedirect,
  refreshGoogleCalendar,
} from '../services/googleCalendar';
import {
  connectAndSyncMicrosoftCalendar,
  disconnectMicrosoftCalendar,
  maybeSyncPendingMicrosoftCalendar,
  refreshMicrosoftCalendar,
} from '../services/microsoftCalendar';
import {
  CALENDAR_CONNECTION_PROVIDERS,
  canConnectProvider,
} from '../services/calendarConnectionProviders';

const ACTIONS = {
  google: {
    connect: (user) => connectAndSyncGoogleCalendar(user),
    refresh: (user) => refreshGoogleCalendar(user),
    disconnect: () => disconnectGoogleCalendar(),
  },
  microsoft: {
    connect: (user) => connectAndSyncMicrosoftCalendar(user),
    refresh: (user) => refreshMicrosoftCalendar(user),
    disconnect: () => disconnectMicrosoftCalendar(),
  },
};

export function useCalendarConnections() {
  const { user } = useAuth();
  const [google, setGoogle] = useState(null);
  const [microsoft, setMicrosoft] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [messages, setMessages] = useState({});

  useEffect(() => {
    setGoogle(null);
    setMicrosoft(null);
    if (!user?.uid) return undefined;

    const unsubscribers = [
      onSnapshot(doc(db, 'calendar_connections', user.uid), (snapshot) => {
        setGoogle(snapshot.exists() ? snapshot.data() : null);
      }),
      onSnapshot(doc(db, 'microsoft_calendar_connections', user.uid), (snapshot) => {
        setMicrosoft(snapshot.exists() ? snapshot.data() : null);
      }),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [user?.uid]);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    maybeFinishGoogleCalendarRedirect(user)
      .then((result) => {
        if (cancelled || !result || result.redirected) return;
        setMessages((previous) => ({
          ...previous,
          google: {
            type: 'success',
            text: `Google Calendar connected. Imported ${result.importedCount} timed events.`,
          },
        }));
      })
      .catch((error) => {
        if (cancelled) return;
        setMessages((previous) => ({
          ...previous,
          google: {
            type: 'error',
            text: error.message || 'Could not finish connecting Google Calendar.',
          },
        }));
      });
    maybeSyncPendingMicrosoftCalendar(user)
      .then((result) => {
        if (cancelled || !result || result.redirected) return;
        setMessages((previous) => ({
          ...previous,
          microsoft: {
            type: 'success',
            text: `Outlook Calendar connected. Imported ${result.importedCount} timed events.`,
          },
        }));
      })
      .catch((error) => {
        if (cancelled) return;
        setMessages((previous) => ({
          ...previous,
          microsoft: {
            type: 'error',
            text: error.message || 'Could not finish connecting Outlook Calendar.',
          },
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const connectionsById = useMemo(() => ({ google, microsoft }), [google, microsoft]);

  const runAction = useCallback(async (providerId, actionName, successText) => {
    const providerActions = ACTIONS[providerId];
    if (!providerActions || !user) return null;
    setBusyId(`${providerId}:${actionName}`);
    setMessages((previous) => ({ ...previous, [providerId]: null }));
    try {
      const result = await providerActions[actionName](user);
      if (result?.redirected) {
        setMessages((previous) => ({
          ...previous,
          [providerId]: { type: 'info', text: 'Continue in the sign-in window to connect this calendar.' },
        }));
        return result;
      }
      if (successText) {
        const imported = Number.isFinite(result?.importedCount) ? ` Imported ${result.importedCount} timed events.` : '';
        setMessages((previous) => ({
          ...previous,
          [providerId]: { type: 'success', text: `${successText}${imported}` },
        }));
      }
      return result;
    } catch (error) {
      setMessages((previous) => ({
        ...previous,
        [providerId]: { type: 'error', text: error.message || 'Calendar action failed.' },
      }));
      throw error;
    } finally {
      setBusyId(null);
    }
  }, [user]);

  const providers = useMemo(() => CALENDAR_CONNECTION_PROVIDERS.map((provider) => ({
    ...provider,
    connection: connectionsById[provider.id] ?? null,
    canConnect: canConnectProvider(provider, connectionsById),
    message: messages[provider.id] ?? null,
    busy: busyId?.startsWith(`${provider.id}:`) ?? false,
    busyAction: busyId?.startsWith(`${provider.id}:`) ? busyId.split(':')[1] : null,
    connect: () => runAction(provider.id, 'connect', `${provider.title} connected.`),
    refresh: () => runAction(provider.id, 'refresh', `${provider.title} updated.`),
    disconnect: () => runAction(provider.id, 'disconnect', `${provider.title} disconnected.`),
  })), [busyId, connectionsById, messages, runAction]);

  return {
    providers,
    connectionsById,
  };
}
