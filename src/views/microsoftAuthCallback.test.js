import { describe, expect, it } from 'vitest';
import { isMicrosoftAuthCallbackPath } from '../auth/msalConfig.js';
import { consumePendingMicrosoftSync, markPendingMicrosoftSync } from '../services/microsoftCalendar.js';

describe('Microsoft auth callback handling', () => {
  it('is a public route path that is not the Login screen', () => {
    expect(isMicrosoftAuthCallbackPath('/auth/microsoft/callback')).toBe(true);
    expect(isMicrosoftAuthCallbackPath('/')).toBe(false);
  });

  it('stores a pending sync so the callback can complete after Firebase auth is ready', () => {
    const session = new Map();
    globalThis.window = globalThis;
    globalThis.sessionStorage = {
      getItem: (key) => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: (key) => { session.delete(key); },
    };
    markPendingMicrosoftSync('firebase-uid-1');
    expect(consumePendingMicrosoftSync()).toBe('firebase-uid-1');
    expect(consumePendingMicrosoftSync()).toBeNull();
  });
});
