/**
 * Scheduling clock — the "now" the engine plans from.
 *
 * The engine reads whole minutes and snaps task starts up to its clock grid
 * (`CLOCK_GRANULARITY_MINUTES`), so planning from the current minute and planning
 * from the next grid boundary place work identically. Normalising the clock to
 * that boundary keeps the schedule input — and its cache signature — stable for
 * every minute inside one interval instead of changing every tick.
 *
 * The boundary is rounded up, never down, so no work is ever placed before the
 * current minute. The last interval of the day is clamped to 23:59 so the
 * clock never rolls into tomorrow.
 *
 * @module execution/engine/scheduleClock
 */

import { CLOCK_GRANULARITY_MINUTES } from '../scheduling/utils.js';
import { toLocalDateKey } from '../utils/dates.js';

export const SCHEDULE_CLOCK_INTERVAL_MINUTES = CLOCK_GRANULARITY_MINUTES;

const LAST_MINUTE_OF_DAY = (24 * 60) - 1;

/**
 * @param {Date} date
 * @param {number} [intervalMinutes]
 * @returns {Date|null}
 */
export function normalizeScheduleClock(date, intervalMinutes = SCHEDULE_CLOCK_INTERVAL_MINUTES) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const step = Math.max(1, Math.floor(intervalMinutes));
  const wholeMinutes = (date.getHours() * 60) + date.getMinutes();
  const minutes = Math.min(LAST_MINUTE_OF_DAY, Math.ceil(wholeMinutes / step) * step);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(minutes / 60), minutes % 60);
}

/**
 * Stable `YYYY-MM-DDTHH:MM` key for a normalised clock.
 * @param {Date|null} clock
 */
export function scheduleClockKey(clock) {
  if (!clock) return '';
  const hh = String(clock.getHours()).padStart(2, '0');
  const mm = String(clock.getMinutes()).padStart(2, '0');
  return `${toLocalDateKey(clock)}T${hh}:${mm}`;
}

/**
 * Resolve the scheduling clock from the app's local-date authority and the
 * minute tick. Around midnight the two can briefly disagree; the later instant
 * wins, because real time is never earlier than either source.
 *
 * @param {{ localDateKey: string, nowMs: number, intervalMinutes?: number }} params
 * @returns {Date}
 */
export function resolveScheduleClock({ localDateKey, nowMs, intervalMinutes }) {
  const [year, month, day] = String(localDateKey).split('-').map(Number);
  const startOfLocalDay = new Date(year, month - 1, day);
  const tick = new Date(nowMs);
  const latest = Number.isNaN(startOfLocalDay.getTime()) || tick > startOfLocalDay
    ? tick
    : startOfLocalDay;
  return normalizeScheduleClock(latest, intervalMinutes);
}

/**
 * Coerce legacy `now` / `targetDate` input into a normalised clock.
 * @param {Record<string, unknown>} input
 * @returns {Date}
 */
export function scheduleClockFromInput(input = {}) {
  const raw = input.now ?? input.targetDate;
  const date = raw instanceof Date ? raw : raw ? new Date(String(raw)) : new Date();
  return normalizeScheduleClock(Number.isNaN(date.getTime()) ? new Date() : date);
}
