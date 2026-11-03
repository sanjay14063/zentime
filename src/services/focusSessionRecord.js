/**
 * Canonical interpretation of `pomodoro_sessions` records.
 *
 * Every reader that counts focus sessions or focus time goes through
 * {@link selectFocusSessions}, so Insights, the Pomodoro page, the weekly review,
 * project time, and execution-window learning all agree.
 *
 * A record is a countable completed focus session only when it has:
 * - an explicit focus phase (`phase` or `sessionType` === 'focus'),
 * - an explicit completion signal (`status`/`outcome` === 'completed' or `completed === true`)
 *   and no interruption or skip flag,
 * - a parseable completion timestamp (`completedAt`, else `createdAt`), and
 * - a recorded duration inside the bounds below. Configured length is never substituted
 *   for a missing or invalid duration.
 *
 * Tiers:
 * - verified: written by the current store — has `sessionId`, an explicit completed
 *   status/outcome, and `elapsedMs` (active time, pauses excluded).
 * - legacy: older rows written by `addDoc` without `sessionId`. The legacy Pomodoro timer
 *   wrote `{ sessionType, duration, completed: !skipped, createdAt }` only when its countdown
 *   reached zero, so `duration` (configured minutes) equals active focus time for those rows.
 *   FocusMode rows from release 9102d30 carry `sessionType: 'focus'` and a duration clamped to
 *   the planned length; they follow the same rule.
 *
 * Excluded legacy shapes (reported as unverifiable, never counted):
 * - rows without an explicit phase, e.g. early FocusMode rows whose `duration` was
 *   wall-clock time including pauses;
 * - rows without an explicit completion signal;
 * - rows without a parseable timestamp, or with `completionTimeKnown === false`;
 * - minute durations outside (0, {@link MAX_LEGACY_DURATION_MINUTES}], or millisecond
 *   durations outside (0, {@link MAX_FOCUS_DURATION_MS}].
 *
 * Deduplication:
 * - records with `sessionId` are keyed by it (never by the Firestore document id, which is
 *   unique per `addDoc` row and would hide duplicates);
 * - legacy records without `sessionId` are keyed by the exact completion timestamp to the
 *   millisecond plus task id. The legacy timer re-wrote its last session on every reload with
 *   an identical `createdAt` but a duration read from the settings at write time, so duration
 *   is deliberately not part of the key. Distinct sessions never share a millisecond timestamp.
 * - among duplicates a verified record wins over a legacy one, then the shorter duration.
 *
 * Calendar rules: a session belongs to the local day it completed (stored `localDateKey`
 * when present), so a session crossing midnight counts on the later day. Weeks start Monday.
 */
import { addDaysToDateKey, toLocalDateKey } from '../execution/utils/dates.js';

export const FOCUS_SESSION_STATUS = {
  COMPLETED: 'completed',
  INTERRUPTED: 'interrupted',
};

export const FOCUS_SESSION_PHASE = {
  FOCUS: 'focus',
  SHORT_BREAK: 'shortBreak',
  LONG_BREAK: 'longBreak',
};

export const MAX_FOCUS_DURATION_MS = 4 * 60 * 60 * 1000;
export const MAX_LEGACY_DURATION_MINUTES = MAX_FOCUS_DURATION_MS / 60_000;
export const MIN_INTERRUPT_PERSIST_MS = 1000;
export const COMPLETION_TOLERANCE_MS = 250;

export const FOCUS_RECORD_TIER = {
  VERIFIED: 'verified',
  LEGACY: 'legacy',
};

export const FOCUS_RECORD_EXCLUSION = {
  BREAK: 'break',
  INTERRUPTED: 'interrupted',
  SKIPPED: 'skipped',
  NOT_COMPLETED: 'not_completed',
  UNKNOWN_PHASE: 'unknown_phase',
  UNKNOWN_COMPLETION: 'unknown_completion',
  UNKNOWN_COMPLETION_TIME: 'unknown_completion_time',
  MISSING_TIMESTAMP: 'missing_timestamp',
  INVALID_DURATION: 'invalid_duration',
};

const ATTEMPT_EXCLUSIONS = new Set([
  FOCUS_RECORD_EXCLUSION.INTERRUPTED,
  FOCUS_RECORD_EXCLUSION.SKIPPED,
  FOCUS_RECORD_EXCLUSION.NOT_COMPLETED,
]);

/** Exclusions that mean "may be focus history, but cannot be verified". */
export const UNVERIFIABLE_EXCLUSIONS = new Set([
  FOCUS_RECORD_EXCLUSION.UNKNOWN_PHASE,
  FOCUS_RECORD_EXCLUSION.UNKNOWN_COMPLETION,
  FOCUS_RECORD_EXCLUSION.UNKNOWN_COMPLETION_TIME,
  FOCUS_RECORD_EXCLUSION.MISSING_TIMESTAMP,
  FOCUS_RECORD_EXCLUSION.INVALID_DURATION,
]);

