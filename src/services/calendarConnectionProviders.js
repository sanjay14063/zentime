/**
 * Registry of external calendar integrations shown on the Connections page.
 * Add a provider object here rather than growing a one-off UI tree.
 */

export const CALENDAR_CONNECTION_PROVIDERS = [
  {
    id: 'google',
    title: 'Google Calendar',
    description: 'Import timed events as read-only blocked time. ZenTime never creates, edits, or deletes Google events.',
    exclusive: false,
    accountLabel: (connection) => (
      connection?.primaryCalendarSummary
      || connection?.primaryCalendarId
      || null
    ),
  },
  {
    id: 'microsoft',
    title: 'Microsoft Outlook',
    description: 'Import Outlook / Microsoft 365 events as read-only blocked time. ZenTime never creates, edits, or deletes Outlook events.',
    exclusive: false,
    accountLabel: (connection) => (
      connection?.microsoftUsername
      || connection?.microsoftDisplayName
      || connection?.primaryCalendarSummary
      || null
    ),
  },
];

export function connectionStatus(connection) {
  if (!connection?.status) return 'disconnected';
  return String(connection.status);
}

export function isProviderConnected(connection) {
  return connectionStatus(connection) === 'connected';
}

export function isProviderNeedsReconnect(connection) {
  return connectionStatus(connection) === 'needs_reconnect';
}

/**
 * Providers are independent: connecting or disconnecting one must not imply
 * the other is unavailable.
 *
 * @param {Record<string, unknown>} connectionsById
 * @returns {boolean}
 */
export function canConnectProvider(provider, connectionsById = {}) {
  if (!provider || provider.exclusive) {
    const othersConnected = CALENDAR_CONNECTION_PROVIDERS
      .filter((item) => item.id !== provider?.id)
      .some((item) => isProviderConnected(connectionsById[item.id]));
    return !othersConnected;
  }
  return true;
}

export function formatLastSyncedAt(connection) {
  const raw = connection?.lastSyncedAt;
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}
