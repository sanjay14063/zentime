/**
 * Day schedule facade — delegates to the Execution Engine.
 *
 * @see src/execution/engine/runSchedule.js
 */

import { startOfWeek } from 'date-fns';
import { runSchedule } from '../execution/engine/runSchedule.js';
import { toLegacyDaySchedule, toLegacyWeeklyPlan } from '../execution/adapters/timelineAdapter.js';
import { toLocalDateKey } from '../execution/utils/dates.js';
import { timeStringToMinutes } from './normalization';

export { toLocalDateKey };

/**
 * Build a day schedule via the Execution Engine.
 */
export const generateSchedule = ({
  tasks,
  projects = new Map(),
  startTime = '08:00',
  endTime = '20:00',
  peakHours = [],
  energyProfiles = [],
  executionWindowProfiles = [],
  targetDate = new Date(),
  autoPlanTomorrow = true,
  weekStart = null,
  userBlocks = [],
  recurringAnchors = [],
  oneOffEvents = [],
  googleCalendarEvents = [],
  planFromDate = null,
  timezone = undefined,
} = {}) => {
  const now = planFromDate
    ? (planFromDate instanceof Date ? planFromDate : new Date(planFromDate))
    : new Date();
  const requestedDate = targetDate instanceof Date ? targetDate : new Date(targetDate);
  const dayEndMinutes = timeStringToMinutes(endTime);
  const nowMinutes = (now.getHours() * 60) + now.getMinutes();
  const isLateInDay =
    autoPlanTomorrow &&
    toLocalDateKey(requestedDate) === toLocalDateKey(now) &&
    dayEndMinutes - nowMinutes < 45;

  const planDate = requestedDate;
  const resolvedWeekStart = weekStart || startOfWeek(planDate, { weekStartsOn: 1 });

  const scheduleInput = {
    tasks,
    projects,
    weekStart: resolvedWeekStart,
    userBlocks,
    recurringAnchors,
    oneOffEvents,
    googleCalendarEvents,
    peakHours,
    energyProfiles,
    executionWindowProfiles,
    startTime,
    endTime,
    planFromDate: now,
    targetDate: planDate,
    timezone,
  };

  const scheduleResult = runSchedule(scheduleInput);
  const weeklyPlan = toLegacyWeeklyPlan(scheduleResult, scheduleInput);
  const daySchedule = toLegacyDaySchedule(scheduleResult, planDate, scheduleInput);

  return {
    ...daySchedule,
    weeklyPlan,
    explainability: scheduleResult.explainability,
    strategy: {
      ...weeklyPlan.strategy,
      isLateInDay,
      recommendation: isLateInDay
        ? `${weeklyPlan.strategy?.recommendation || 'Plan ready.'} It's late — wrap up or preview tomorrow.`
        : weeklyPlan.strategy?.recommendation,
    },
  };
};
