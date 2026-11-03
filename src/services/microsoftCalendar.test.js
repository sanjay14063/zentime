import { beforeEach, describe, expect, it } from 'vitest';
import {
  MICROSOFT_CALENDAR_SOURCE,
  MICROSOFT_GRAPH_SCOPES,
  clearMicrosoftCalendarAssociation,
  consumePendingMicrosoftSync,
  markPendingMicrosoftSync,
  microsoftCalendarEventDocId,
  parseMicrosoftGraphDateTime,
  readMicrosoftAccountLink,
  toStoredMicrosoftCalendarEvent,
  writeMicrosoftAccountLink,
} from './microsoftCalendar.js';

describe('Microsoft Calendar event normalization', () => {
  it('namespaces event documents by Firebase UID', () => {
    const userA = microsoftCalendarEventDocId('userA', 'cal-1', 'event-1');
    const userB = microsoftCalendarEventDocId('userB', 'cal-1', 'event-1');
    expect(userA).toBe('userA__cal-1__event-1');
    expect(userB).toBe('userB__cal-1__event-1');
    expect(userA).not.toBe(userB);
  });

  it('normalizes Graph events into the Google-like stored shape with Microsoft provenance', () => {
    const stored = toStoredMicrosoftCalendarEvent({
      id: 'AAMkA-event',
      subject: 'Design review',
      bodyPreview: 'Bring mocks',
      location: { displayName: 'Teams' },
      isAllDay: false,
      webLink: 'https://outlook.office.com/calendar/item/AAMkA-event',
      showAs: 'busy',
      start: { dateTime: '2026-09-03T15:00:00.0000000', timeZone: 'UTC' },
      end: { dateTime: '2026-09-03T16:00:00.0000000', timeZone: 'UTC' },
    }, 'uid-1', 'calendar-id');

    expect(stored).toMatchObject({
      userId: 'uid-1',
      sourceType: MICROSOFT_CALENDAR_SOURCE,
      provider: 'microsoft',
      calendarId: 'calendar-id',
      externalEventId: 'AAMkA-event',
      microsoftEventId: 'AAMkA-event',
      title: 'Design review',
      category: 'calendar',
      readOnly: true,
    });
    expect(stored.start).toBe(parseMicrosoftGraphDateTime({
      dateTime: '2026-09-03T15:00:00.0000000',
      timeZone: 'UTC',
    }).toISOString());
    expect(stored).not.toHaveProperty('accessToken');
  });

  it('skips all-day Graph events, matching Google timed-event-only import', () => {
    expect(toStoredMicrosoftCalendarEvent({
      id: 'all-day',
      subject: 'Holiday',
      isAllDay: true,
      start: { dateTime: '2026-09-03T00:00:00.0000000', timeZone: 'UTC' },
      end: { dateTime: '2026-09-04T00:00:00.0000000', timeZone: 'UTC' },
    }, 'uid-1', 'calendar-id')).toBeNull();
  });

  it('requests only the delegated Graph scopes User.Read and Calendars.Read', () => {
    expect(MICROSOFT_GRAPH_SCOPES).toEqual(['User.Read', 'Calendars.Read']);
  });
});

describe('Microsoft account association and logout cleanup', () => {
  beforeEach(() => {
    const store = new Map();
    const session = new Map();
    globalThis.window = globalThis;
    globalThis.localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => { store.delete(key); },
    };
    globalThis.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
  });

  it('scopes the Microsoft account link to the Firebase UID', () => {
    writeMicrosoftAccountLink('uid-a', { homeAccountId: 'ms-a', username: 'a@outlook.com' });
    writeMicrosoftAccountLink('uid-b', { homeAccountId: 'ms-b', username: 'b@outlook.com' });
    expect(readMicrosoftAccountLink('uid-a').homeAccountId).toBe('ms-a');
    expect(readMicrosoftAccountLink('uid-b').homeAccountId).toBe('ms-b');
  });

  it('clears the ZenTime Microsoft association on UID change without touching other UID keys', async () => {
    writeMicrosoftAccountLink('uid-a', { homeAccountId: 'ms-a', username: 'a@outlook.com' });
    writeMicrosoftAccountLink('uid-b', { homeAccountId: 'ms-b', username: 'b@outlook.com' });
    markPendingMicrosoftSync('uid-a');
    await clearMicrosoftCalendarAssociation('uid-a');
    expect(readMicrosoftAccountLink('uid-a')).toBeNull();
    expect(readMicrosoftAccountLink('uid-b').homeAccountId).toBe('ms-b');
    expect(consumePendingMicrosoftSync()).toBeNull();
  });
});
