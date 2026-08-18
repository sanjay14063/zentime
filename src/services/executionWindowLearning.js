/**
 * Execution Window Learning — Phase 3.
 *
 * Derives slot performance from completion history:
 * - completion rate (started vs finished in a window)
 * - slip rate (delays, skips, reschedules)
 * - duration accuracy (estimated vs actual)
 *
 * Deterministic, explainable, no ML.
 */

/** @typedef {import('../execution/scheduling/slotQuality.js').ExecutionWindowProfile} ExecutionWindowProfile */

export const EXECUTION_TIME_WINDOWS = [
  { start: 6, end: 9, startTime: '6:00', endTime: '9:00' },
  { start: 9, end: 12, startTime: '9:00', endTime: '12:00' },
  { start: 12, end: 14, startTime: '12:00', endTime: '14:00' },
  { start: 14, end: 17, startTime: '14:00', endTime: '17:00' },
  { start: 17, end: 20, startTime: '17:00', endTime: '20:00' },
];

export const MIN_EXECUTION_WINDOW_SAMPLES = 5;

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * @param {unknown} value
 * @returns {Date|null}
 */
function parseDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * @param {Date} date
 */
function findWindowForDate(date) {
  const hour = date.getHours();
  return EXECUTION_TIME_WINDOWS.find((window) => hour >= window.start && hour < window.end) ?? null;
}

/**
 * @param {string} dayOfWeek
 * @param {{ start: number, end: number }} window
 */
function profileKey(dayOfWeek, window) {
  return `${dayOfWeek}_${window.start}_${window.end}`;
}

/**
 * @param {Object} params
 * @param {Array<Record<string, unknown>>} [params.tasks]
 * @param {Array<Record<string, unknown>>} [params.pomodoroSessions]
 * @param {string} [params.userId]
 * @returns {ExecutionWindowProfile[]}
 */
export function calculateExecutionWindowProfiles({
  tasks = [],
  pomodoroSessions = [],
  userId = '',
} = {}) {
  /** @type {Map<string, { dayOfWeek: string, window: typeof EXECUTION_TIME_WINDOWS[0], started: number, completed: number, slipped: number, durationErrors: number[] }>} */
  const buckets = new Map();

  const ensureBucket = (dayOfWeek, window) => {
    const key = profileKey(dayOfWeek, window);
    if (!buckets.has(key)) {
      buckets.set(key, {
        dayOfWeek,
        window,
        started: 0,
        completed: 0,
        slipped: 0,
        durationErrors: [],
      });
    }
    return buckets.get(key);
  };

  const recordStart = (date, task, slipped = false) => {
    const window = findWindowForDate(date);
    if (!window) return;

    const dayOfWeek = DAY_NAMES[date.getDay()];
    const bucket = ensureBucket(dayOfWeek, window);
    bucket.started += 1;

    if (task?.completed || task?.status === 'completed') {
      bucket.completed += 1;
    }
    if (slipped) {
      bucket.slipped += 1;
    }
  };

  for (const task of tasks) {
    const startDate = parseDate(
      task.last_started_at
      ?? task.lastStartedAt
      ?? task.started_at
      ?? task.startedAt
      ?? task.start_time
      ?? task.startTime
    );

    if (!startDate) continue;

    const delayed = Number(task.delayed_count ?? task.delayedCount ?? 0) > 0;
    const missed = Number(task.missed_count ?? task.missedCount ?? 0) > 0;
    const slipped = delayed || missed || task.needs_reschedule === true || task.status === 'skipped';

    recordStart(startDate, task, slipped);

    const estimate = Number(task.estimatedDuration ?? task.estimated_duration ?? 0);
    const actual = Number(
      task.lastActualDuration
      ?? task.last_actual_duration
      ?? task.averageActualDuration
      ?? task.average_actual_duration
      ?? 0
    );

    if (estimate > 0 && actual > 0) {
      const window = findWindowForDate(startDate);
      if (window) {
        const bucket = ensureBucket(DAY_NAMES[startDate.getDay()], window);
        bucket.durationErrors.push(Math.abs(actual - estimate) / estimate);
      }
    }
  }

  /** @type {Map<string, number>} */
  const taskEstimates = new Map(
    tasks
      .filter((task) => task.id)
      .map((task) => [
        String(task.id),
        Number(task.estimatedDuration ?? task.estimated_duration ?? 0),
      ])
  );

  for (const session of pomodoroSessions) {
    if (session.sessionType && session.sessionType !== 'focus') continue;
    if (session.completed === false || session.skipped) continue;

    const sessionDate = parseDate(session.createdAt ?? session.completedAt);
    if (!sessionDate) continue;

    const window = findWindowForDate(sessionDate);
    if (!window) continue;

    const dayOfWeek = DAY_NAMES[sessionDate.getDay()];
    const bucket = ensureBucket(dayOfWeek, window);
    bucket.started += 1;
    bucket.completed += 1;

    const taskId = session.taskId ? String(session.taskId) : null;
    const estimate = taskId ? taskEstimates.get(taskId) ?? 0 : 0;
    const actual = Number(session.actualDurationMinutes ?? session.duration ?? 0);

    if (estimate > 0 && actual > 0) {
      bucket.durationErrors.push(Math.abs(actual - estimate) / estimate);
    }
  }

  return [...buckets.values()]
    .filter((bucket) => bucket.started > 0)
    .map((bucket) => {
      const completionRate = bucket.completed / bucket.started;
      const slipRate = bucket.slipped / bucket.started;
      const avgDurationError = bucket.durationErrors.length > 0
        ? bucket.durationErrors.reduce((sum, value) => sum + value, 0) / bucket.durationErrors.length
        : 0.35;
      const durationAccuracy = clamp(1 - avgDurationError, 0, 1);

      const performanceScore = clamp(
        Math.round(completionRate * 55 + (1 - slipRate) * 30 + durationAccuracy * 15),
        0,
        100
      );

      return {
        dayOfWeek: bucket.dayOfWeek,
        startTime: bucket.window.startTime,
        endTime: bucket.window.endTime,
        completionRate: Math.round(completionRate * 100) / 100,
        slipRate: Math.round(slipRate * 100) / 100,
        durationAccuracy: Math.round(durationAccuracy * 100) / 100,
        performanceScore,
        sampleSize: bucket.started,
        userId,
      };
    });
}

/**
 * @param {ExecutionWindowProfile} profile
 * @returns {number} 0–100
 */
export function executionPerformanceToQuality(profile) {
  return clamp(Number(profile.performanceScore ?? 0), 0, 100);
}
