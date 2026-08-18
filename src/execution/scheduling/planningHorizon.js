/**
 * Planning horizon — earliest instant new work may be scheduled.
 *
 * Past time is immutable; only future free time may receive new placements.
 *
 * @module scheduling/planningHorizon
 */

import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { addDaysToDateKey } from '../utils/dates.js';

/** @typedef {import('../models/common.ts').DateKey} DateKey */
/** @typedef {import('../models/common.ts').MinutesSinceMidnight} MinutesSinceMidnight */

/**
 * @typedef {Object} PlanningInstant
 * @property {DateKey} dateKey
 * @property {MinutesSinceMidnight} minutes
 */

/**
 * @typedef {Object} PlanningDiagnostics
 * @property {number} pastFreeTimeRemovedMinutes
 * @property {Array<{ dateKey: string, beforeStart: number, beforeEnd: number, afterStart: number, afterEnd: number }>} trimmedFreeSlots
 * @property {number} rescheduledPastTasks
 */

/**
 * @param {PlanningInstant} a
 * @param {PlanningInstant} b
 * @returns {number}
 */
export function comparePlanningInstants(a, b) {
  const dateCmp = a.dateKey.localeCompare(b.dateKey);
  if (dateCmp !== 0) return dateCmp;
  return a.minutes - b.minutes;
}

/**
 * @param {PlanningInstant} a
 * @param {PlanningInstant} b
 * @returns {PlanningInstant}
 */
export function maxPlanningInstant(a, b) {
  return comparePlanningInstants(a, b) >= 0 ? a : b;
}

/**
 * @param {{ dateKey: string, startMinutes: number, endMinutes?: number }} block
 * @param {PlanningInstant} planningStart
 * @returns {boolean}
 */
export function isBlockBeforePlanningStart(block, planningStart) {
  if (block.dateKey < planningStart.dateKey) return true;
  if (block.dateKey === planningStart.dateKey && block.startMinutes < planningStart.minutes) {
    return true;
  }
  return false;
}

/**
 * @param {MinutesSinceMidnight} minutes
 * @returns {string}
 */
