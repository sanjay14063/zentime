import { format } from 'date-fns';
import { addDaysToDateKey } from '../execution/utils/dates.js';
import {
  entriesBetween,
  focusWeekRange,
  selectFocusSessions,
  sumFocusMinutes,
  weekStartKeyForDateKey,
} from './focusSessionRecord.js';

function dateFromKey(dateKey) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export const buildPomodoroAnalytics = (sessions = [], now = new Date()) => {
  const { todayKey, weekStartKey } = focusWeekRange(now);
  const monthKeyPrefix = todayKey.slice(0, 7);

  const selection = selectFocusSessions(sessions);
  const entries = selection.sessions;

  const today = entries.filter((entry) => entry.dateKey === todayKey);
  const thisWeek = entriesBetween(entries, weekStartKey, todayKey);
  const thisMonth = entries.filter((entry) => entry.dateKey.startsWith(monthKeyPrefix) && entry.dateKey <= todayKey);

  const last7Days = Array.from({ length: 7 }, (_, i) => addDaysToDateKey(todayKey, i - 6));

  const dailyCounts = last7Days.map((dateKey) => {
    const daySessions = entries.filter((entry) => entry.dateKey === dateKey);
    return {
      label: format(dateFromKey(dateKey), 'EEE'),
      date: dateKey,
      count: daySessions.length,
      minutes: sumFocusMinutes(daySessions),
    };
  });

  const maxDaily = Math.max(1, ...dailyCounts.map((d) => d.count));
  const maxDailyMinutes = Math.max(1, ...dailyCounts.map((d) => d.minutes));

  const hourBuckets = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
  entries.forEach((entry) => {
    hourBuckets[entry.hour].count += 1;
  });
  const maxHour = Math.max(1, ...hourBuckets.map((b) => b.count));

  const completionTimes = entries
    .slice()
    .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())
    .slice(0, 20)
    .map((entry) => ({
      label: format(entry.completedAt, 'MMM d HH:mm'),
      minutes: entry.minutes,
    }));

  const weeklyByWeek = {};
  entries.forEach((entry) => {
    const key = weekStartKeyForDateKey(entry.dateKey);
    weeklyByWeek[key] = (weeklyByWeek[key] || 0) + 1;
  });

  const weekEntries = Object.entries(weeklyByWeek)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-8);

  return {
    hasData: entries.length > 0,
    entries,
    today: today.length,
    todayMinutes: sumFocusMinutes(today),
    week: thisWeek.length,
    weekMinutes: sumFocusMinutes(thisWeek),
    month: thisMonth.length,
    monthMinutes: sumFocusMinutes(thisMonth),
    totalFocus: entries.length,
    totalMinutes: sumFocusMinutes(entries),
    lifetime: {
      sessions: entries.length,
      minutes: sumFocusMinutes(entries),
      verifiedSessions: selection.verifiedCount,
      verifiedMinutes: selection.verifiedMinutes,
      legacySessions: selection.legacyCount,
      legacyMinutes: selection.legacyMinutes,
      unverifiableRecords: selection.unverifiableCount,
      duplicateRecords: selection.duplicateCount,
    },
    dailyCounts,
    maxDaily,
    maxDailyMinutes,
    hourBuckets,
    maxHour,
    completionTimes,
    weekEntries,
    todayKey,
    weekStartKey,
  };
};

/**
 * Move a `YYYY-MM` key by whole months, crossing year boundaries.
 * @param {string} monthKey
 * @param {number} delta
 */
export function shiftMonthKey(monthKey, delta) {
  const [year, month] = monthKey.split('-').map(Number);
  const shifted = new Date(year, month - 1 + delta, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Completed focus sessions per local calendar day for one month, zero-filled.
 *
 * @param {Array<{ dateKey: string, minutes: number }>} entries Canonical entries from
 *   {@link selectFocusSessions} (or `buildPomodoroAnalytics().entries`)
 * @param {string} monthKey `YYYY-MM`
 */
export function buildMonthlyFocusSessionCounts(entries = [], monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const inMonth = entries.filter((entry) => entry.dateKey.startsWith(monthKey));

  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const daySessions = inMonth.filter((entry) => entry.dateKey === dateKey);
    return {
      dateKey,
      day,
      count: daySessions.length,
      minutes: sumFocusMinutes(daySessions),
    };
  });

  return {
    monthKey,
    label: format(new Date(year, month - 1, 1), 'MMMM yyyy'),
    days,
    totalSessions: inMonth.length,
    totalMinutes: sumFocusMinutes(inMonth),
    maxCount: Math.max(0, ...days.map((day) => day.count)),
  };
}
