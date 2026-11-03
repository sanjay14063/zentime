import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CALENDAR_ACCOUNT_MISMATCH_MESSAGE } from './googleCalendar.js';
import {
  consumeGoogleCalendarNeedsSync,
  markPendingGoogleCalendarRedirect,
  readPendingGoogleCalendarRedirect,
  resetFirebaseGoogleRedirectForTests,
} from '../auth/firebaseGoogleRedirect.js';

const credentialFromResult = vi.fn();

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: {
    credentialFromResult: (...args) => credentialFromResult(...args),
  },
  reauthenticateWithPopup: vi.fn(),
  reauthenticateWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
}));

vi.mock('../firebase/config.js', () => ({
  auth: { currentUser: { uid: 'uid-a' } },
  authPersistenceReady: Promise.resolve(),
  db: {},
  createGoogleCalendarProvider: () => ({}),
}));

import { completePendingGoogleCalendarRedirect } from './googleCalendar.js';

describe('completePendingGoogleCalendarRedirect', () => {
  beforeEach(() => {
    const session = new Map();
    const local = new Map();
    globalThis.window = globalThis;
    globalThis.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
    globalThis.localStorage = {
      getItem: (key) => local.get(key) ?? null,
      setItem: (key, value) => local.set(key, String(value)),
      removeItem: (key) => { local.delete(key); },
    };
    resetFirebaseGoogleRedirectForTests();
    credentialFromResult.mockReset();
    credentialFromResult.mockReturnValue({ accessToken: 'ya29.calendar' });
  });

  it('ignores a Google Sign-In redirect when calendar pending state is absent', async () => {
    const result = await completePendingGoogleCalendarRedirect({
      user: { uid: 'uid-a' },
    });
    expect(result).toEqual({ handled: false });
    expect(consumeGoogleCalendarNeedsSync('uid-a')).toBe(false);
    expect(window.localStorage.getItem('zentime.googleCalendarToken.uid-a')).toBeNull();
  });

  it('stores the Calendar access token for a matching pending redirect', async () => {
    markPendingGoogleCalendarRedirect('uid-a');
    const result = await completePendingGoogleCalendarRedirect({
      user: { uid: 'uid-a' },
    });
    expect(result).toEqual({ handled: true, uid: 'uid-a' });
    expect(readPendingGoogleCalendarRedirect()).toBeNull();
    expect(consumeGoogleCalendarNeedsSync('uid-a')).toBe(true);
    const stored = JSON.parse(window.localStorage.getItem('zentime.googleCalendarToken.uid-a'));
    expect(stored.accessToken).toBe('ya29.calendar');
  });

  it('clears pending state when the user cancels the Calendar redirect', async () => {
    markPendingGoogleCalendarRedirect('uid-a');
    const result = await completePendingGoogleCalendarRedirect(null);
    expect(result).toEqual({ handled: true, cancelled: true });
    expect(readPendingGoogleCalendarRedirect()).toBeNull();
    expect(consumeGoogleCalendarNeedsSync('uid-a')).toBe(false);
  });

  it('rejects and clears pending state when the Google account does not match', async () => {
    markPendingGoogleCalendarRedirect('uid-a');
    await expect(completePendingGoogleCalendarRedirect({
      user: { uid: 'uid-other' },
    })).rejects.toMatchObject({
      code: 'calendar/account-mismatch',
      message: CALENDAR_ACCOUNT_MISMATCH_MESSAGE,
    });
    expect(readPendingGoogleCalendarRedirect()).toBeNull();
    expect(window.localStorage.getItem('zentime.googleCalendarToken.uid-a')).toBeNull();
  });
});
