import { beforeEach, describe, expect, it, vi } from 'vitest';

const getRedirectResult = vi.fn();

vi.mock('firebase/auth', () => ({
  getRedirectResult: (...args) => getRedirectResult(...args),
}));

vi.mock('../firebase/config.js', () => ({
  auth: { name: 'auth' },
  authPersistenceReady: Promise.resolve(),
}));

import {
  PENDING_GOOGLE_CALENDAR_REDIRECT_TTL_MS,
  clearPendingGoogleCalendarRedirect,
  consumeGoogleCalendarNeedsSync,
  peekGoogleCalendarNeedsSync,
  getFirebaseRedirectResultOnce,
  markGoogleCalendarNeedsSync,
  markPendingGoogleCalendarRedirect,
  processFirebaseGoogleRedirectOnce,
  readPendingGoogleCalendarRedirect,
  resetFirebaseGoogleRedirectForTests,
} from './firebaseGoogleRedirect.js';

describe('google calendar pending redirect state', () => {
  beforeEach(() => {
    const session = new Map();
    globalThis.window = globalThis;
    globalThis.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
    resetFirebaseGoogleRedirectForTests();
    getRedirectResult.mockReset();
    getRedirectResult.mockResolvedValue(null);
  });

  it('stores pending calendar redirect against the Firebase UID and clears it', () => {
    markPendingGoogleCalendarRedirect('uid-a');
    expect(readPendingGoogleCalendarRedirect()).toEqual({
      uid: 'uid-a',
      createdAt: expect.any(Number),
    });
    clearPendingGoogleCalendarRedirect();
    expect(readPendingGoogleCalendarRedirect()).toBeNull();
  });

  it('expires stale pending calendar redirect state so cancel cannot stick forever', () => {
    markPendingGoogleCalendarRedirect('uid-a');
    const pending = readPendingGoogleCalendarRedirect();
    expect(readPendingGoogleCalendarRedirect({
      now: pending.createdAt + PENDING_GOOGLE_CALENDAR_REDIRECT_TTL_MS + 1,
    })).toBeNull();
  });

  it('consumes the calendar sync flag once', () => {
    markGoogleCalendarNeedsSync('uid-a');
    expect(peekGoogleCalendarNeedsSync('uid-a')).toBe(true);
    expect(consumeGoogleCalendarNeedsSync('uid-a')).toBe(true);
    expect(peekGoogleCalendarNeedsSync('uid-a')).toBe(false);
    expect(consumeGoogleCalendarNeedsSync('uid-a')).toBe(false);
  });

  it('calls getRedirectResult only once across concurrent startup paths', async () => {
    getRedirectResult.mockResolvedValue({ user: { uid: 'uid-a' } });
    const first = getFirebaseRedirectResultOnce();
    const second = getFirebaseRedirectResultOnce();
    await expect(first).resolves.toEqual({ user: { uid: 'uid-a' } });
    await expect(second).resolves.toEqual({ user: { uid: 'uid-a' } });
    expect(getRedirectResult).toHaveBeenCalledTimes(1);
  });

  it('does not treat a sign-in redirect as calendar when no pending calendar state exists', async () => {
    getRedirectResult.mockResolvedValue({ user: { uid: 'uid-a' } });
    const completeCalendar = vi.fn(async (result) => {
      const pending = readPendingGoogleCalendarRedirect();
      if (!pending) return { handled: false, result };
      return { handled: true, result };
    });
    const first = await processFirebaseGoogleRedirectOnce(completeCalendar);
    const second = await processFirebaseGoogleRedirectOnce(completeCalendar);
    expect(first).toEqual({ handled: false, result: { user: { uid: 'uid-a' } } });
    expect(second).toEqual(first);
    expect(completeCalendar).toHaveBeenCalledTimes(1);
  });
});
