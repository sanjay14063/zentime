/**
 * Normalize focus / pomodoro session durations for analytics.
 *
 * Guards against corrupt values (seconds stored as minutes, runaway wall-clock
 * logging, or bad task estimates feeding the timer).
 */

/** Max minutes counted toward stats for a single session. */
export const MAX_SESSION_DURATION_MINUTES = 240;

/** Max minutes for a Focus Mode timer bout. */
export const MAX_FOCUS_TIMER_MINUTES = 180;

/** Default when duration is missing. */
export const DEFAULT_SESSION_MINUTES = 25;

/**
 * @param {number|string|null|undefined} value
 * @returns {number|null}
 */
export function parseDurationMinutes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * @param {Record<string, unknown>} session
 * @returns {number}
 */
export function normalizeSessionDurationMinutes(session = {}) {
  const raw = parseDurationMinutes(session.actualDurationMinutes)
    ?? parseDurationMinutes(session.duration)
    ?? DEFAULT_SESSION_MINUTES;

  // Legacy bad rows: seconds stored in `duration` (e.g. 1500 for a 25-min session).
  if (raw > MAX_SESSION_DURATION_MINUTES && raw <= MAX_SESSION_DURATION_MINUTES * 60) {
    const asSeconds = Math.round(raw / 60);
    if (asSeconds >= 1 && asSeconds <= MAX_SESSION_DURATION_MINUTES) {
      return asSeconds;
    }
  }

  return Math.min(raw, MAX_SESSION_DURATION_MINUTES);
}

/**
 * @param {number|string|null|undefined} estimatedMinutes
 * @param {number} [fallback=DEFAULT_FOCUS_TIMER_MINUTES]
 * @returns {number}
 */
export function clampFocusTimerMinutes(
  estimatedMinutes,
  fallback = DEFAULT_SESSION_MINUTES,
) {
  const parsed = parseDurationMinutes(estimatedMinutes) ?? fallback;
  return Math.max(5, Math.min(parsed, MAX_FOCUS_TIMER_MINUTES));
}

/**
 * @param {string|null|undefined} projectId
 * @param {Map<string, { name?: string }>|Record<string, { name?: string }>} [projects]
 * @returns {string}
 */
export function resolveProjectDisplayName(projectId, projects) {
  if (!projectId) return 'General';

  if (projects instanceof Map) {
    const name = projects.get(projectId)?.name;
    if (name) return name;
  } else if (projects && typeof projects === 'object') {
    const name = projects[projectId]?.name;
    if (name) return name;
  }

  return 'Unknown project';
}

/**
 * @param {Array<Record<string, unknown>>} sessions
 * @param {Array<{ id: string, projectId?: string|null, project?: string|null }>} tasks
 * @param {Map<string, { name?: string }>|Record<string, { name?: string }>} [projects]
 * @param {{ limit?: number }} [options]
 * @returns {Array<{ id: string, name: string, minutes: number }>}
 */
export function computeProjectTime(sessions, tasks, projects, { limit = 5 } = {}) {
  const taskProject = new Map(
    tasks.map((t) => [t.id, t.projectId || t.project || null]),
  );

  /** @type {Record<string, { id: string, name: string, minutes: number }>} */
  const byProject = {};

  sessions
    .filter((s) => s.completed !== false && !s.skipped)
    .forEach((s) => {
      const projectId = s.taskId ? taskProject.get(s.taskId) : null;
      const key = projectId || 'general';
      const name = resolveProjectDisplayName(projectId, projects);
      const minutes = normalizeSessionDurationMinutes(s);

      if (!byProject[key]) {
        byProject[key] = { id: key, name, minutes: 0 };
      }
      byProject[key].minutes += minutes;
    });

  return Object.values(byProject)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, limit);
}

/**
 * Format minutes for display in stats (e.g. 90 → "1.5h", 45 → "45m").
 *
 * @param {number} minutes
 * @returns {string}
 */
export function formatFocusHoursLabel(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 10) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours)}h`;
}
