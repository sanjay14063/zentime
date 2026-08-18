import {
  computeDailyCapacityModel,
} from '../dailyCapacity.js';
import {
  annotateWindowsWithQuality,
  computeEffectiveAvailableMinutes,
} from '../slotQuality.js';
import { applyDayStartOffset } from '../heuristics.js';
import { resolveSchedulingConfig } from '../../config/schedulingConfig.js';
import { trimFreeWindowsToPlanningStart } from '../planningHorizon.js';
import {
  carveFreeWindows,
  clippedMinutes,
  horizonDateKeys,
} from '../utils.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../utils.js').FreeWindow} FreeWindow */
/** @typedef {import('../../models/DailyCapacityModel.ts').DailyCapacityModel} DailyCapacityModel */

const MIN_WINDOW_MINUTES = 15;

/**
 * Pass 2 — Compute free-time windows and daily capacity models per day.
 *
 * @param {ExecutionContext} context
 * @param {{ commitmentBlocks: ExecutionBlock[] }} state
 * @param {{ horizonDays?: number }} [options]
 */
export function computeFreeTime(context, state, options = {}) {
  const horizonDays = options.horizonDays ?? context.horizonDays ?? 7;
  const { workingHours } = context.constraints;
  const dateKeys = horizonDateKeys(context.planFromDate, horizonDays);
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const planningStart = context.planningStart ?? {
    dateKey: context.currentDate,
    minutes: context.currentTimeMinutes,
  };
  const planningDiagnostics = context.planningDiagnostics ?? {
    pastFreeTimeRemovedMinutes: 0,
    trimmedFreeSlots: [],
    rescheduledPastTasks: 0,
  };

  /** @type {Map<string, FreeWindow[]>} */
  const freeWindowsByDay = new Map();
  /** @type {Map<string, DailyCapacityModel>} */
  const dailyCapacityModelByDay = new Map();
  /** @type {Map<string, number>} */
  const dailyCapacityByDay = new Map();
  /** @type {Map<string, number>} */
  const dailyHardCeilingByDay = new Map();
  /** @type {Map<string, number>} */
  const availableMinutesByDay = new Map();
  /** @type {Map<string, number>} */
  const commitmentMinutesByDay = new Map();

  for (const dateKey of dateKeys) {
    if (dateKey < planningStart.dateKey) {
      freeWindowsByDay.set(dateKey, []);
      const empty = computeDailyCapacityModel({
        dateKey,
        availableMinutes: 0,
        config,
      });
      dailyCapacityModelByDay.set(dateKey, empty);
      dailyCapacityByDay.set(dateKey, 0);
      dailyHardCeilingByDay.set(dateKey, 0);
      availableMinutesByDay.set(dateKey, 0);
      commitmentMinutesByDay.set(dateKey, 0);
      continue;
    }

    const execWindow = context.executionWindowsByDay?.get(dateKey);
    let dayStart = execWindow?.executionStarts ?? workingHours.startMinutes;
    let dayEnd = execWindow?.windDownStart ?? workingHours.endMinutes;

    if (dateKey === planningStart.dateKey) {
      dayStart = Math.max(dayStart, planningStart.minutes);
    }

    if (dayEnd <= dayStart) {
      freeWindowsByDay.set(dateKey, []);
      const empty = computeDailyCapacityModel({
        dateKey,
        availableMinutes: 0,
        config,
      });
      dailyCapacityModelByDay.set(dateKey, empty);
      dailyCapacityByDay.set(dateKey, 0);
      dailyHardCeilingByDay.set(dateKey, 0);
      availableMinutesByDay.set(dateKey, 0);
      commitmentMinutesByDay.set(dateKey, 0);
      continue;
    }

    const dayCommitments = state.commitmentBlocks.filter((block) => {
      if (block.dateKey !== dateKey) return false;
      if (dateKey === planningStart.dateKey && block.endMinutes <= planningStart.minutes) {
        return false;
      }
      return true;
    });
    const commitmentMinutes = clippedMinutes(dayCommitments, dayStart, dayEnd);
    commitmentMinutesByDay.set(dateKey, commitmentMinutes);

    /** @type {FreeWindow[]} */
    let windows = carveFreeWindows(
      dateKey,
      dayCommitments,
      dayStart,
      dayEnd,
      MIN_WINDOW_MINUTES
    );

    if (windows.length > 0 && dateKey !== planningStart.dateKey) {
      const first = windows[0];
      const offsetStart = applyDayStartOffset(
        first.startMinutes,
        dateKey,
        context.planFromDate
      );
      if (offsetStart < first.endMinutes) {
        windows[0] = { ...first, startMinutes: Math.max(first.startMinutes, offsetStart) };
      }
    }

    windows = trimFreeWindowsToPlanningStart(
      windows,
      dateKey,
      planningStart,
      planningDiagnostics,
      MIN_WINDOW_MINUTES,
    );

    const availableMinutes = windows.reduce(
      (sum, w) => sum + (w.endMinutes - w.startMinutes),
      0
    );
    availableMinutesByDay.set(dateKey, availableMinutes);

    const slotOptions = {
      peakHourRanges: context.constraints.peakHourRanges ?? [],
      energyProfiles: context.preferences.energyProfiles ?? [],
      executionWindowProfiles: context.preferences.executionWindowProfiles ?? [],
      workingHoursEnd: dayEnd,
      dateKey,
    };
    const scoredWindows = annotateWindowsWithQuality(windows, slotOptions);
    const effectiveAvailable = computeEffectiveAvailableMinutes(scoredWindows, slotOptions);

    const model = computeDailyCapacityModel({
      dateKey,
      availableMinutes,
      effectiveAvailableMinutes: effectiveAvailable,
      commitmentMinutes,
      windows: scoredWindows,
      peakHourRanges: context.constraints.peakHourRanges ?? [],
      config,
    });

    dailyCapacityModelByDay.set(dateKey, model);
    dailyCapacityByDay.set(dateKey, model.targetWorkloadMinutes);
    dailyHardCeilingByDay.set(dateKey, model.hardCeilingMinutes);
    freeWindowsByDay.set(dateKey, scoredWindows);
  }

  return {
    freeWindowsByDay,
    dailyCapacityModelByDay,
    dailyCapacityByDay,
    dailyHardCeilingByDay,
    availableMinutesByDay,
    commitmentMinutesByDay,
    state: {
      freeWindowsByDay,
      dailyCapacityModelByDay,
      dailyCapacityByDay,
      dailyHardCeilingByDay,
      availableMinutesByDay,
      commitmentMinutesByDay,
    },
  };
}
