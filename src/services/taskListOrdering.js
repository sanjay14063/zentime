/**
 * How open tasks are ordered on the Tasks page.
 * `manual` follows the user's drag order (`sortOrder`). Other modes are display-only
 * sorts; dragging switches back to `manual` and writes `sortOrder`.
 */

import { normalizeUserPriority } from './priorityEngine.js';
import { currentAuthUid, readUserScopedItem, writeUserScopedItem } from './authSession.js';

export const TASK_SORT_MODES = Object.freeze({
  MANUAL: 'manual',
  PRIORITY: 'priority',
  NEWEST: 'newest',
  OLDEST: 'oldest',
  DURATION_SHORT: 'duration-short',
  DURATION_LONG: 'duration-long',
  DEADLINE: 'deadline',
});

export const TASK_SORT_OPTIONS = Object.freeze([
  { id: TASK_SORT_MODES.MANUAL, label: 'Custom order' },
  { id: TASK_SORT_MODES.PRIORITY, label: 'Priority' },
  { id: TASK_SORT_MODES.NEWEST, label: 'Newest first' },
  { id: TASK_SORT_MODES.OLDEST, label: 'Oldest first' },
  { id: TASK_SORT_MODES.DURATION_SHORT, label: 'Shortest duration' },
  { id: TASK_SORT_MODES.DURATION_LONG, label: 'Longest duration' },
  { id: TASK_SORT_MODES.DEADLINE, label: 'Deadline' },
]);

const STORAGE_KEY = 'zentime_task_list_sort';
const MODE_IDS = new Set(Object.values(TASK_SORT_MODES));

/** Matches the previous Tasks page behaviour so existing accounts keep their list shape. */
export const DEFAULT_TASK_SORT_MODE = TASK_SORT_MODES.PRIORITY;

export function normalizeTaskSortMode(value) {
  return MODE_IDS.has(value) ? value : DEFAULT_TASK_SORT_MODE;
}

export function loadTaskSortMode() {
  if (typeof window === 'undefined' || !currentAuthUid()) return DEFAULT_TASK_SORT_MODE;
  try {
    return normalizeTaskSortMode(readUserScopedItem(STORAGE_KEY));
  } catch {
    return DEFAULT_TASK_SORT_MODE;
  }
}

export function saveTaskSortMode(mode) {
  if (typeof window === 'undefined' || !currentAuthUid()) return;
  try {
    writeUserScopedItem(STORAGE_KEY, normalizeTaskSortMode(mode));
  } catch {
    // ignore quota / private-mode failures
  }
}

const createdAtMs = (task) => {
  const ms = task?.createdAt ? new Date(task.createdAt).getTime() : NaN;
  return Number.isFinite(ms) ? ms : 0;
};

const deadlineMs = (task) => {
  const raw = task?.deadline || task?.hardDeadline || task?.softDeadline;
  if (!raw) return null;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : null;
};

const durationMinutes = (task) => {
  const value = Number(task?.estimatedDuration ?? task?.estimated_duration);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const sortOrderKey = (task) => {
  const order = Number(task?.sortOrder ?? task?.projectOrder);
  return Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER;
};

const byId = (a, b) => String(a.id || '').localeCompare(String(b.id || ''));

/**
 * @param {object} a
 * @param {object} b
 * @param {string} mode
 * @param {Map<string, { priorityScore?: number, blocked?: boolean }>|null} [priorityById]
 */
export function compareTasksForList(a, b, mode, priorityById = null) {
  switch (normalizeTaskSortMode(mode)) {
    case TASK_SORT_MODES.PRIORITY: {
      const scoreA = priorityById?.get(a.id)?.priorityScore;
      const scoreB = priorityById?.get(b.id)?.priorityScore;
      const hasEngine = Number.isFinite(scoreA) || Number.isFinite(scoreB);
      if (hasEngine) {
        const blockedA = priorityById?.get(a.id)?.blocked ? 1 : 0;
        const blockedB = priorityById?.get(b.id)?.blocked ? 1 : 0;
        if (blockedA !== blockedB) return blockedA - blockedB;
        const engineDiff = (Number(scoreB) || 0) - (Number(scoreA) || 0);
        if (engineDiff !== 0) return engineDiff;
      }
      const userDiff = normalizeUserPriority(b.priority, 3) - normalizeUserPriority(a.priority, 3);
      if (userDiff !== 0) return userDiff;
      const orderDiff = sortOrderKey(a) - sortOrderKey(b);
      if (orderDiff !== 0) return orderDiff;
      return byId(a, b);
    }
    case TASK_SORT_MODES.NEWEST: {
      const diff = createdAtMs(b) - createdAtMs(a);
      return diff !== 0 ? diff : byId(a, b);
    }
    case TASK_SORT_MODES.OLDEST: {
      const diff = createdAtMs(a) - createdAtMs(b);
      return diff !== 0 ? diff : byId(a, b);
    }
    case TASK_SORT_MODES.DURATION_SHORT:
    case TASK_SORT_MODES.DURATION_LONG: {
      const durA = durationMinutes(a);
      const durB = durationMinutes(b);
      if (durA == null && durB == null) return byId(a, b);
      if (durA == null) return 1;
      if (durB == null) return -1;
      const diff = mode === TASK_SORT_MODES.DURATION_LONG ? durB - durA : durA - durB;
      return diff !== 0 ? diff : byId(a, b);
    }
    case TASK_SORT_MODES.DEADLINE: {
      const dueA = deadlineMs(a);
      const dueB = deadlineMs(b);
      if (dueA == null && dueB == null) return byId(a, b);
      if (dueA == null) return 1;
      if (dueB == null) return -1;
      const diff = dueA - dueB;
      return diff !== 0 ? diff : byId(a, b);
    }
    case TASK_SORT_MODES.MANUAL:
    default: {
      const orderDiff = sortOrderKey(a) - sortOrderKey(b);
      if (orderDiff !== 0) return orderDiff;
      const createdDiff = createdAtMs(a) - createdAtMs(b);
      return createdDiff !== 0 ? createdDiff : byId(a, b);
    }
  }
}

/**
 * @param {Array<object>} tasks
 * @param {string} mode
 * @param {Map<string, { priorityScore?: number, blocked?: boolean }>|null} [priorityById]
 */
export function sortTasksForList(tasks, mode, priorityById = null) {
  return [...(tasks || [])].sort((a, b) => compareTasksForList(a, b, mode, priorityById));
}
