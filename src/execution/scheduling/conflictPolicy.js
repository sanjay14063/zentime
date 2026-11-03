/**
 * Maps existing commitment rigidity onto scheduler conflict policy.
 *
 * Firestore / UI continue to store `rigidityLevel`:
 *   hard | protected | fixed  → fixed
 *   preferred | semi-flexible → preferred
 *   soft | flexible           → flexible
 *
 * Missing values default to fixed so existing commitments do not become movable.
 */

export const CONFLICT_POLICY = {
  FIXED: 'fixed',
  PREFERRED: 'preferred',
  FLEXIBLE: 'flexible',
};

const FIXED_VALUES = new Set(['hard', 'protected', 'fixed', true]);
const PREFERRED_VALUES = new Set(['preferred', 'semi-flexible']);
const FLEXIBLE_VALUES = new Set(['soft', 'flexible', false]);

export function isGoogleCalendarSource(value) {
  const source = String(value ?? '').toLowerCase();
  return source === 'google_calendar'
    || source === 'calendar'
    || source.includes('google');
}

export function isMicrosoftCalendarSource(value) {
  const source = String(value ?? '').toLowerCase();
  return source === 'microsoft_calendar'
    || source === 'outlook'
    || source.includes('microsoft')
    || source.includes('outlook');
}

export function isExternalCalendarSource(value) {
  return isGoogleCalendarSource(value) || isMicrosoftCalendarSource(value);
}

export function calendarProviderLabel(value) {
  if (isMicrosoftCalendarSource(value)) return 'Outlook';
  if (isGoogleCalendarSource(value)) return 'Google Calendar';
  return 'Calendar';
}

export function calendarProviderKey(value) {
  if (isMicrosoftCalendarSource(value)) return 'microsoft';
  if (isGoogleCalendarSource(value)) return 'google';
  return null;
}

export function calendarEventPhrase(value) {
  if (isMicrosoftCalendarSource(value)) return 'an Outlook calendar event';
  if (isGoogleCalendarSource(value)) return 'a Google Calendar event';
  return 'an external calendar event';
}

export function resolveConflictPolicy(raw = {}) {
  const category = String(raw.category ?? raw.type ?? '').toLowerCase();
  const sourceType = String(raw.sourceType ?? raw.source ?? '').toLowerCase();

  if (
    isExternalCalendarSource(sourceType)
    || category === 'calendar'
  ) {
    return CONFLICT_POLICY.FIXED;
  }

  if (category === 'sleep') {
    return CONFLICT_POLICY.FIXED;
  }

  const rigidity = raw.conflictPolicy ?? raw.rigidityLevel ?? raw.isHard;

  if (FIXED_VALUES.has(rigidity) || rigidity === 'true') {
    return CONFLICT_POLICY.FIXED;
  }
  if (PREFERRED_VALUES.has(rigidity)) {
    return CONFLICT_POLICY.PREFERRED;
  }
  if (FLEXIBLE_VALUES.has(rigidity) || rigidity === 'false') {
    return CONFLICT_POLICY.FLEXIBLE;
  }

  return CONFLICT_POLICY.FIXED;
}

/**
 * Persistable rigidityLevel for new/updated user commitments.
 *
 * @param {unknown} value
 * @returns {'hard'|'preferred'|'soft'}
 */
export function normalizeRigidityLevel(value) {
  const policy = resolveConflictPolicy({ rigidityLevel: value });
  if (policy === CONFLICT_POLICY.PREFERRED) return 'preferred';
  if (policy === CONFLICT_POLICY.FLEXIBLE) return 'soft';
  return 'hard';
}

/**
 * @param {Record<string, unknown>|null|undefined} commitment
 * @returns {boolean}
 */
export function isCalendarCommitment(commitment) {
  return String(commitment?.category ?? '').toLowerCase() === 'calendar'
    || isExternalCalendarSource(commitment?.sourceType)
    || isExternalCalendarSource(commitment?.source);
}

/**
 * @param {number} minutes
 * @returns {string}
 */
