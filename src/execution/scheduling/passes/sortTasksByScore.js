import { scoreTasks } from '../../priority/scoreTask.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */

/**
 * Pass 3 — Sort incomplete, non-blocked tasks by priority score (deterministic).
 *
 * @param {ExecutionContext} context
 * @returns {{ rankedTasks: ExecutionTask[], state: { rankedTasks: ExecutionTask[] } }}
 */
export function sortTasksByScore(context) {
  const scoredTasks = scoreTasks(context)
    .filter(({ task }) => {
      if (task.status === 'completed') return false;
      if (!task.isBlocked) return true;
      // Dependency-blocked tasks may unlock during pass 4 once deps are placed.
      return (task.dependsOn?.length ?? 0) > 0;
    });

  const rankedTasks = scoredTasks.map(({ task }) => task);

  return {
    rankedTasks,
    scoredTasks,
    state: { rankedTasks, scoredTasks },
  };
}
