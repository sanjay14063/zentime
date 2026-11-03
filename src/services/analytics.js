import { getAnalytics, isSupported, logEvent, setUserId } from 'firebase/analytics';
import app from '../firebase/config';
import { isValidGaMeasurementId } from '../firebase/measurementId';

export const ANALYTICS_EVENTS = {
  SIGN_UP: 'sign_up',
  CREATE_TASK: 'create_task',
  CREATE_PROJECT: 'create_project',
  CONNECT_CALENDAR: 'connect_calendar',
  GENERATE_SCHEDULE: 'generate_schedule',
  COMPLETE_TASK: 'complete_task',
  START_FOCUS_SESSION: 'start_focus_session',
  COMPLETE_FOCUS_SESSION: 'complete_focus_session',
  SCREEN_VIEW: 'screen_view',
};

const SAFE_PARAM_KEYS = new Set([
  'method',
  'has_due_date',
  'has_project',
  'has_priority',
  'source',
  'provider',
  'task_count',
  'scheduled_task_count',
  'unscheduled_task_count',
  'session_type',
  'duration_seconds',
  'has_task',
  'firebase_screen',
  'firebase_screen_class',
]);

const BLOCKED_PARAM_KEYS = /email|title|name|description|notes|content|subject|uid|user_id|task_id|calendar/i;

/** @type {import('firebase/analytics').Analytics | null | undefined} */
let analyticsInstance;
/** @type {Promise<import('firebase/analytics').Analytics | null> | null} */
let analyticsPromise = null;
/** @type {((name: string, params?: Record<string, unknown>) => void) | null} */
let testLogger = null;
/** @type {string | null} */
let lastTrackedScheduleSignature = null;
/** @type {string | null} */
let lastTrackedScreen = null;

function measurementId() {
  return String(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '').trim();
}

export function isAnalyticsConfigured() {
  return isValidGaMeasurementId(measurementId());
}

/**
 * @param {Record<string, unknown>|null|undefined} params
 * @returns {Record<string, unknown>|undefined}
 */
export function sanitizeAnalyticsParams(params) {
  if (!params || typeof params !== 'object') return undefined;
  /** @type {Record<string, unknown>} */
  const safe = {};
  for (const [key, value] of Object.entries(params)) {
    if (!SAFE_PARAM_KEYS.has(key) || BLOCKED_PARAM_KEYS.test(key)) continue;
    if (value == null || value === '') continue;
    if (typeof value === 'string' && value.length > 40) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
      safe[key] = value;
    }
  }
  return Object.keys(safe).length ? safe : undefined;
}

export function setAnalyticsTestLogger(logger) {
  testLogger = typeof logger === 'function' ? logger : null;
}

export function resetAnalyticsInstrumentation() {
  lastTrackedScheduleSignature = null;
  lastTrackedScreen = null;
}

async function resolveAnalytics() {
  if (analyticsInstance !== undefined) return analyticsInstance;
  if (!isAnalyticsConfigured() || typeof window === 'undefined') {
    analyticsInstance = null;
    return null;
  }
  try {
    analyticsInstance = getAnalytics(app);
    return analyticsInstance;
  } catch (syncError) {
    try {
      const supported = await isSupported();
      if (!supported) {
        analyticsInstance = null;
        return null;
      }
      analyticsInstance = getAnalytics(app);
      return analyticsInstance;
    } catch (error) {
      analyticsInstance = null;
      if (import.meta.env.DEV) {
        console.warn('[analytics] initialization skipped', error || syncError);
      }
      return null;
    }
  }
}

export function initAnalytics() {
  if (!analyticsPromise) {
    analyticsPromise = resolveAnalytics();
  }
  return analyticsPromise;
}

function emit(name, params) {
  const safeParams = sanitizeAnalyticsParams(params);
  if (testLogger) {
    testLogger(name, safeParams);
    return;
  }
  if (import.meta.env.MODE === 'test') {
    return;
  }
  initAnalytics()
    .then((instance) => {
      if (!instance) return;
      try {
        logEvent(instance, name, safeParams);
      } catch (error) {
        if (import.meta.env.DEV) {
          console.warn('[analytics] logEvent failed', error);
        }
      }
    })
    .catch((error) => {
      if (import.meta.env.DEV) {
        console.warn('[analytics] logEvent failed', error);
      }
    });
}

export function identifyAuthenticatedUser(uid) {
  const id = typeof uid === 'string' && uid.trim() ? uid.trim() : null;
  if (testLogger) return;
  if (import.meta.env.MODE === 'test') return;
  initAnalytics()
    .then((instance) => {
      if (!instance) return;
      try {
        setUserId(instance, id);
      } catch (error) {
        if (import.meta.env.DEV) {
          console.warn('[analytics] setUserId failed', error);
        }
      }
    })
    .catch((error) => {
      if (import.meta.env.DEV) {
        console.warn('[analytics] setUserId failed', error);
      }
    });
}

export function resetAnalyticsUser() {
  identifyAuthenticatedUser(null);
}

export function trackSignUp(params = {}) {
  emit(ANALYTICS_EVENTS.SIGN_UP, { method: 'google', ...params });
}

export function trackTaskCreated(params = {}) {
  emit(ANALYTICS_EVENTS.CREATE_TASK, params);
}