export function formatClock(minutes) {
  const wrapped = ((Number(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const period = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  if (mins === 0) return `${hour12}:00 ${period}`;
  return `${hour12}:${String(mins).padStart(2, '0')} ${period}`;
}

/**
 * @param {number} startMinutes
 * @param {number} endMinutes
 * @returns {string}
 */
export function formatClockRange(startMinutes, endMinutes) {
  return `${formatClock(startMinutes)}–${formatClock(endMinutes)}`;
}

/**
 * @param {number} minutes
 * @returns {string}
 */
export function formatDurationPhrase(minutes) {
  const value = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(value / 60);
  const mins = value % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins} minute${mins === 1 ? '' : 's'}`;
}

/**
 * Deterministic identity for one logical overlap (object pair + interval).
 * Date is excluded so the same recurring pair is not reported once per weekday.
 *
 * Timetable expansions use `{parentId}_{0-6}` and overnight splits use `{id}--dN`.
 *
 * @param {unknown} id
 * @returns {string}
 */
export function canonicalConstraintPartyId(id) {
  return String(id ?? '')
    .replace(/--d\d+$/, '')
    .replace(/_[0-6]$/, '');
}

/**
 * Deterministic identity for one logical overlap (object pair + interval).
 *
 * @param {object} conflict
 * @returns {string}
 */
export function constraintConflictId(conflict = {}) {
  const left = canonicalConstraintPartyId(conflict.commitmentId ?? conflict.taskId ?? '');
  const right = canonicalConstraintPartyId(conflict.calendarEventId ?? conflict.overlappingId ?? '');
  const pair = [left, right].filter(Boolean).sort().join('|');
  const start = Number.isFinite(Number(conflict.startMinutes)) ? Number(conflict.startMinutes) : '';
  const end = Number.isFinite(Number(conflict.endMinutes)) ? Number(conflict.endMinutes) : '';
  return `${conflict.code ?? conflict.type ?? 'conflict'}:${pair}:${start}:${end}`;
}

/**
 * @param {object[]} conflicts
 * @returns {object[]}
 */
export function dedupeConstraintConflicts(conflicts = []) {
  const seen = new Set();
  const result = [];
  for (const conflict of conflicts) {
    if (!conflict) continue;
    const id = conflict.id || constraintConflictId(conflict);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({ ...conflict, id });
  }
  return result;
}

export function buildConstraintConflict({
  type,
  code,
  message,
  severity = 'medium',
  commitmentId,
  calendarEventId,
  overlappingId,
  taskId,
  dateKey,
  startMinutes,
  endMinutes,
  requiresUserDecision = false,
  previousStartMinutes,
  previousEndMinutes,
  previousDateKey,
  provider,
  sourceType,
  externalEventId,
  eventTitle,
  commitmentTitle,
  eventStartMinutes,
  eventEndMinutes,
  commitmentStartMinutes,
  commitmentEndMinutes,
  bothExternal = false,
}) {
  const record = {
    type,
    code,
    message,
    severity,
    requiresUserDecision,
    ...(commitmentId ? { commitmentId } : {}),
    ...(calendarEventId ? { calendarEventId } : {}),
    ...(overlappingId ? { overlappingId } : {}),
    ...(taskId ? { taskId } : {}),
    ...(dateKey ? { dateKey } : {}),
    ...(Number.isFinite(startMinutes) ? { startMinutes } : {}),
    ...(Number.isFinite(endMinutes) ? { endMinutes } : {}),
    ...(Number.isFinite(previousStartMinutes) ? { previousStartMinutes } : {}),
    ...(Number.isFinite(previousEndMinutes) ? { previousEndMinutes } : {}),
    ...(previousDateKey ? { previousDateKey } : {}),
    ...(provider ? { provider } : {}),
    ...(sourceType ? { sourceType } : {}),
    ...(externalEventId ? { externalEventId } : {}),
    ...(eventTitle ? { eventTitle } : {}),
    ...(commitmentTitle ? { commitmentTitle } : {}),
    ...(Number.isFinite(eventStartMinutes) ? { eventStartMinutes } : {}),
    ...(Number.isFinite(eventEndMinutes) ? { eventEndMinutes } : {}),
    ...(Number.isFinite(commitmentStartMinutes) ? { commitmentStartMinutes } : {}),
    ...(Number.isFinite(commitmentEndMinutes) ? { commitmentEndMinutes } : {}),
    ...(bothExternal ? { bothExternal: true } : {}),
  };
  return { ...record, id: constraintConflictId(record) };
}

const USER_FACING_CONSTRAINT_CODES = new Set([
  'calendar.fixed_commitment_overlap',
  'calendar.commitment_no_slot',
  'calendar.commitment_relocated',
  'commitment.fixed_overlap',
  'commitment.no_slot',
]);

/**
 * Ordinary task placement after a fixed block is an explanation, not a warning.
 * Surface only overlaps and moves that need attention or changed a commitment.
 *
 * @param {object|null|undefined} conflict
 * @returns {boolean}
 */
export function isUserFacingConstraintWarning(conflict) {
  if (!conflict) return false;
  if (conflict.bothExternal) return false;
  if (conflict.code === 'fixed.task_rescheduled') return false;
  if (conflict.type === 'calendar-task' && !conflict.requiresUserDecision) return false;
  if (conflict.requiresUserDecision) return true;
  return USER_FACING_CONSTRAINT_CODES.has(String(conflict.code ?? ''));
}

/**
 * Keep the first copy of each user-visible warning message.
 * @param {Array<{ message?: string }>} warnings
 * @returns {Array<{ message?: string }>}
 */
export function uniqueScheduleWarnings(warnings = []) {
  const seen = new Set();
  const unique = [];
  for (const warning of warnings) {
    const message = String(warning?.message ?? '').trim();
    if (!message || seen.has(message)) continue;
    seen.add(message);
    unique.push(warning);
  }
  return unique;
}
