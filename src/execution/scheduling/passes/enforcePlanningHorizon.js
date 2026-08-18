/**
 * Pass 5b — Drop task blocks that violate planningStart; return them to the pool.
 *
 * @module scheduling/passes/enforcePlanningHorizon
 */

import { enforcePlanningHorizonOnTaskBlocks } from '../planningHorizon.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */

/**
 * @param {ExecutionContext} context
 * @param {{
 *   taskBlocks: ExecutionBlock[],
 *   unscheduledTasks: ExecutionTask[],
 * }} state
 */
export function enforcePlanningHorizon(context, state) {
  const result = enforcePlanningHorizonOnTaskBlocks(
    context,
    state.taskBlocks,
    state.unscheduledTasks,
  );

  return {
    taskBlocks: result.taskBlocks,
    unscheduledTasks: result.unscheduledTasks,
    state: {
      taskBlocks: result.taskBlocks,
      unscheduledTasks: result.unscheduledTasks,
    },
  };
}