export function parseSessionDate(value) {
  if (!value) return null;
  if (typeof value?.toDate === 'function') {
    const date = value.toDate();
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function clampDurationMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_FOCUS_DURATION_MS, Math.round(n));
}

/**
 * Interpret stored duration without inventing a 25-minute default.
 * Prefers explicit millisecond fields, then minutes, then legacy seconds-as-minutes.
 */
export function interpretDurationMs(session = {}) {
  const fromMs = clampDurationMs(
    session.elapsedMs
    ?? session.actualFocusDurationMs
    ?? session.durationMs,
  );
  if (fromMs > 0) return fromMs;

  const minutesRaw = Number(
    session.actualDurationMinutes ?? session.durationMinutes ?? session.duration,
  );
  if (!Number.isFinite(minutesRaw) || minutesRaw <= 0) return 0;

  // Milliseconds accidentally stored in a minutes field.
  if (minutesRaw > 60_000) {
    return clampDurationMs(minutesRaw);
  }

  // Seconds stored as minutes (e.g. 1500 for a 25-minute session).
  if (minutesRaw > 240 && minutesRaw <= 14_400) {
    return clampDurationMs((minutesRaw / 60) * 60_000);
  }

  return clampDurationMs(minutesRaw * 60_000);
}

export function interpretDurationMinutes(session = {}) {
  return interpretDurationMs(session) / 60_000;
}

export function sessionPhase(session = {}) {
  const phase = session.phase || session.sessionType || FOCUS_SESSION_PHASE.FOCUS;
  if (phase === FOCUS_SESSION_PHASE.SHORT_BREAK || phase === FOCUS_SESSION_PHASE.LONG_BREAK) {
    return phase;
  }
  return FOCUS_SESSION_PHASE.FOCUS;
}

export function isFocusPhase(session = {}) {
  return sessionPhase(session) === FOCUS_SESSION_PHASE.FOCUS;
}

/**
 * Phase only when the record states it; never defaults a missing phase to focus.
 * @returns {'focus'|'shortBreak'|'longBreak'|null}
 */
export function explicitSessionPhase(session = {}) {
  const raw = session.phase ?? session.sessionType;
  return Object.values(FOCUS_SESSION_PHASE).includes(raw) ? raw : null;
}

function hasStatus(session, status) {
  return session.status === status || session.outcome === status;
}

/**
 * Why a record is not a completed focus session, or null when it is one.
 * Covers phase and completion semantics only; timestamps and durations are
 * validated by {@link classifyFocusSessionRecord}.
 */
function completionExclusion(session) {
  const phase = explicitSessionPhase(session);
  if (phase && phase !== FOCUS_SESSION_PHASE.FOCUS) return FOCUS_RECORD_EXCLUSION.BREAK;
  if (session.interrupted === true || hasStatus(session, FOCUS_SESSION_STATUS.INTERRUPTED)) {
    return FOCUS_RECORD_EXCLUSION.INTERRUPTED;
  }
  if (session.skipped === true) return FOCUS_RECORD_EXCLUSION.SKIPPED;
  if (session.completed === false) return FOCUS_RECORD_EXCLUSION.NOT_COMPLETED;
  if (!phase) return FOCUS_RECORD_EXCLUSION.UNKNOWN_PHASE;
  if (!hasStatus(session, FOCUS_SESSION_STATUS.COMPLETED) && session.completed !== true) {
    return FOCUS_RECORD_EXCLUSION.UNKNOWN_COMPLETION;
  }
  return null;
}

/**
 * A completed Pomodoro is an explicitly focus-phase record with an explicit completion
 * signal. Interrupted, skipped, break, and under-specified records are never completed.
 */
export function isCompletedFocusSession(session = {}) {
  return completionExclusion(session) === null;
}

export function isInterruptedFocusSession(session = {}) {
  return ATTEMPT_EXCLUSIONS.has(completionExclusion(session))
    && explicitSessionPhase(session) === FOCUS_SESSION_PHASE.FOCUS;
}

function boundedMs(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_FOCUS_DURATION_MS) return null;
  return Math.round(n);
}

/**
 * Recorded active duration without substituting configured length.
 * A present-but-invalid millisecond field is not rescued by a minutes field.
 * @returns {{ ms: number, source: 'elapsed_ms'|'duration_ms'|'legacy_minutes' }|null}
 */
