import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import { horizonDateKeys } from '../utils.js';
import { syncRecoveryBlocks } from '../../optimization/recoverySync.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * Pass 6 — Assemble commitment, task, and recovery blocks into the timeline.
 *
 * Recovery is no longer inferred from gaps between tasks: the session planner
 * books it explicitly when it opens the next session, so this pass only has to
 * sort and group what already exists.
 *
 * @param {ExecutionContext} context
 * @param {{
 *   commitmentBlocks: ExecutionBlock[],
 *   taskBlocks: ExecutionBlock[],
 *   recoveryBlocks?: ExecutionBlock[],
 *   unscheduledTasks: import('../../models/ExecutionTask.ts').ExecutionTask[],
 *   deferredTasks: import('../../models/ExecutionTask.ts').ExecutionTask[],
 * }} state
 * @param {{ horizonDays?: number }} [options]
 * @returns {{ timeline: ExecutionTimeline, blocks: ExecutionBlock[] }}
 */
export function generateExecutionBlocks(context, state, options = {}) {
  const horizonDays = options.horizonDays ?? 7;
  const dateKeys = horizonDateKeys(context.planFromDate, horizonDays);

  const allBlocks = syncRecoveryBlocks([
    ...state.commitmentBlocks,
    ...state.taskBlocks,
    ...(state.recoveryBlocks ?? []),
  ], context.schedulingConfig).sort((a, b) => {
    const dateDiff = a.dateKey.localeCompare(b.dateKey);
    if (dateDiff !== 0) return dateDiff;
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    return a.id.localeCompare(b.id);
  });

  const days = dateKeys.map((dateKey) => {
    const dayBlocks = allBlocks.filter((b) => b.dateKey === dateKey);
    const taskMinutes = dayBlocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);
    const totalScheduledMinutes = dayBlocks.reduce(
      (sum, b) => sum + (b.endMinutes - b.startMinutes),
      0
    );
    return {
      dateKey,
      blocks: dayBlocks,
      totalScheduledMinutes,
      taskMinutes,
      isToday: dateKey === context.currentDate,
    };
  });

  const timeline = {
    planFromDate: context.planFromDate,
    horizonDays,
    generatedAt: context.asOf,
    days,
    blocks: allBlocks,
  };

  return { timeline, blocks: allBlocks };
}
