import React from 'react';
import { HiLink, HiRefresh, HiXCircle } from 'react-icons/hi';
import { formatDistanceToNow } from 'date-fns';
import { useCalendarConnections } from '../hooks/useCalendarConnections';
import {
  connectionStatus,
  formatLastSyncedAt,
  isProviderConnected,
  isProviderNeedsReconnect,
} from '../services/calendarConnectionProviders';
import ScrollReveal from '../components/ScrollReveal';
import './ConnectionsView.css';

function statusLabel(connection) {
  const status = connectionStatus(connection);
  if (status === 'connected') return 'Connected';
  if (status === 'needs_reconnect') return 'Needs reconnect';
  if (status === 'disconnected') return 'Disconnected';
  return 'Not connected';
}

function lastSyncedCopy(connection) {
  const iso = formatLastSyncedAt(connection);
  if (!iso) return null;
  try {
    return `Last synced ${formatDistanceToNow(new Date(iso), { addSuffix: true })}`;
  } catch {
    return `Last synced ${iso}`;
  }
}

const ProviderCard = ({ provider }) => {
  const connected = isProviderConnected(provider.connection);
  const needsReconnect = isProviderNeedsReconnect(provider.connection);
  const account = provider.accountLabel(provider.connection);
  const lastSynced = lastSyncedCopy(provider.connection);
  const eventCount = provider.connection?.syncedEventCount;

  return (
    <article className="connection-card">
      <header className="connection-card__header">
        <div>
          <h2 className="connection-card__title">{provider.title}</h2>
          <p className="connection-card__description">{provider.description}</p>
        </div>
        <span className={`connection-card__status connection-card__status--${connectionStatus(provider.connection)}`}>
          {statusLabel(provider.connection)}
        </span>
      </header>

      <dl className="connection-card__meta">
        <div>
          <dt>Account</dt>
          <dd>{account || 'Not connected'}</dd>
        </div>
        <div>
          <dt>Sync</dt>
          <dd>
            {lastSynced || 'No sync yet'}
            {Number.isFinite(eventCount) && connected ? ` · ${eventCount} timed events` : ''}
          </dd>
        </div>
      </dl>

      {provider.message && (
        <p className={`connection-card__message connection-card__message--${provider.message.type}`}>
          {provider.message.text}
        </p>
      )}

      <div className="connection-card__actions">
        {connected ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => provider.refresh().catch(() => {})}
            disabled={provider.busy}
          >
            <HiRefresh className="icon icon-sm" />
            {provider.busyAction === 'refresh' ? 'Syncing…' : 'Sync'}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => provider.connect().catch(() => {})}
            disabled={provider.busy || !provider.canConnect}
          >
            <HiLink className="icon icon-sm" />
            {provider.busyAction === 'connect' ? 'Connecting…' : needsReconnect ? 'Reconnect' : 'Connect'}
          </button>
        )}
        {(connected || needsReconnect) && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => provider.disconnect().catch(() => {})}
            disabled={provider.busy}
            style={{ color: 'var(--text-color-light)' }}
          >
            <HiXCircle className="icon icon-sm" />
            {provider.busyAction === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
          </button>
        )}
      </div>
    </article>
  );
};

const ConnectionsView = () => {
  const { providers } = useCalendarConnections();

  return (
    <div className="connections-page page-shell">
      <header className="page-header page-header--sticky">
        <div className="page-header__copy">
          <h1 className="page-header__title">Connections</h1>
          <p className="page-header__subtitle">
            Connect calendars independently. Imported events stay read-only in ZenTime.
          </p>
        </div>
      </header>

      <ScrollReveal
        className="connections-page__grid"
        stagger
        staggerDelay={0.05}
        intensity="soft"
      >
        {providers.map((provider) => (
          <ProviderCard key={provider.id} provider={provider} />
        ))}
      </ScrollReveal>
    </div>
  );
};

export default ConnectionsView;
