/**
 * Focus streaks derived from canonical `pomodoro_sessions` history.
 *
 * Activity: a local calendar day is an activity day when it has at least one session that
 * {@link selectFocusSessions} counts (completed focus phase, valid timestamp and duration,
 * deduplicated) lasting at least {@link STREAK_POLICY.minFocusMinutes}. Each session credits
 * exactly one day — its canonical `dateKey`, i.e. the stored `localDateKey`, or for legacy rows
 * without one, the completion timestamp read in this device's current time zone. Legacy days are
 * therefore approximate for users who changed time zone; they are flagged, not corrected.
 *
 * Streak: consecutive activity days, counted in activity days only. A day with no activity
 * yet does not break the streak until it is over, so the streak survives midnight while
 * today is still open.
 *
 * Grace: a grace day bridges exactly one missed day between two activity days. Grace days are
 * at least {@link STREAK_POLICY.graceSpacingDays} days apart, so there is at most one per
 * 7-day period and nothing accumulates. Grace is automatic and is only consumed once the day
 * after the miss has activity; while today is still open a missed yesterday is reported as
 * `pendingGraceDate` and nothing is spent. Grace never counts as activity and never creates a
 * session.
 *
 * Consumed grace days are recorded in a ledger (`user_preferences.streak.graceDates`) so
 * history that arrives later cannot reassign an allowance the user already relied on. Ledger
 * dates are honoured only when they still bridge a single missed day; among conflicting ledger
 * dates (e.g. two tabs with different history) the earliest wins. Everything here is pure: the
 * same history, ledger and day always give the same result.
 */
import { format, getDay, getDaysInMonth } from 'date-fns';
import { addDaysToDateKey, daysBetweenDateKeys, toLocalDateKey } from '../execution/utils/dates.js';
import { COMPLETION_TOLERANCE_MS, selectFocusSessions } from './focusSessionRecord.js';
import { STREAK_MILESTONE_DAYS } from './streakMilestones.js';

export const STREAK_POLICY = Object.freeze({
  /** Shortest session that earns a day; equals the shortest configurable focus length. */
  minFocusMinutes: 5,
  /** Minimum days between two grace days (one per 7-day period, no carry-over). */
  graceSpacingDays: 7,
  milestones: STREAK_MILESTONE_DAYS,
});

export const STREAK_STATUS = Object.freeze({
  /** Focused today. */
  ACTIVE: 'active',
  /** Focused yesterday; today is still open. */
  AT_RISK: 'at_risk',
  /** Missed yesterday; a grace day will bridge it if the user focuses today. */
  PRESERVED: 'preserved',
  BROKEN: 'broken',
  NONE: 'none',
});

export const STREAK_DAY_STATE = Object.freeze({
  FOCUS: 'focus',
  GRACE: 'grace',
  GRACE_PENDING: 'grace-pending',
  INACTIVE: 'inactive',
  FUTURE: 'future',
});

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function dateFromKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** A real calendar date in `YYYY-MM-DD` form (rejects e.g. `2026-02-30`). */
export function isDateKey(value) {
  return typeof value === 'string'
    && DATE_KEY_RE.test(value)
    && toLocalDateKey(dateFromKey(value)) === value;
}

/**
 * Activity days from raw `pomodoro_sessions` rows via the canonical selection.
 *
 * @param {Array<Record<string, unknown>>} records
 * @param {{ minFocusMinutes?: number, liveOutcome?: Record<string, unknown>|null }} [options]
 * @returns {{
 *   dates: string[],
 *   days: Record<string, { sessions: number, minutes: number, inferredDate: boolean }>,
 *   inferredDateCount: number,
 * }}
 */