export function trackProjectCreated(params = {}) {
  emit(ANALYTICS_EVENTS.CREATE_PROJECT, params);
}

export function trackCalendarConnected(params = {}) {
  emit(ANALYTICS_EVENTS.CONNECT_CALENDAR, params);
}

export function trackScheduleGenerated(params = {}) {
  emit(ANALYTICS_EVENTS.GENERATE_SCHEDULE, params);
}

/**
 * Counts unique TASK blocks vs unscheduled tasks. Never includes titles.
 * @param {{ timeline?: { blocks?: Array<{ type?: string, taskId?: string }> }, unscheduledTasks?: unknown[] } | null | undefined} result
 * @param {number} taskCount
 */
export function scheduleAggregateParams(result, taskCount) {
  const scheduledIds = new Set(
    (result?.timeline?.blocks ?? [])
      .filter((block) => block?.type === 'TASK' && block.taskId)
      .map((block) => block.taskId),
  );
  return {
    task_count: Number.isFinite(taskCount) ? taskCount : 0,
    scheduled_task_count: scheduledIds.size,
    unscheduled_task_count: Array.isArray(result?.unscheduledTasks) ? result.unscheduledTasks.length : 0,
  };
}

/**
 * Fire generate_schedule once per distinct scheduler input signature.
 * @param {string} signature
 * @param {Record<string, unknown>} params
 * @returns {boolean} whether an event was emitted
 */
export function trackScheduleGeneratedOnce(signature, params = {}) {
  const key = typeof signature === 'string' ? signature : '';
  if (!key || key === lastTrackedScheduleSignature) return false;
  lastTrackedScheduleSignature = key;
  trackScheduleGenerated(params);
  return true;
}

export function trackTaskCompleted(params = {}) {
  emit(ANALYTICS_EVENTS.COMPLETE_TASK, params);
}

export function trackFocusSessionStarted(params = {}) {
  emit(ANALYTICS_EVENTS.START_FOCUS_SESSION, params);
}

export function trackFocusSessionCompleted(params = {}) {
  emit(ANALYTICS_EVENTS.COMPLETE_FOCUS_SESSION, params);
}

/**
 * Canonical Pomodoro focus start: one event per newly started focus sessionId.
 * Resume (same sessionId) and hydrated in-progress sessions do not count.
 */
export function shouldEmitFocusSessionStart({
  isRunning,
  status,
  sessionType,
  phase,
  sessionId,
  sessionStartedAt,
  lastTrackedSessionId,
  lastTrackedSessionStartedAt,
  hydratedSessionId,
  hydratedSessionStartedAt,
} = {}) {
  const running = status === 'running' || isRunning === true;
  const focus = (phase || sessionType) === 'focus';
  const id = sessionId || sessionStartedAt;
  if (!running || !focus || !id) return false;
  if (sessionId && (hydratedSessionId === sessionId || lastTrackedSessionId === sessionId)) {
    return false;
  }
  if (!sessionId && (hydratedSessionStartedAt === sessionStartedAt || lastTrackedSessionStartedAt === sessionStartedAt)) {
    return false;
  }
  return true;
}

export function shouldEmitFocusSessionComplete({
  outcome,
  lastTrackedSessionId,
} = {}) {
  if (!outcome?.sessionId) return false;
  if (outcome.skipped) return false;
  if (outcome.outcome && outcome.outcome !== 'completed') return false;
  const phase = outcome.phase || outcome.sessionType;
  if (phase && phase !== 'focus') return false;
  if (lastTrackedSessionId === outcome.sessionId) return false;
  return true;
}

const SCREEN_BY_ROOT = {
  '': 'home',
  tasks: 'tasks',
  plan: 'today',
  timetable: 'timetable',
  pomodoro: 'pomodoro',
  search: 'search',
  settings: 'settings',
  connections: 'connections',
  stats: 'stats',
  review: 'review',
  auth: 'auth',
};

const LOOKS_LIKE_ID = /[0-9]/;

/**
 * Stable SPA screen names. Dynamic IDs are never included.
 * @param {string} pathname
 * @param {{ unauthenticated?: boolean }} [options]
 */
export function screenNameFromPathname(pathname, { unauthenticated = false } = {}) {
  const path = String(pathname || '/').split('?')[0];
  const parts = path.split('/').filter(Boolean);
  if (unauthenticated && parts[0] !== 'auth') return 'login';
  if (parts.length === 0) return 'home';
  const root = parts[0];
  if (root === 'settings' && parts[1] === 'shortcuts') return 'settings_shortcuts';
  if (root === 'settings' && parts[1] === 'help') return 'settings_help';
  if (root === 'tasks' && parts[1] === 'project') return 'project';
  if (SCREEN_BY_ROOT[root]) return SCREEN_BY_ROOT[root];
  if (LOOKS_LIKE_ID.test(root) || root.length > 32) return 'unknown';
  return root.replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'unknown';
}

export function trackScreenView(screenName) {
  const screen = String(screenName || '').trim().slice(0, 40);
  if (!screen || screen === lastTrackedScreen) return false;
  lastTrackedScreen = screen;
  emit(ANALYTICS_EVENTS.SCREEN_VIEW, {
    firebase_screen: screen,
    firebase_screen_class: 'zentime',
  });
  return true;
}
