import { describe, expect, it } from 'vitest';
import {
  CALENDAR_CONNECTION_PROVIDERS,
  canConnectProvider,
  connectionStatus,
  isProviderConnected,
} from './calendarConnectionProviders.js';
import { overlayUserBlockOnScheduledBlock } from './timetableModels.js';

describe('calendar connection providers', () => {
  it('registers Google and Outlook as independent, non-exclusive providers', () => {
    const ids = CALENDAR_CONNECTION_PROVIDERS.map((provider) => provider.id);
    expect(ids).toEqual(['google', 'microsoft']);
    expect(CALENDAR_CONNECTION_PROVIDERS.every((provider) => provider.exclusive === false)).toBe(true);
  });

  it('allows Google-only, Outlook-only, and both connected', () => {
    const google = CALENDAR_CONNECTION_PROVIDERS.find((provider) => provider.id === 'google');
    const microsoft = CALENDAR_CONNECTION_PROVIDERS.find((provider) => provider.id === 'microsoft');
    expect(canConnectProvider(google, {})).toBe(true);
    expect(canConnectProvider(microsoft, {})).toBe(true);
    expect(canConnectProvider(google, { microsoft: { status: 'connected' } })).toBe(true);
    expect(canConnectProvider(microsoft, { google: { status: 'connected' } })).toBe(true);
    expect(canConnectProvider(google, {
      google: { status: 'connected' },
      microsoft: { status: 'connected' },
    })).toBe(true);
  });

  it('reports each provider status independently', () => {
    expect(isProviderConnected({ status: 'connected' })).toBe(true);
    expect(isProviderConnected({ status: 'disconnected' })).toBe(false);
    expect(connectionStatus({ status: 'needs_reconnect' })).toBe('needs_reconnect');
    expect(connectionStatus(null)).toBe('disconnected');
  });

  it('disconnecting one provider does not change the other in the connections map', () => {
    const stored = {
      google: { status: 'connected', provider: 'google_calendar' },
      microsoft: { status: 'connected', provider: 'microsoft_calendar' },
    };
    const afterGoogleDisconnect = {
      ...stored,
      google: { ...stored.google, status: 'disconnected' },
    };
    expect(isProviderConnected(afterGoogleDisconnect.google)).toBe(false);
    expect(isProviderConnected(afterGoogleDisconnect.microsoft)).toBe(true);
  });
});

describe('overlayUserBlockOnScheduledBlock', () => {
  it('keeps engine times after a local commitment patch', () => {
    const scheduled = {
      id: 'gym--d2',
      commitmentId: 'gym',
      startMinutes: 19 * 60,
      endMinutes: 20 * 60,
      title: 'Gym',
    };
    const userBlock = {
      id: 'gym',
      title: 'Gym',
      startMinutes: 17 * 60,
      endMinutes: 18 * 60,
      occurrenceOverrides: { '2026-08-04': { startMinutes: 19 * 60, endMinutes: 20 * 60 } },
    };
    const merged = overlayUserBlockOnScheduledBlock(scheduled, userBlock);
    expect(merged.startMinutes).toBe(19 * 60);
    expect(merged.endMinutes).toBe(20 * 60);
    expect(merged.parentBlockId).toBe('gym');
  });

  it('does not overlay ZenTime fields onto imported calendar events', () => {
    const google = {
      id: 'g1',
      sourceType: 'google_calendar',
      startMinutes: 16 * 60,
      endMinutes: 17 * 60,
      title: 'Physics class',
    };
    const merged = overlayUserBlockOnScheduledBlock(google, {
      id: 'g1',
      startMinutes: 0,
      endMinutes: 10,
      title: 'Should not apply',
    });
    expect(merged).toBe(google);
  });
});
