/**
 * Week view over the execution schedule.
 *
 * Two concerns are kept apart on purpose:
 *
 * - The live schedule plans tasks from the current Monday with the established
 *   forward window. It drives Today's Plan, block awareness, and persisted task
 *   placements, and does not depend on which week the timetable is showing.
 *   Task placement is sensitive to `planFromDate` and `horizonDays`, so
 *   re-planning around the viewed week would move tasks merely because the user
 *   navigated.
 *
 * - The displayed week takes each date from the live schedule when it covers
 *   that date. Remaining dates within the supported horizon (28 days from today)
 *   are filled by the same engine run with no tasks, so fixed commitments render
 *   on every displayed date without inventing task placements.
 *
 * @module execution/engine/weekScheduleView
 */

import { startOfWeek } from 'date-fns';
import { runSchedule } from './runSchedule.js';
import { scheduleClockFromInput } from './scheduleClock.js';
import {
  getNextTaskBlockFromTimeline,
  toLegacyDaySchedule,
  toLegacyWeeklyPlan,
} from '../adapters/timelineAdapter.js';
import { getLocalDateAndTime } from '../input/normalizers/helpers.js';
import { horizonDateKeys } from '../scheduling/utils.js';
import { addDaysToDateKey, MAX_SCHEDULER_HORIZON_DAYS } from '../utils/dates.js';
import { getWeekBlocksFromPlan } from '../../services/weeklyPlanUtils.js';
import { calculateEnergyProfiles } from '../../services/energyProfileLearning.js';
import { calculateExecutionWindowProfiles } from '../../services/executionWindowLearning.js';

/**
 * @typedef {Object} LiveSchedule
 * @property {Date} clock Normalised scheduling clock
 * @property {Date} weekStart Monday of the clock's week
 * @property {Record<string, unknown>} input Input passed to `runSchedule`
 * @property {import('./runSchedule.js').ScheduleResult} result
 */

/**
 * @typedef {Object} WeekCoverage
 * @property {string[]} displayDateKeys The seven displayed dates
 * @property {string[]} plannedDateKeys Displayed dates covered by the live schedule
 * @property {string[]} commitmentOnlyDateKeys Displayed dates shown with commitments only
 * @property {string[]} beyondHorizonDateKeys Displayed dates past the supported horizon
 * @property {string} lastSupportedDateKey
 */

function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * @param {{
 *   weekStartKey: string,
 *   scheduledDateKeys: string[],
 *   currentDateKey: string,
 *   maxHorizonDays?: number,
 * }} params
 * @returns {WeekCoverage}
 */
export function resolveWeekCoverage({
  weekStartKey,
  scheduledDateKeys,
  currentDateKey,
  maxHorizonDays = MAX_SCHEDULER_HORIZON_DAYS,
}) {
  const displayDateKeys = horizonDateKeys(weekStartKey, 7);
  const scheduled = new Set(scheduledDateKeys);
  const lastSupportedDateKey = addDaysToDateKey(currentDateKey, maxHorizonDays - 1);
  const uncovered = displayDateKeys.filter((key) => !scheduled.has(key));
  return {
    displayDateKeys,
    plannedDateKeys: displayDateKeys.filter((key) => scheduled.has(key)),
    commitmentOnlyDateKeys: uncovered.filter((key) => key <= lastSupportedDateKey),
    beyondHorizonDateKeys: uncovered.filter((key) => key > lastSupportedDateKey),
    lastSupportedDateKey,
  };
}

/**
 * Plan tasks and commitments from the current week. Independent of the
 * timetable's viewed week.
 *
 * @param {Record<string, unknown>} input Legacy-compatible scheduler input
 * @returns {LiveSchedule}
 */