export function selectStreakActivity(records = [], {
  minFocusMinutes = STREAK_POLICY.minFocusMinutes,
  liveOutcome = null,
} = {}) {
  const minMs = Math.max(0, minFocusMinutes) * 60_000;
  const days = {};
  let inferredDateCount = 0;

  for (const entry of selectFocusSessions(records, { liveOutcome }).sessions) {
    if (entry.durationMs + COMPLETION_TOLERANCE_MS < minMs) continue;
    const dateKey = isDateKey(entry.dateKey) ? entry.dateKey : toLocalDateKey(entry.completedAt);
    const inferredDate = entry.record?.localDateKey !== dateKey;
    if (inferredDate) inferredDateCount += 1;
    const day = days[dateKey] ?? { sessions: 0, minutes: 0, inferredDate: false };
    day.sessions += 1;
    day.minutes += entry.minutes;
    day.inferredDate = day.inferredDate || inferredDate;
    days[dateKey] = day;
  }

  return { dates: Object.keys(days).sort(), days, inferredDateCount };
}

/** Valid, unique, sorted grace dates from a stored ledger of unknown shape. */
export function sanitizeGraceLedger(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isDateKey))].sort();
}

function spacedFrom(dates, key, spacing) {
  return dates.every((other) => Math.abs(daysBetweenDateKeys(other, key)) >= spacing);
}

/**
 * @param {{
 *   activityDates: string[],
 *   graceLedger?: string[],
 *   todayKey: string,
 *   policy?: typeof STREAK_POLICY,
 * }} input
 */
