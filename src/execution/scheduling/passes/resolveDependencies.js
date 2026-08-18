/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */

/**
 * Pass 4 — Resolve dependencies; produce schedulable order.
 *
 * All tasks with a resolved duration (including estimates) are eligible for
 * scheduling. Duration confidence affects segment splitting downstream.
 *
 * @param {ExecutionContext} context
 * @param {{ rankedTasks: ExecutionTask[] }} state
 */
export function resolveDependencies(context, state) {
  const satisfied = new Set(
    context.tasks.filter((t) => t.status === 'completed').map((t) => t.id)
  );

  const candidates = state.rankedTasks.filter((task) => task.estimatedMinutes > 0);

  /** @type {ExecutionTask[]} */
  const schedulableTasks = [];
  /** @type {Set<string>} */
  const scheduledIds = new Set();

  let progress = true;
  while (progress) {
    progress = false;
    for (const task of candidates) {
      if (scheduledIds.has(task.id)) continue;

      const deps = task.dependsOn ?? [];
      const unmet = deps.some((depId) => !satisfied.has(depId));
      if (unmet) continue;

      schedulableTasks.push(task);
      scheduledIds.add(task.id);
      satisfied.add(task.id);
      progress = true;
    }
  }

  /** @type {ExecutionTask[]} */
  const deferredTasks = candidates.filter((task) => !scheduledIds.has(task.id));

  return {
    schedulableTasks,
    deferredTasks,
    tasksNeedingDuration: [],
    state: {
      schedulableTasks,
      deferredTasks,
      tasksNeedingDuration: [],
    },
  };
}
