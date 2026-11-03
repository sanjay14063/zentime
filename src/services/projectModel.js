/**
 * Project model helpers — Firestore shape, defaults, normalization.
 */

export const PROJECT_PRIORITIES = /** @type {const} */ (['low', 'medium', 'high']);
export const SCHEDULING_PREFERENCES = /** @type {const} */ (['flexible', 'deadline-focused']);

export const PROJECT_ICON_OPTIONS = [
  { value: '', label: 'None' },
  { value: '📚', label: 'Study' },
  { value: '💼', label: 'Work' },
  { value: '🏋️', label: 'Fitness' },
  { value: '🎓', label: 'School' },
  { value: '🧪', label: 'Research' },
  { value: '🏠', label: 'Personal' },
  { value: '✈️', label: 'Travel' },
  { value: '🎨', label: 'Creative' },
  { value: '💡', label: 'Ideas' },
];

export const PROJECT_COLOR_OPTIONS = [
  '#6a82fb', '#8d70fe', '#4CAF50', '#FF9800', '#E91E63',
  '#9C27B0', '#607D8B', '#795548', '#FF5722', '#00BCD4',
];

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_WEEKLY_MINUTES = 40 * 60;

/**
 * @param {unknown} value
 * @returns {'low' | 'medium' | 'high'}
 */
export function normalizeProjectPriority(value) {
  const v = String(value ?? 'medium').toLowerCase();
  if (PROJECT_PRIORITIES.includes(/** @type {'low' | 'medium' | 'high'} */ (v))) {
    return /** @type {'low' | 'medium' | 'high'} */ (v);
  }
  return 'medium';
}

/**
 * @param {unknown} value
 * @returns {'flexible' | 'deadline-focused'}
 */
export function normalizeSchedulingPreference(value) {
  const v = String(value ?? 'flexible').toLowerCase();
  if (v === 'deadline-focused' || v === 'deadline_focused' || v === 'deadlinefocused') {
    return 'deadline-focused';
  }
  return 'flexible';
}

/**
 * @param {unknown} minutes
 * @returns {number|null}
 */
export function normalizeWeeklyTimeTargetMinutes(minutes) {
  if (minutes == null || minutes === '') return null;
  const n = Number(minutes);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(MAX_WEEKLY_MINUTES, Math.round(n));
}

/**
 * @param {unknown} raw
 * @returns {Array<{ dayOfWeek: number, startMinutes: number, endMinutes: number }>|null}
 */
export function normalizePreferredWorkingTimes(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  /** @type {Array<{ dayOfWeek: number, startMinutes: number, endMinutes: number }>} */
  const out = [];
  for (const entry of raw) {
    const dayOfWeek = Number(entry?.dayOfWeek);
    const startMinutes = Number(entry?.startMinutes);
    const endMinutes = Number(entry?.endMinutes);
    if (!Number.isFinite(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) continue;
    if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes)) continue;
    if (endMinutes <= startMinutes) continue;
    out.push({ dayOfWeek, startMinutes, endMinutes });
  }
  return out.length > 0 ? out : null;
}

/**
 * @param {unknown} raw
 * @returns {{ priority?: number, estimatedDuration?: number, difficulty?: string }|null}
 */
export function normalizeDefaultTaskSettings(raw) {
  if (!raw || typeof raw !== 'object') return null;
  /** @type {{ priority?: number, estimatedDuration?: number, difficulty?: string }} */
  const settings = {};
  if (raw.priority != null) {
    const p = Number(raw.priority);
    if (Number.isFinite(p) && p >= 1 && p <= 5) settings.priority = Math.round(p);
  }
  if (raw.estimatedDuration != null) {
    const d = Number(raw.estimatedDuration);
    if (Number.isFinite(d) && d > 0) settings.estimatedDuration = Math.round(d);
  }
  if (raw.difficulty === 'low' || raw.difficulty === 'medium' || raw.difficulty === 'high') {
    settings.difficulty = raw.difficulty;
  }
  return Object.keys(settings).length > 0 ? settings : null;
}

/**
 * @param {Record<string, unknown>} raw
 * @returns {Record<string, unknown>}
 */