export function formatPlanningMinutes(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * @param {PlanningInstant} instant
 * @returns {string}
 */
export function formatPlanningInstant(instant) {
  return `${instant.dateKey} ${formatPlanningMinutes(instant.minutes)}`;
}

/**
 * Intervals that constrain scheduling (commitments/meetings, not past-only buffers).
 *
 * @param {Array<{ dateKey: string, startMinutes: number, endMinutes: number, category?: string, type?: string }>} intervals
 * @returns {Array<{ dateKey: string, startMinutes: number, endMinutes: number }>}
 */
function schedulableBlockingIntervals(intervals = []) {
  return intervals.filter((item) => {
    if (item.type === ExecutionBlockType.BUFFER) return false;
    if (item.category === 'morning_buffer' || item.category === 'wind_down') return false;
    return true;
  });
}

/**
 * Resolve the planning horizon for a scheduling run.
 *
 * planningStart = max(
 *   current system time,
 *   latest completed execution block end,
 *   active commitment end (when now falls inside the commitment)
 * )
 *
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} context
 * @param {Array<{ dateKey: string, startMinutes: number, endMinutes: number, type?: string, category?: string, taskId?: string }>} [commitmentBlocks]
 * @returns {{
 *   currentDateTime: PlanningInstant,
 *   planningStart: PlanningInstant,
 *   planningEnd: PlanningInstant,
 *   planningDiagnostics: PlanningDiagnostics,
 * }}
 */
export function resolvePlanningHorizon(context, commitmentBlocks = []) {
  const { currentDate, currentTimeMinutes, planFromDate, constraints } = context;
  const horizonDays = Number(context.horizonDays ?? 7);
  const horizonEndDate = addDaysToDateKey(planFromDate, horizonDays - 1);
  const workingEnd = context.executionWindowsByDay?.get(horizonEndDate)?.windDownStart
    ?? constraints.workingHours.endMinutes;

  /** @type {PlanningInstant} */
  const currentDateTime = { dateKey: currentDate, minutes: currentTimeMinutes };

  /** @type {PlanningInstant} */
  let planningStart = { ...currentDateTime };

  const blockingIntervals = schedulableBlockingIntervals([
    ...(context.commitments ?? []),
    ...commitmentBlocks,
  ]);

  for (const interval of blockingIntervals) {
    if (interval.dateKey !== currentDate) continue;
    if (
      interval.startMinutes <= currentTimeMinutes
      && currentTimeMinutes < interval.endMinutes
    ) {
      planningStart = maxPlanningInstant(planningStart, {
        dateKey: currentDate,
        minutes: interval.endMinutes,
      });
    }
  }

  for (const block of context.stableBlocks ?? []) {
    if (block.type !== ExecutionBlockType.TASK || !block.taskId) continue;
    const task = context.tasks.find((item) => item.id === block.taskId);
    if (task?.status !== 'completed') continue;
    const endInstant = { dateKey: block.dateKey, minutes: block.endMinutes };
    if (comparePlanningInstants(endInstant, currentDateTime) <= 0) {
      planningStart = maxPlanningInstant(planningStart, endInstant);
    }
  }

  return {
    currentDateTime,
    planningStart,
    planningEnd: { dateKey: horizonEndDate, minutes: workingEnd },
    planningDiagnostics: {
      pastFreeTimeRemovedMinutes: 0,
      trimmedFreeSlots: [],
      rescheduledPastTasks: 0,
    },
  };
}

/**
 * Attach planning horizon fields to a context copy.
 *
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} context
 * @param {Array<{ dateKey: string, startMinutes: number, endMinutes: number, type?: string, category?: string }>} [commitmentBlocks]
 * @returns {import('../models/ExecutionContext.ts').ExecutionContext}
 */
export function enrichContextWithPlanningHorizon(context, commitmentBlocks = []) {
  const horizon = resolvePlanningHorizon(context, commitmentBlocks);
  return {
    ...context,
    horizonDays: context.horizonDays ?? 7,
    ...horizon,
  };
}

/**
 * Trim free windows to planningStart and track diagnostics.
 *
 * @param {import('./utils.js').FreeWindow[]} windows
 * @param {string} dateKey
 * @param {PlanningInstant} planningStart
 * @param {PlanningDiagnostics} diagnostics
 * @param {number} minWindowMinutes
 * @returns {import('./utils.js').FreeWindow[]}
 */
export function trimFreeWindowsToPlanningStart(
  windows,
  dateKey,
  planningStart,
  diagnostics,
  minWindowMinutes = 15,
) {
  if (dateKey < planningStart.dateKey) {
    const removed = windows.reduce((sum, w) => sum + (w.endMinutes - w.startMinutes), 0);
    diagnostics.pastFreeTimeRemovedMinutes += removed;
    return [];
  }

  /** @type {import('./utils.js').FreeWindow[]} */
  const trimmed = [];

  for (const window of windows) {
    if (dateKey === planningStart.dateKey && window.endMinutes <= planningStart.minutes) {
      diagnostics.pastFreeTimeRemovedMinutes += window.endMinutes - window.startMinutes;
      continue;
    }

    let startMinutes = window.startMinutes;
    if (dateKey === planningStart.dateKey && startMinutes < planningStart.minutes) {
      diagnostics.trimmedFreeSlots.push({
        dateKey,
        beforeStart: window.startMinutes,
        beforeEnd: window.endMinutes,
        afterStart: planningStart.minutes,
        afterEnd: window.endMinutes,
      });
      startMinutes = planningStart.minutes;
    }

    if (window.endMinutes - startMinutes >= minWindowMinutes) {
      trimmed.push({ ...window, startMinutes });
    } else if (startMinutes > window.startMinutes) {
      diagnostics.pastFreeTimeRemovedMinutes += window.endMinutes - window.startMinutes;
    }
  }

  return trimmed;
}

/**
 * Remove generated task blocks before planningStart; return tasks to the pool.
 *
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} context
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} taskBlocks
 * @param {import('../models/ExecutionTask.ts').ExecutionTask[]} unscheduledTasks
 * @returns {{ taskBlocks: import('../models/ExecutionBlock.ts').ExecutionBlock[], unscheduledTasks: import('../models/ExecutionTask.ts').ExecutionTask[] }}
 */
export function enforcePlanningHorizonOnTaskBlocks(context, taskBlocks, unscheduledTasks) {
  const { planningStart, planningDiagnostics } = context;
  if (!planningStart) {
    return { taskBlocks, unscheduledTasks };
  }

  /** @type {import('../models/ExecutionBlock.ts').ExecutionBlock[]} */
  const kept = [];
  /** @type {import('../models/ExecutionTask.ts').ExecutionTask[]} */
  const rescheduled = [...unscheduledTasks];
  const rescheduledIds = new Set(unscheduledTasks.map((task) => task.id));

  for (const block of taskBlocks) {
    if (block.type !== ExecutionBlockType.TASK || !block.taskId) {
      kept.push(block);
      continue;
    }

    if (isBlockBeforePlanningStart(block, planningStart)) {
      planningDiagnostics.rescheduledPastTasks += 1;
      const task = context.tasks.find((item) => item.id === block.taskId);
      if (task && !rescheduledIds.has(task.id)) {
        rescheduled.push(task);
        rescheduledIds.add(task.id);
      }
      continue;
    }

    kept.push(block);
  }

  return { taskBlocks: kept, unscheduledTasks: rescheduled };
}

/**
 * Assert every generated task block starts at or after planningStart.
 *
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} timeline
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} context
 * @returns {Array<{ taskId?: string, dateKey: string, startMinutes: number }>}
 */
export function findPlanningHorizonViolations(timeline, context) {
  const { planningStart } = context;
  if (!planningStart) return [];

  return timeline.blocks
    .filter((block) => block.type === ExecutionBlockType.TASK)
    .filter((block) => isBlockBeforePlanningStart(block, planningStart))
    .map((block) => ({
      taskId: block.taskId,
      dateKey: block.dateKey,
      startMinutes: block.startMinutes,
    }));
}
