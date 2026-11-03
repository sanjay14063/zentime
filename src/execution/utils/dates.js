/**
 * Format a Date as a local YYYY-MM-DD key.
 * @param {Date|string|number} [date]
 * @returns {string}
 */
export function toLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Milliseconds until just after the next local midnight.
 * Used to invalidate date-dependent UI without a global 1-minute poll.
 * @param {Date} [now]
 * @returns {number}
 */
export function msUntilNextLocalMidnight(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 50);
  return Math.max(50, next.getTime() - now.getTime());
}

/**
 * Add days to a date key and return a new date key.
 * @param {string} dateKey YYYY-MM-DD
 * @param {number} days
 * @returns {string}
 */
export function addDaysToDateKey(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(y, m - 1, d);
  next.setDate(next.getDate() + days);
  return toLocalDateKey(next);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Whole local calendar days from `fromKey` to `toKey` (negative if `toKey` is earlier).
 * @param {string} fromKey YYYY-MM-DD
 * @param {string} toKey YYYY-MM-DD
 * @returns {number}
 */
export function daysBetweenDateKeys(fromKey, toKey) {
  const [fy, fm, fd] = String(fromKey).split('-').map(Number);
  const [ty, tm, td] = String(toKey).split('-').map(Number);
  const from = new Date(fy, fm - 1, fd);
  const to = new Date(ty, tm - 1, td);
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

export const DEFAULT_SCHEDULER_FORWARD_DAYS = 7;
export const MAX_SCHEDULER_HORIZON_DAYS = 28;

/**
 * Length of the scheduler date range starting at `planFromDate`.
 *
 * The forward window is `requestedHorizonDays` from *today*, not the remainder
 * of the Monday–Sunday UI week. Past days before today stay in range when
 * `planFromDate` is the week start, so week views still have those dates.
 *
 * @param {{ planFromDate: string, currentDateKey: string, requestedHorizonDays?: number, maxHorizonDays?: number }} params
 * @returns {number}
 */
export function resolveSchedulerHorizonDays({
  planFromDate,
  currentDateKey,
  requestedHorizonDays = DEFAULT_SCHEDULER_FORWARD_DAYS,
  maxHorizonDays = MAX_SCHEDULER_HORIZON_DAYS,
}) {
  const forwardDays = Math.max(
    1,
    Math.floor(Number(requestedHorizonDays)) || DEFAULT_SCHEDULER_FORWARD_DAYS
  );
  const cap = Math.max(forwardDays, Math.floor(Number(maxHorizonDays)) || MAX_SCHEDULER_HORIZON_DAYS);
  const offsetToToday = Math.max(0, daysBetweenDateKeys(planFromDate, currentDateKey));
  return Math.min(cap, offsetToToday + forwardDays);
}
