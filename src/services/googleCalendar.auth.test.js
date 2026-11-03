import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertCalendarPopupMatchesUser,
  CALENDAR_ACCOUNT_MISMATCH_MESSAGE,
  clearGoogleCalendarAccessToken,
  disconnectGoogleCalendar,
} from './googleCalendar.js';

describe('assertCalendarPopupMatchesUser', () => {
  it('allows the same Firebase UID', () => {
    expect(() => assertCalendarPopupMatchesUser('uid-a', 'uid-a')).not.toThrow();
  });

  it('rejects a different Google/Firebase account', () => {
    try {
      assertCalendarPopupMatchesUser('uid-signed-in', 'uid-other-google');
      throw new Error('expected mismatch');
    } catch (error) {
      expect(error.code).toBe('calendar/account-mismatch');
      expect(error.message).toBe(CALENDAR_ACCOUNT_MISMATCH_MESSAGE);
    }
  });

  it('rejects missing UIDs', () => {
    expect(() => assertCalendarPopupMatchesUser('uid-a', '')).toThrow(CALENDAR_ACCOUNT_MISMATCH_MESSAGE);
    expect(() => assertCalendarPopupMatchesUser('', 'uid-a')).toThrow(CALENDAR_ACCOUNT_MISMATCH_MESSAGE);
  });
});

describe('clearGoogleCalendarAccessToken', () => {
  beforeEach(() => {
    const store = new Map();
    const localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => { store.delete(key); },
    };
    globalThis.localStorage = localStorage;
    globalThis.window = globalThis;
  });

  it('removes only the named user calendar token', () => {
    window.localStorage.setItem('zentime.googleCalendarToken.uid-a', JSON.stringify({ accessToken: 'secret' }));
    window.localStorage.setItem('theme', 'dark');

    clearGoogleCalendarAccessToken('uid-a');

    expect(window.localStorage.getItem('zentime.googleCalendarToken.uid-a')).toBeNull();
    expect(window.localStorage.getItem('theme')).toBe('dark');
  });
});

describe('disconnectGoogleCalendar', () => {
  it('rejects when no authenticated Firebase user is present', async () => {
    await expect(disconnectGoogleCalendar()).rejects.toThrow(
      'You need to be signed in before disconnecting Google Calendar.',
    );
  });
});
