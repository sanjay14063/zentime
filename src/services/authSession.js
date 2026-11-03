import { auth } from '../firebase/config';

export const AUTH_UID_CHANGED_EVENT = 'zentime:auth-uid-changed';

export const USER_SCOPED_STORAGE_BASES = [
  'zentime_pomodoro_state',
  'zentime_user_preferences',
  'zentime_scheduling_preferences',
  'zentime_task_list_sort',
  'zentime_execution_assistant',
  'smartTimerState',
  'zen_action_cue',
  'zen_weekly_adjustment',
];

export function currentAuthUid() {
  return auth.currentUser?.uid || null;
}

export function userScopedKey(base, uid = currentAuthUid()) {
  if (!base || !uid) return null;
  return `${base}.${uid}`;
}

export function readUserScopedItem(base, uid = currentAuthUid()) {
  const key = userScopedKey(base, uid);
  if (!key || typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeUserScopedItem(base, value, uid = currentAuthUid()) {
  const key = userScopedKey(base, uid);
  if (!key || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore quota / private-mode failures
  }
}

export function weeklyReviewNoticeKey(weekStartKey, uid = currentAuthUid()) {
  if (!weekStartKey || !uid) return null;
  return `zen_weekly_review_notice_dismissed_${weekStartKey}.${uid}`;
}

/**
 * Removes pre-scoping keys that could be inherited by another account.
 * Does not delete UID-scoped keys (same user can sign back in).
 */
export function clearLegacyUnscopedUserStorage() {
  if (typeof window === 'undefined') return;
  try {
    USER_SCOPED_STORAGE_BASES.forEach((base) => {
      window.localStorage.removeItem(base);
    });
  } catch {
    // ignore
  }
}

export function notifyAuthUidChanged(prevUid, nextUid) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AUTH_UID_CHANGED_EVENT, {
    detail: { prevUid: prevUid ?? null, nextUid: nextUid ?? null },
  }));
}
