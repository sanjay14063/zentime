import { describe, expect, it, beforeEach } from 'vitest';
import {
  clearLegacyUnscopedUserStorage,
  userScopedKey,
  USER_SCOPED_STORAGE_BASES,
  weeklyReviewNoticeKey,
} from './authSession.js';

describe('authSession storage isolation', () => {
  beforeEach(() => {
    const store = new Map();
    globalThis.window = globalThis;
    globalThis.localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => { store.delete(key); },
    };
  });

  it('scopes storage keys by Firebase UID', () => {
    expect(userScopedKey('zentime_pomodoro_state', 'uid-a'))
      .toBe('zentime_pomodoro_state.uid-a');
    expect(userScopedKey('zentime_pomodoro_state', 'uid-b'))
      .toBe('zentime_pomodoro_state.uid-b');
    expect(userScopedKey('zentime_pomodoro_state', null)).toBeNull();
  });

  it('scopes weekly review dismissals by UID', () => {
    expect(weeklyReviewNoticeKey('2026-08-31', 'uid-a'))
      .toBe('zen_weekly_review_notice_dismissed_2026-08-31.uid-a');
  });

  it('clears only legacy unscoped keys, not UID-scoped data', () => {
    window.localStorage.setItem('zentime_pomodoro_state', '{"leaked":true}');
    window.localStorage.setItem('zentime_pomodoro_state.uid-a', '{"ok":true}');
    window.localStorage.setItem('theme', 'dark');

    clearLegacyUnscopedUserStorage();

    USER_SCOPED_STORAGE_BASES.forEach((base) => {
      expect(window.localStorage.getItem(base)).toBeNull();
    });
    expect(window.localStorage.getItem('zentime_pomodoro_state.uid-a')).toBe('{"ok":true}');
    expect(window.localStorage.getItem('theme')).toBe('dark');
  });
});