export function resolveRecordedDurationMs(session = {}) {
  const msFields = [
    ['elapsedMs', 'elapsed_ms'],
    ['actualFocusDurationMs', 'elapsed_ms'],
    ['durationMs', 'duration_ms'],
  ];
  for (const [field, source] of msFields) {
    const ms = boundedMs(session[field]);
    if (ms === null) return null;
    if (ms !== undefined) return { ms, source };
  }

  const rawMinutes = session.actualDurationMinutes ?? session.durationMinutes ?? session.duration;
  if (rawMinutes === undefined || rawMinutes === null || rawMinutes === '') return null;
  const minutes = Number(rawMinutes);
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > MAX_LEGACY_DURATION_MINUTES) return null;
  return { ms: Math.round(minutes * 60_000), source: 'legacy_minutes' };
}

function sessionTaskId(session) {
  return session.associatedTaskId || session.taskId || null;
}

/**
 * Classify one stored record (or live outcome) against the canonical rules.
 */
export function classifyFocusSessionRecord(session = {}) {
  const completedAt = session.completionTimeKnown === false
    ? null
    : parseSessionDate(session.completedAt) || parseSessionDate(session.createdAt);
  const sessionId = typeof session.sessionId === 'string' && session.sessionId
    ? session.sessionId
    : null;
  const base = {
    record: session,
    sessionId,
    phase: explicitSessionPhase(session),
    completedAt,
    dateKey: completedAt
      ? (/^\d{4}-\d{2}-\d{2}$/.test(session.localDateKey ?? '') ? session.localDateKey : toLocalDateKey(completedAt))
      : null,
    taskId: sessionTaskId(session),
  };
  const exclude = (reason) => ({ ...base, countable: false, reason, tier: null, durationMs: 0, minutes: 0 });

  const notCompleted = completionExclusion(session);
  if (notCompleted) return exclude(notCompleted);
  if (session.completionTimeKnown === false) return exclude(FOCUS_RECORD_EXCLUSION.UNKNOWN_COMPLETION_TIME);
  if (!completedAt) return exclude(FOCUS_RECORD_EXCLUSION.MISSING_TIMESTAMP);

  const duration = resolveRecordedDurationMs(session);
  if (!duration) return exclude(FOCUS_RECORD_EXCLUSION.INVALID_DURATION);

  const verified = Boolean(sessionId)
    && hasStatus(session, FOCUS_SESSION_STATUS.COMPLETED)
    && session.elapsedMs !== undefined
    && duration.source === 'elapsed_ms';

  return {
    ...base,
    countable: true,
    reason: null,
    tier: verified ? FOCUS_RECORD_TIER.VERIFIED : FOCUS_RECORD_TIER.LEGACY,
    durationMs: duration.ms,
    durationSource: duration.source,
    minutes: duration.ms / 60_000,
    hour: completedAt.getHours(),
  };
}

function dedupeKey(entry) {
  if (entry.sessionId) return `session:${entry.sessionId}`;
  return `legacy:${entry.completedAt.getTime()}:${entry.taskId ?? ''}`;
}

function preferEntry(current, candidate) {
  const rank = (entry) => (entry.tier === FOCUS_RECORD_TIER.VERIFIED ? 0 : 1);
  if (rank(candidate) !== rank(current)) return rank(candidate) < rank(current) ? candidate : current;
  return candidate.durationMs < current.durationMs ? candidate : current;
}

/**
 * Single read-time selection of focus history. Never mutates or deletes stored records.
 *
 * @param {Array<Record<string, unknown>>} records Raw `pomodoro_sessions` rows
 * @param {{ liveOutcome?: Record<string, unknown>|null }} [options] Completed outcome
 *   that may not have reached Firestore yet; merged by `sessionId`.
 */
export function selectFocusSessions(records = [], { liveOutcome = null } = {}) {
  const completed = new Map();
  const attempts = new Map();
  const excludedByReason = {};
  let duplicateCount = 0;

  const all = Array.isArray(records) ? [...records] : [];
  if (liveOutcome && classifyFocusSessionRecord(liveOutcome).countable) {
    all.push(liveOutcome);
  }

  for (const record of all) {
    if (!record || typeof record !== 'object') continue;
    const entry = classifyFocusSessionRecord(record);

    if (entry.countable) {
      const key = dedupeKey(entry);
      const existing = completed.get(key);
      if (existing) {
        duplicateCount += 1;
        completed.set(key, preferEntry(existing, entry));
      } else {
        completed.set(key, entry);
      }
      continue;
    }

    if (ATTEMPT_EXCLUSIONS.has(entry.reason) && entry.phase === FOCUS_SESSION_PHASE.FOCUS && entry.completedAt) {
      const key = dedupeKey(entry);
      if (attempts.has(key)) duplicateCount += 1;
      else attempts.set(key, entry);
      continue;
    }

    excludedByReason[entry.reason] = (excludedByReason[entry.reason] ?? 0) + 1;
  }

  const byTime = (a, b) => a.completedAt.getTime() - b.completedAt.getTime();
  const sessions = [...completed.values()].sort(byTime);
  const verified = sessions.filter((entry) => entry.tier === FOCUS_RECORD_TIER.VERIFIED);
  const legacy = sessions.filter((entry) => entry.tier === FOCUS_RECORD_TIER.LEGACY);
  const unverifiableCount = Object.entries(excludedByReason)
    .filter(([reason]) => UNVERIFIABLE_EXCLUSIONS.has(reason))
    .reduce((sum, [, count]) => sum + count, 0);

  return {
    sessions,
    interrupted: [...attempts.values()].sort(byTime),
    duplicateCount,
    excludedByReason,
    unverifiableCount,
    verifiedCount: verified.length,
    verifiedMinutes: sumFocusMinutes(verified),
    legacyCount: legacy.length,
    legacyMinutes: sumFocusMinutes(legacy),
  };
}

