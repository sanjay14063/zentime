import { toLocalDateKey, addDaysToDateKey } from '../../utils/dates.js';
import { timeStringToMinutes } from '../../utils/time.js';

/**
 * @param {Date|string|number} date
 * @param {string} timezone
 * @returns {{ dateKey: string, timeMinutes: number }}
 */
export function getLocalDateAndTime(date, timezone) {
  const d = date instanceof Date ? date : new Date(date);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(d);
  const lookup = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const dateKey = `${lookup.year}-${lookup.month}-${lookup.day}`;
  const hours = Number(lookup.hour ?? 0);
  const minutes = Number(lookup.minute ?? 0);

  return {
    dateKey,
    timeMinutes: (hours * 60) + minutes,
  };
}

/**
 * @param {string|null|undefined} value
 * @returns {string|null}
 */
export function deadlineToDateKey(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalDateKey(parsed);
}

/**
 * @param {'low'|'medium'|'high'|string|undefined} difficulty
 * @returns {'low'|'medium'|'high'}
 */
export function difficultyToEnergy(difficulty) {
  const d = String(difficulty || 'medium').toLowerCase();
  if (d === 'low' || d === 'high') return d;
  return 'medium';
}

/**
 * @param {unknown} status
 * @param {boolean|undefined} completed
 * @returns {import('../models/common.ts').ExecutionTaskStatus}
 */
export function normalizeTaskStatus(status, completed) {
  if (completed === true || status === 'completed') return 'completed';
  if (status === 'scheduled') return 'scheduled';
  if (status === 'active') return 'active';
  if (status === 'skipped') return 'skipped';
  if (status === 'deferred') return 'deferred';
  return 'pending';
}

/**
 * @param {number} priority
 * @returns {number}
 */
export function clampPriority(priority) {
  const n = Number(priority);
  if (!Number.isFinite(n)) return 3;
  return Math.max(1, Math.min(5, Math.round(n)));
}

/**
 * Expand recurring anchor days into date keys within a horizon.
 * @param {number[]} daysOfWeek
 * @param {string} planFromDate
 * @param {number} horizonDays
 * @returns {string[]}
 */
export function expandDaysOfWeek(daysOfWeek, planFromDate, horizonDays) {
  const keys = [];
  for (let offset = 0; offset < horizonDays; offset += 1) {
    const dateKey = addDaysToDateKey(planFromDate, offset);
    const day = new Date(`${dateKey}T12:00:00`).getDay();
    if (daysOfWeek.includes(day)) keys.push(dateKey);
  }
  return keys;
}

export { timeStringToMinutes };
