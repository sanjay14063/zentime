import { startOfWeek } from 'date-fns';
import { getLocalDateAndTime } from '../input/normalizers/helpers.js';
import {
  DEFAULT_SCHEDULER_FORWARD_DAYS,
  resolveSchedulerHorizonDays,
  toLocalDateKey,
} from '../utils/dates.js';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `new Date('YYYY-MM-DD')` is UTC midnight, which is the previous local day
 * west of UTC, so date keys are taken verbatim.
 * @param {Date|string} value
 */
function toPlanFromDateKey(value) {
  if (typeof value === 'string' && DATE_KEY_PATTERN.test(value)) return value;
  return toLocalDateKey(value instanceof Date ? value : new Date(String(value)));
}

/**
 * Normalize legacy scheduler inputs into buildExecutionContext shape.
 * @param {Record<string, unknown>} input
 * @returns {import('../input/buildExecutionContext.js').BuildExecutionContextInput}
 */
export function buildScheduleInputFromLegacy(input = {}) {
  const projectsRaw = input.projects;
  const projectsArray = projectsRaw instanceof Map
    ? Array.from(projectsRaw.entries()).map(([id, project]) => ({
      id,
      ...(/** @type {Record<string, unknown>} */ (project)),
    }))
    : projectsRaw ?? [];

  const targetDate = input.targetDate instanceof Date
    ? input.targetDate
    : input.targetDate
      ? new Date(String(input.targetDate))
      : null;

  const weekStartDate = input.weekStart instanceof Date
    ? input.weekStart
    : input.weekStart
      ? new Date(String(input.weekStart))
      : targetDate
        ? startOfWeek(targetDate, { weekStartsOn: 1 })
        : startOfWeek(new Date(), { weekStartsOn: 1 });

  const timezone = String(
    input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC'
  );

  const nowDate = input.now instanceof Date
    ? input.now
    : targetDate
      ?? (input.planFromDate instanceof Date
        ? input.planFromDate
        : new Date());

  const currentDateKey = getLocalDateAndTime(nowDate, timezone).dateKey;
  const weekStartKey = getLocalDateAndTime(weekStartDate, timezone).dateKey;

  // Keep today inside the range when the UI week starts in the future.
  const planFromDate = input.planFromDate
    ? toPlanFromDateKey(input.planFromDate)
    : (weekStartKey <= currentDateKey ? weekStartKey : currentDateKey);

  const requestedHorizonDays = Number(input.horizonDays ?? DEFAULT_SCHEDULER_FORWARD_DAYS);
  const horizonDays = resolveSchedulerHorizonDays({
    planFromDate,
    currentDateKey,
    requestedHorizonDays,
  });

  return {
    tasks: input.tasks ?? [],
    projects: projectsArray,
    recurringAnchors: input.recurringAnchors ?? [],
    oneOffEvents: input.oneOffEvents ?? [],
    googleCalendarEvents: input.googleCalendarEvents ?? [],
    microsoftCalendarEvents: input.microsoftCalendarEvents ?? [],
    timetableBlocks: input.userBlocks ?? input.timetableBlocks ?? [],
    now: nowDate,
    planFromDate,
    horizonDays,
    schedulingConfig: input.schedulingConfig,
    timezone,
    settings: {
      ...(input.settings ?? {}),
      workingHoursStart: input.settings?.workingHoursStart ?? input.startTime ?? '08:00',
      workingHoursEnd: input.settings?.workingHoursEnd ?? input.endTime ?? '20:00',
      weeklyTargetMinutes: input.settings?.weeklyTargetMinutes ?? input.weeklyTargetMinutes ?? input.baseFocusCapacityMinutes,
      bufferMinutes: input.settings?.bufferMinutes ?? input.bufferMinutes ?? 10,
      morningBufferMinutes: input.settings?.morningBufferMinutes,
      morningActivationBufferMinutes: input.settings?.morningActivationBufferMinutes
        ?? input.settings?.morningBufferMinutes,
      windDownMinutes: input.settings?.windDownMinutes,
      enableMorningBuffer: input.settings?.enableMorningBuffer,
      enableWindDown: input.settings?.enableWindDown,
    },
    preferences: {
      peakHourRanges: input.peakHours ?? [],
      energyLevel: input.currentEnergy,
      energyProfiles: input.energyProfiles ?? [],
      executionWindowProfiles: input.executionWindowProfiles ?? [],
    },
  };
}
