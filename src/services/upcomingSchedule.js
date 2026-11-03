/**
 * Upcoming items for the home dashboard — derived from today's execution schedule.
 *
 * @module services/upcomingSchedule
 */

import { isSleepBlock } from '../execution/adapters/blockSemantics.js';
import { formatDisplayTime } from './normalization.js';

/**
 * @param {Record<string, unknown>} item
 * @returns {string}
 */
function upcomingKindLabel(item) {
  if (item.taskId) return 'Focus';
  if (item.type === 'recovery' || item.sourceType === 'recovery') return 'Break';
  if (item.sourceType === 'lunch') return 'Lunch';
  if (item.sourceType === 'free') return 'Free time';
  if (item.sourceType === 'calendar' || item.commitmentId) return 'Commitment';
  return 'Scheduled';
}

/**
 * @param {Array<Record<string, unknown>>} timetable
 * @param {{ now?: Date, limit?: number }} [options]
 * @returns {Array<{ id: string, title: string, time: string, kind: string }>}
 */
export function getUpcomingFromTimetable(timetable = [], { now = new Date(), limit = 3 } = {}) {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return timetable
    .filter((item) => !isSleepBlock(item) && Number(item.endMinutes) > nowMinutes)
    .sort((a, b) => Number(a.startMinutes) - Number(b.startMinutes))
    .slice(0, limit)
    .map((item) => ({
      id: String(item.id),
      title: String(item.name || 'Scheduled block'),
      time: formatDisplayTime(Number(item.startMinutes)),
      kind: upcomingKindLabel(item),
    }));
}

/**
 * Non-task blocks for ZenForecast commitment window (hard stops on the day).
 *
 * @param {Array<Record<string, unknown>>} timetable
 * @param {Date} [now]
 * @returns {Array<{ title: string, start: string }>}
 */
export function getForecastCommitmentsFromTimetable(timetable = [], now = new Date()) {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return timetable
    .filter((item) => !item.taskId && !isSleepBlock(item) && Number(item.endMinutes) > nowMinutes)
    .filter((item) => item.type !== 'recovery' && item.sourceType !== 'recovery' && item.sourceType !== 'lunch')
    .map((item) => {
      const start = new Date(now);
      start.setHours(
        Math.floor(Number(item.startMinutes) / 60),
        Number(item.startMinutes) % 60,
        0,
        0,
      );
      return {
        title: String(item.name || 'Commitment'),
        start: start.toISOString(),
      };
    })
    .sort((a, b) => new Date(a.start) - new Date(b.start));
}