export function sumFocusMinutes(entries = []) {
  return entries.reduce((sum, entry) => sum + entry.minutes, 0);
}

/** Monday of the local week containing `dateKey`. */
export function weekStartKeyForDateKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const weekday = new Date(year, month - 1, day).getDay();
  return addDaysToDateKey(dateKey, -((weekday + 6) % 7));
}

/** Monday-start local week containing `now`. */
export function focusWeekRange(now = new Date()) {
  const todayKey = toLocalDateKey(now);
  const weekStartKey = weekStartKeyForDateKey(todayKey);
  return { todayKey, weekStartKey, weekEndKey: addDaysToDateKey(weekStartKey, 6) };
}

export function entriesBetween(entries, fromKey, toKey) {
  return entries.filter((entry) => entry.dateKey >= fromKey && entry.dateKey <= toKey);
}

export function localDateKeyForSession(session = {}, fallbackDate = new Date()) {
  if (session.localDateKey && /^\d{4}-\d{2}-\d{2}$/.test(session.localDateKey)) {
    return session.localDateKey;
  }
  const date = parseSessionDate(session.completedAt)
    || parseSessionDate(session.createdAt)
    || parseSessionDate(session.startedAt)
    || fallbackDate;
  return toLocalDateKey(date);
}

export function localHourForSession(session = {}) {
  const date = parseSessionDate(session.completedAt)
    || parseSessionDate(session.createdAt)
    || parseSessionDate(session.startedAt);
  if (!date) return null;
  return date.getHours();
}

export function resolveSessionProjectId(session = {}, tasks = []) {
  if (session.associatedProjectId) return session.associatedProjectId;
  if (session.projectId) return session.projectId;
  const taskId = session.associatedTaskId || session.taskId || null;
  if (!taskId) return null;
  const task = tasks.find((item) => item.id === taskId);
  return task?.projectId || task?.project || null;
}

export function sessionIdentity(session = {}) {
  return session.sessionId || session.id || null;
}

export function summarizeFocusSessions(sessions = [], now = new Date(), liveOutcome = null) {
  const { todayKey, weekStartKey } = focusWeekRange(now);
  const { sessions: completedFocus } = selectFocusSessions(sessions, { liveOutcome });
  const today = completedFocus.filter((entry) => entry.dateKey === todayKey);
  const week = entriesBetween(completedFocus, weekStartKey, todayKey);
  const linkedToday = today.filter((entry) => entry.taskId).length;

  return {
    completedToday: today.length,
    focusedMinutesToday: sumFocusMinutes(today),
    linkedToday,
    standaloneToday: Math.max(0, today.length - linkedToday),
    completedThisWeek: week.length,
    focusedMinutesThisWeek: sumFocusMinutes(week),
    completedAllTime: completedFocus.length,
    focusedMinutesAllTime: sumFocusMinutes(completedFocus),
    todayKey,
    weekStartKey,
  };
}

export function formatFocusClock(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  if (hours <= 0) return `${rem}m`;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

export function shouldPersistSessionOutcome({
  sessionId,
  elapsedMs,
  outcome,
} = {}) {
  if (!sessionId) return false;
  const elapsed = clampDurationMs(elapsedMs);
  if (outcome === FOCUS_SESSION_STATUS.INTERRUPTED) {
    return elapsed >= MIN_INTERRUPT_PERSIST_MS;
  }
  return outcome === FOCUS_SESSION_STATUS.COMPLETED && elapsed > 0;
}

export function reachedConfiguredDuration(elapsedMs, configuredMs, toleranceMs = COMPLETION_TOLERANCE_MS) {
  const elapsed = clampDurationMs(elapsedMs);
  const configured = clampDurationMs(configuredMs);
  if (configured <= 0) return false;
  return elapsed + toleranceMs >= configured;
}