export function normalizeProjectFromDb(raw = {}) {
  const deadline = raw.deadline ? String(raw.deadline) : null;

  return {
    id: String(raw.id ?? ''),
    userId: raw.userId ? String(raw.userId) : undefined,
    name: String(raw.name ?? raw.title ?? 'Untitled project').trim() || 'Untitled project',
    description: raw.description ? String(raw.description).trim() : null,
    color: raw.color ? String(raw.color) : null,
    icon: raw.icon ? String(raw.icon) : null,
    priority: normalizeProjectPriority(raw.priority),
    deadline,
    weeklyTimeTargetMinutes: normalizeWeeklyTimeTargetMinutes(raw.weeklyTimeTargetMinutes),
    preferredWorkingTimes: normalizePreferredWorkingTimes(raw.preferredWorkingTimes),
    schedulingPreference: normalizeSchedulingPreference(raw.schedulingPreference),
    defaultTaskSettings: normalizeDefaultTaskSettings(raw.defaultTaskSettings),
    executionMode: String(raw.executionMode || 'independent').toLowerCase() === 'sequential'
      ? 'sequential'
      : 'independent',
    archived: raw.archived === true,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

/**
 * @param {Record<string, unknown>} project
 * @param {string} userId
 * @returns {Record<string, unknown>}
 */
export function serializeProjectForDb(project, userId) {
  const name = String(project.name ?? '').trim();
  if (!name) throw new Error('Project name is required');
  if (name.length > MAX_NAME_LENGTH) {
    throw new Error(`Project name must be ${MAX_NAME_LENGTH} characters or fewer`);
  }

  const description = project.description ? String(project.description).trim() : null;
  if (description && description.length > MAX_DESCRIPTION_LENGTH) {
    throw new Error(`Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`);
  }

  return {
    userId,
    name,
    description: description || null,
    color: project.color ? String(project.color) : null,
    icon: project.icon ? String(project.icon) : null,
    priority: normalizeProjectPriority(project.priority),
    deadline: project.deadline ? String(project.deadline) : null,
    weeklyTimeTargetMinutes: normalizeWeeklyTimeTargetMinutes(project.weeklyTimeTargetMinutes),
    preferredWorkingTimes: normalizePreferredWorkingTimes(project.preferredWorkingTimes),
    schedulingPreference: normalizeSchedulingPreference(project.schedulingPreference),
    defaultTaskSettings: normalizeDefaultTaskSettings(project.defaultTaskSettings),
    executionMode: project.executionMode === 'sequential' ? 'sequential' : 'independent',
    archived: project.archived === true,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * @param {'low' | 'medium' | 'high'} priority
 * @returns {string}
 */
export function formatProjectPriorityLabel(priority) {
  const map = { low: 'Low priority', medium: 'Medium priority', high: 'High priority' };
  return map[normalizeProjectPriority(priority)] ?? 'Medium priority';
}

/**
 * @param {string|null|undefined} deadline ISO date or YYYY-MM-DD
 * @returns {string|null}
 */
export function formatProjectDeadlineLabel(deadline) {
  if (!deadline) return null;
  const date = new Date(deadline.includes('T') ? deadline : `${deadline}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * @param {number|null|undefined} minutes
 * @returns {string|null}
 */
export function formatWeeklyTargetLabel(minutes) {
  if (minutes == null || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m/week`;
  if (m === 0) return `${h}h/week`;
  return `${h}h ${m}m/week`;
}

/**
 * Project priority as numeric boost for task priority (1–5 scale).
 * @param {'low' | 'medium' | 'high'} priority
 * @returns {number}
 */
export function projectPriorityToNumeric(priority) {
  const map = { low: 2, medium: 3, high: 4 };
  return map[normalizeProjectPriority(priority)] ?? 3;
}

/**
 * Deadline-focused scheduling boost (0–1) based on days until project deadline.
 * @param {string|null|undefined} deadline
 * @param {Date|string} [now]
 * @returns {number}
 */
export function projectDeadlineFocusBoost(deadline, now = new Date()) {
  if (!deadline) return 0;
  const date = new Date(deadline.includes('T') ? deadline : `${deadline}T23:59:59`);
  if (Number.isNaN(date.getTime())) return 0;
  const current = now instanceof Date ? now : new Date(now);
  const daysUntil = Math.ceil((date.getTime() - current.getTime()) / 86_400_000);
  if (daysUntil < 0) return 1;
  if (daysUntil === 0) return 0.95;
  if (daysUntil <= 3) return 0.85;
  if (daysUntil <= 7) return 0.65;
  if (daysUntil <= 14) return 0.4;
  if (daysUntil <= 30) return 0.2;
  return 0.05;
}

/**
 * @param {Record<string, unknown>|null|undefined} project
 * @returns {string[]}
 */
export function buildProjectSummaryParts(project) {
  if (!project) return [];
  /** @type {string[]} */
  const parts = [];
  parts.push(formatProjectPriorityLabel(project.priority));
  const due = formatProjectDeadlineLabel(project.deadline);
  if (due) parts.push(`Due ${due}`);
  const weekly = formatWeeklyTargetLabel(project.weeklyTimeTargetMinutes);
  if (weekly) parts.push(weekly);
  return parts;
}
