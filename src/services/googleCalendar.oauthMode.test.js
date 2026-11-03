import { beforeEach, describe, expect, it, vi } from 'vitest';

const shouldUseRedirectOAuth = vi.fn();
const reauthenticateWithPopup = vi.fn();
const reauthenticateWithRedirect = vi.fn();
const credentialFromResult = vi.fn();
const currentUser = { uid: 'uid-a' };

vi.mock('../auth/oauthEnvironment.js', () => ({
  shouldUseRedirectOAuth: (...args) => shouldUseRedirectOAuth(...args),
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: {
    credentialFromResult: (...args) => credentialFromResult(...args),
  },
  reauthenticateWithPopup: (...args) => reauthenticateWithPopup(...args),
  reauthenticateWithRedirect: (...args) => reauthenticateWithRedirect(...args),
}));

vi.mock('../firebase/config.js', () => ({
  auth: { get currentUser() { return currentUser; } },
  authPersistenceReady: Promise.resolve(),
  db: {},
  createGoogleCalendarProvider: () => ({ id: 'calendar-provider' }),
}));

import {
  CALENDAR_ACCOUNT_MISMATCH_MESSAGE,
  requestCalendarAccessToken,
} from './googleCalendar.js';
import {
  readPendingGoogleCalendarRedirect,
  resetFirebaseGoogleRedirectForTests,
} from '../auth/firebaseGoogleRedirect.js';

describe('requestCalendarAccessToken oauth mode', () => {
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
    shouldUseRedirectOAuth.mockReset();
    reauthenticateWithPopup.mockReset();
    reauthenticateWithRedirect.mockReset();
    credentialFromResult.mockReset();
    currentUser.uid = 'uid-a';
  });

  it('uses popup reauthentication in a normal desktop browser', async () => {
    shouldUseRedirectOAuth.mockReturnValue(false);
    reauthenticateWithPopup.mockResolvedValue({ user: { uid: 'uid-a' } });
    credentialFromResult.mockReturnValue({ accessToken: 'ya29.popup' });

    const result = await requestCalendarAccessToken({ expectedUser: { uid: 'uid-a' } });

    expect(reauthenticateWithPopup).toHaveBeenCalledTimes(1);
    expect(reauthenticateWithRedirect).not.toHaveBeenCalled();
    expect(result.redirected).toBeUndefined();
    expect(result.accessToken).toBe('ya29.popup');
    expect(readPendingGoogleCalendarRedirect()).toBeNull();
  });

  it('uses redirect reauthentication in standalone / iOS PWA', async () => {
    shouldUseRedirectOAuth.mockReturnValue(true);
    reauthenticateWithRedirect.mockResolvedValue(undefined);

    const result = await requestCalendarAccessToken({ expectedUser: { uid: 'uid-a' } });

    expect(reauthenticateWithRedirect).toHaveBeenCalledTimes(1);
    expect(reauthenticateWithPopup).not.toHaveBeenCalled();
    expect(result).toEqual({ redirected: true });
    expect(readPendingGoogleCalendarRedirect()?.uid).toBe('uid-a');
  });

  it('clears pending calendar redirect state if redirect start fails', async () => {
    shouldUseRedirectOAuth.mockReturnValue(true);
    reauthenticateWithRedirect.mockRejectedValue(new Error('redirect blocked'));

    await expect(requestCalendarAccessToken({ expectedUser: { uid: 'uid-a' } }))
      .rejects.toThrow('redirect blocked');
    expect(readPendingGoogleCalendarRedirect()).toBeNull();
  });

  it('maps popup user-mismatch to the calendar account mismatch error', async () => {
    shouldUseRedirectOAuth.mockReturnValue(false);
    const mismatch = new Error('mismatch');
    mismatch.code = 'auth/user-mismatch';
    reauthenticateWithPopup.mockRejectedValue(mismatch);

    await expect(requestCalendarAccessToken({ expectedUser: { uid: 'uid-a' } }))
      .rejects.toMatchObject({
        code: 'calendar/account-mismatch',
        message: CALENDAR_ACCOUNT_MISMATCH_MESSAGE,
      });
  });
});