export function computeStreak({
  activityDates = [],
  graceLedger = [],
  todayKey,
  policy = STREAK_POLICY,
}) {
  const spacing = policy.graceSpacingDays;
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const active = [...new Set(activityDates.filter((key) => isDateKey(key) && key <= todayKey))].sort();
  const ledger = sanitizeGraceLedger(graceLedger).filter((key) => key < todayKey);

  const bridgeable = [];
  for (let i = 1; i < active.length; i += 1) {
    if (daysBetweenDateKeys(active[i - 1], active[i]) === 2) {
      bridgeable.push(addDaysToDateKey(active[i - 1], 1));
    }
  }
  const bridgeableSet = new Set(bridgeable);

  const graceDates = [];
  ledger.forEach((key) => {
    if (bridgeableSet.has(key) && spacedFrom(graceDates, key, spacing)) graceDates.push(key);
  });
  const committed = new Set(graceDates);
  const graceToPersist = [];
  bridgeable.forEach((key) => {
    if (committed.has(key) || !spacedFrom(graceDates, key, spacing)) return;
    graceDates.push(key);
    graceToPersist.push(key);
  });
  graceDates.sort();
  const graceSet = new Set(graceDates);

  const runs = [];
  active.forEach((key) => {
    const run = runs[runs.length - 1];
    const gap = run ? daysBetweenDateKeys(run.end, key) : Infinity;
    if (gap === 1) {
      run.end = key;
      run.days += 1;
    } else if (gap === 2 && graceSet.has(addDaysToDateKey(run.end, 1))) {
      run.graceDates.push(addDaysToDateKey(run.end, 1));
      run.end = key;
      run.days += 1;
    } else {
      runs.push({ start: key, end: key, days: 1, graceDates: [] });
    }
  });

  const last = runs[runs.length - 1] ?? null;
  const longestStreak = runs.reduce((max, run) => Math.max(max, run.days), 0);

  let status = STREAK_STATUS.NONE;
  let pendingGraceDate = null;
  if (last?.end === todayKey) {
    status = STREAK_STATUS.ACTIVE;
  } else if (last?.end === yesterdayKey) {
    status = STREAK_STATUS.AT_RISK;
  } else if (
    last?.end === addDaysToDateKey(todayKey, -2)
    && spacedFrom(graceDates, yesterdayKey, spacing)
  ) {
    status = STREAK_STATUS.PRESERVED;
    pendingGraceDate = yesterdayKey;
  } else if (last) {
    status = STREAK_STATUS.BROKEN;
  }

  const alive = status === STREAK_STATUS.ACTIVE
    || status === STREAK_STATUS.AT_RISK
    || status === STREAK_STATUS.PRESERVED;
  const currentStreak = alive ? last.days : 0;

  const latestGrace = pendingGraceDate ?? graceDates[graceDates.length - 1] ?? null;
  const nextGraceDate = latestGrace ? addDaysToDateKey(latestGrace, spacing) : null;

  return {
    todayKey,
    status,
    currentStreak,
    longestStreak,
    currentStreakStartKey: alive ? last.start : null,
    lastActivityKey: last?.end ?? null,
    previousStreak: status === STREAK_STATUS.BROKEN ? last.days : 0,
    activityDates: active,
    /** Streak runs, oldest first; `days` counts focus days, `graceDates` are bridged misses. */
    runs,
    graceDates,
    graceToPersist,
    pendingGraceDate,
    graceAvailable: !nextGraceDate || nextGraceDate <= todayKey,
    nextGraceDate,
    nextMilestone: policy.milestones.find((value) => value > currentStreak) ?? null,
  };
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function describeDay({ state, sessions, minutes, isToday, inferredDate }) {
  const parts = [];
  if (state === STREAK_DAY_STATE.FOCUS) {
    parts.push(`${sessions} focus session${sessions === 1 ? '' : 's'}, ${Math.round(minutes)} minutes`);
    if (inferredDate) parts.push('date estimated from an older record');
  } else if (state === STREAK_DAY_STATE.GRACE) {
    parts.push('grace day, streak preserved');
  } else if (state === STREAK_DAY_STATE.GRACE_PENDING) {
    parts.push('missed, a grace day covers it if you focus today');
  } else if (state === STREAK_DAY_STATE.FUTURE) {
    parts.push('upcoming');
  } else {
    parts.push(isToday ? 'no focus session yet' : 'no focus session');
  }
  if (isToday) parts.unshift('today');
  return parts.join(', ');
}

/**
 * Monday-first calendar grid for one month.
 *
 * @param {{
 *   monthKey: string,
 *   todayKey: string,
 *   activity?: { days?: Record<string, { sessions: number, minutes: number, inferredDate?: boolean }> },
 *   streak?: { graceDates?: string[], pendingGraceDate?: string|null },
 * }} input
 */
export function buildStreakMonth({ monthKey, todayKey, activity = {}, streak = {} }) {
  const [year, month] = monthKey.split('-').map(Number);
  const firstOfMonth = new Date(year, month - 1, 1);
  const daysInMonth = getDaysInMonth(firstOfMonth);
  const leadingBlanks = (getDay(firstOfMonth) + 6) % 7;
  const activityDays = activity.days ?? {};
  const graceSet = new Set(streak.graceDates ?? []);

  const cells = Array.from({ length: leadingBlanks }, () => null);
  let focusDays = 0;
  let graceDays = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const info = activityDays[dateKey];
    const isToday = dateKey === todayKey;
    let state = STREAK_DAY_STATE.INACTIVE;
    if (dateKey > todayKey) state = STREAK_DAY_STATE.FUTURE;
    else if (info) state = STREAK_DAY_STATE.FOCUS;
    else if (graceSet.has(dateKey)) state = STREAK_DAY_STATE.GRACE;
    else if (dateKey === streak.pendingGraceDate) state = STREAK_DAY_STATE.GRACE_PENDING;

    if (state === STREAK_DAY_STATE.FOCUS) focusDays += 1;
    if (state === STREAK_DAY_STATE.GRACE) graceDays += 1;

    const sessions = info?.sessions ?? 0;
    const minutes = info?.minutes ?? 0;
    const description = describeDay({
      state, sessions, minutes, isToday, inferredDate: Boolean(info?.inferredDate),
    });
    cells.push({
      dateKey,
      day,
      state,
      isToday,
      sessions,
      minutes,
      label: `${format(dateFromKey(dateKey), 'EEEE, MMMM d, yyyy')}: ${description}`,
    });
  }

  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return {
    monthKey,
    label: format(firstOfMonth, 'MMMM yyyy'),
    weekdays: WEEKDAYS,
    weeks,
    focusDays,
    graceDays,
  };
}
