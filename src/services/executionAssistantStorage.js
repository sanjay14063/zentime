/**
 * Persistent state for execution assistant prompts.
 *
 * @module services/executionAssistantStorage
 */

import { currentAuthUid, readUserScopedItem, writeUserScopedItem } from './authSession';

const STORAGE_KEY = 'zentime_execution_assistant';

const defaultState = {
  dismissedKeys: [],
  snoozedUntil: {},
  upcomingRemindersEnabled: true,
  isAway: false,
};

/**
 * @returns {typeof defaultState}
 */
export function loadAssistantState() {
  if (typeof localStorage === 'undefined' || !currentAuthUid()) {
    return { ...defaultState };
  }
  try {
    const raw = readUserScopedItem(STORAGE_KEY);
    if (!raw) return { ...defaultState };
    const parsed = JSON.parse(raw);
    return {
      ...defaultState,
      ...parsed,
      dismissedKeys: Array.isArray(parsed.dismissedKeys) ? parsed.dismissedKeys : [],
      snoozedUntil: parsed.snoozedUntil && typeof parsed.snoozedUntil === 'object'
        ? parsed.snoozedUntil
        : {},
    };
  } catch {
    return { ...defaultState };
  }
}

/**
 * @param {Partial<typeof defaultState>} updates
 */
export function saveAssistantState(updates) {
  if (typeof localStorage === 'undefined' || !currentAuthUid()) return;
  const next = { ...loadAssistantState(), ...updates };
  writeUserScopedItem(STORAGE_KEY, JSON.stringify(next));
}

/**
 * @param {import('../execution/models/ExecutionBlock.ts').ExecutionBlock} block
 * @returns {string}
 */
export function assistantBlockKey(block) {
  if (!block) return '';
  return `${block.dateKey}:${block.taskId}:${block.startMinutes}`;
}

/**
 * @param {string} key
 * @returns {boolean}
 */
export function isAssistantDismissed(key) {
  if (!key) return false;
  return loadAssistantState().dismissedKeys.includes(key);
}

/**
 * @param {string} key
 */
export function dismissAssistantPrompt(key) {
  if (!key) return;
  const state = loadAssistantState();
  if (state.dismissedKeys.includes(key)) return;
  saveAssistantState({ dismissedKeys: [...state.dismissedKeys, key] });
}

/**
 * @param {string} key
 * @param {number} minutes
 */
export function snoozeAssistantPrompt(key, minutes = 10) {
  if (!key) return;
  const state = loadAssistantState();
  saveAssistantState({
    snoozedUntil: {
      ...state.snoozedUntil,
      [key]: Date.now() + minutes * 60 * 1000,
    },
  });
}

/**
 * @param {string} key
 * @returns {boolean}
 */
export function isAssistantSnoozed(key) {
  if (!key) return false;
  const until = loadAssistantState().snoozedUntil[key];
  if (!until) return false;
  if (Date.now() >= until) return false;
  return true;
}

/**
 * @returns {boolean}
 */
export function isAssistantAway() {
  return loadAssistantState().isAway === true;
}

/**
 * @param {boolean} away
 */
export function setAssistantAway(away) {
  saveAssistantState({ isAway: away });
}

/**
 * @returns {boolean}
 */
export function upcomingRemindersEnabled() {
  return loadAssistantState().upcomingRemindersEnabled !== false;
}

/**
 * @param {boolean} enabled
 */
export function setUpcomingRemindersEnabled(enabled) {
  saveAssistantState({ upcomingRemindersEnabled: enabled });
}

/**
 * Clear dismiss/snooze for a new day.
 *
 * @param {string} dateKey
 */
export function pruneAssistantStateForDate(dateKey) {
  const state = loadAssistantState();
  const prefix = `${dateKey}:`;
  saveAssistantState({
    dismissedKeys: state.dismissedKeys.filter((k) => k.startsWith(prefix)),
    snoozedUntil: Object.fromEntries(
      Object.entries(state.snoozedUntil).filter(([k]) => k.startsWith(prefix))
    ),
  });
}