export function computeLiveSchedule(input = {}) {
  const clock = scheduleClockFromInput(input);
  const weekStart = startOfWeek(clock, { weekStartsOn: 1 });
  const userId = String(input.userId ?? '');
  const energyProfiles = input.energyProfiles
    ?? (input.energyCheckIns?.length
      ? calculateEnergyProfiles(input.energyCheckIns, userId)
      : []);
  const executionWindowProfiles = input.executionWindowProfiles
    ?? calculateExecutionWindowProfiles({
      tasks: input.tasks ?? [],
      pomodoroSessions: input.pomodoroSessions ?? input.recentSessions ?? [],
      userId,
    });

  const liveInput = {
    ...input,
    now: clock,
    targetDate: clock,
    weekStart,
    energyProfiles,
    executionWindowProfiles,
  };

  return { clock, weekStart, input: liveInput, result: runSchedule(liveInput) };
}

/**
 * Commitments for dates the live schedule does not cover. Runs the normal
 * engine pipeline with no tasks; nothing is placed or persisted for tasks.
 *
 * @param {LiveSchedule} live
 * @param {string[]} dateKeys Contiguous, ascending
 * @returns {import('./runSchedule.js').ScheduleResult|null}
 */
export function runCommitmentOnlySchedule(live, dateKeys) {
  if (!dateKeys.length) return null;
  return runSchedule({
    ...live.input,
    tasks: [],
    planFromDate: dateKeys[0],
    horizonDays: dateKeys.length,
  }, { optimize: false });
}

/**
 * @param {LiveSchedule} live
 * @param {Date|string|null|undefined} viewWeekStart
 */
export function composeWeekScheduleView(live, viewWeekStart) {
  const { context, timeline } = live.result;
  const weekStart = toDate(viewWeekStart) ?? live.weekStart;
  const viewInput = { ...live.input, weekStart };
  const coverage = resolveWeekCoverage({
    weekStartKey: getLocalDateAndTime(weekStart, context.timezone).dateKey,
    scheduledDateKeys: horizonDateKeys(context.planFromDate, timeline.horizonDays),
    currentDateKey: context.currentDate,
  });

  const weeklyPlan = toLegacyWeeklyPlan(live.result, viewInput);
  const commitmentOnly = runCommitmentOnlySchedule(live, coverage.commitmentOnlyDateKeys);
  if (commitmentOnly) {
    const supplement = toLegacyWeeklyPlan(commitmentOnly, viewInput);
    for (const dateKey of coverage.commitmentOnlyDateKeys) {
      const day = supplement.days[dateKey];
      if (!day) continue;
      weeklyPlan.days[dateKey] = day;
      weeklyPlan.fixedBlocks.push(...day.fixedBlocks);
    }
    const weeklyTargetMinutes = coverage.displayDateKeys.reduce(
      (sum, key) => sum + (weeklyPlan.days[key]?.diagnostics?.focusCapacity ?? 0),
      0,
    );
    weeklyPlan.strategy.weeklyTargetMinutes = weeklyTargetMinutes;
    weeklyPlan.strategy.weeklyTargetHours = Math.round(weeklyTargetMinutes / 60);
  }
  weeklyPlan.coverage = coverage;

  return {
    weeklyPlan,
    weekBlocks: getWeekBlocksFromPlan(weeklyPlan),
    coverage,
  };
}

/**
 * Everything the app consumes from one schedule run, for the viewed week.
 *
 * @param {LiveSchedule} live
 * @param {Date|string|null|undefined} viewWeekStart
 */
export function buildExecutionScheduleView(live, viewWeekStart) {
  const { result } = live;
  const week = composeWeekScheduleView(live, viewWeekStart);
  return {
    timeline: result.timeline,
    daySchedule: toLegacyDaySchedule(result, live.clock, live.input),
    weeklyPlan: week.weeklyPlan,
    weekBlocks: week.weekBlocks,
    weekCoverage: week.coverage,
    nextTaskBlock: getNextTaskBlockFromTimeline(result.timeline, result.context.currentDate),
    unscheduledTasks: result.unscheduledTasks,
    explainability: result.explainability,
    result,
  };
}
