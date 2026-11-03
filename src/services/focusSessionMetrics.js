import {
  interpretDurationMinutes,
  resolveSessionProjectId,
  selectFocusSessions,
} from './focusSessionRecord.js';

/** Max minutes counted toward stats for a single session. */
export const MAX_SESSION_DURATION_MINUTES = 240;

/** Max minutes for a Focus Mode timer bout. */
export const MAX_FOCUS_TIMER_MINUTES = 180;

/** Default when a live timer has no estimate — not used for historical totals. */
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
  const minutes = interpretDurationMinutes(session);
  if (!(minutes > 0)) return 0;
  return Math.min(minutes, MAX_SESSION_DURATION_MINUTES);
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
  if (!projectId) return 'No project';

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
  /** @type {Record<string, { id: string, name: string, minutes: number }>} */
  const byProject = {};

  selectFocusSessions(sessions).sessions.forEach((entry) => {
    const projectId = resolveSessionProjectId(entry.record, tasks);
    const key = projectId || 'unassigned';
    const name = resolveProjectDisplayName(projectId, projects);

    if (!byProject[key]) {
      byProject[key] = { id: key, name, minutes: 0 };
    }
    byProject[key].minutes += entry.minutes;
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
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  if (hours <= 0) return `${rem}m`;
  if (rem === 0) return hours === 1 ? '1h' : `${hours}h`;
  return `${hours}h ${rem}m`;
}
