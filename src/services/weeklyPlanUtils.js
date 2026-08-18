/**
 * Legacy weekly-plan shape helpers for UI adapters.
 * Scheduling logic lives in src/execution/ — these only slice/format plan output.
 */

import { toLocalDateKey } from '../execution/utils/dates.js';

export { toLocalDateKey };

/**
 * @param {Record<string, unknown>} weeklyPlan
 * @param {Date|string} targetDate
 */
export function getDayScheduleFromWeekly(weeklyPlan, targetDate) {
  const dateKey = toLocalDateKey(targetDate);
  const day = weeklyPlan.days?.[dateKey];
  if (!day) {
    return {
      date: dateKey,
      timetable: [],
      scheduledTasks: [],
      scheduledCommitments: [],
      blockedTasks: weeklyPlan.blockedTasks || [],
      unscheduledTasks: weeklyPlan.unscheduledTasks || [],
      diagnostics: weeklyPlan.diagnostics,
      strategy: weeklyPlan.strategy,
      warnings: weeklyPlan.warnings,
    };
  }

  return {
    date: dateKey,
    timetable: day.timetable,
    scheduledTasks: day.generatedBlocks,
    scheduledCommitments: day.fixedBlocks,
    recoveryBlocks: day.recoveryBlocks ?? [],
    blockedTasks: weeklyPlan.blockedTasks,
    unscheduledTasks: weeklyPlan.unscheduledTasks,
    freeTimeBlocks: [],
    diagnostics: { ...weeklyPlan.diagnostics, ...day.diagnostics, date: dateKey },
    strategy: weeklyPlan.strategy,
    warnings: weeklyPlan.warnings,
  };
}

/**
 * @param {Record<string, unknown>} weeklyPlan
 * @returns {Record<number, unknown[]>}
 */
export function getWeekBlocksFromPlan(weeklyPlan) {
  /** @type {Record<number, unknown[]>} */
  const blocksByDay = {};
  (weeklyPlan.dateKeys ?? []).forEach((dateKey) => {
    const day = weeklyPlan.days?.[dateKey];
    if (!day) return;
    const dayNum = day.dayOfWeek;
    blocksByDay[dayNum] = [
      ...day.fixedBlocks,
      ...day.generatedBlocks,
      ...(day.recoveryBlocks ?? []),
    ].map((block) => ({
      ...block,
      id: block.layer === 'generated' || block.isGeneratedSchedule
        ? `generated-${block.id}`
        : block.id,
    }));
  });
  return blocksByDay;
}

/**
 * @param {Record<string, unknown>|null|undefined} weeklyPlan
 * @returns {Map<string, string>}
 */
export function extractStableAllocations(weeklyPlan) {
  const map = new Map();
  if (!weeklyPlan?.generatedBlocks) return map;
  weeklyPlan.generatedBlocks.forEach((block) => {
    if (block.taskId && block.dateKey) map.set(block.taskId, block.dateKey);
  });
  return map;
}
