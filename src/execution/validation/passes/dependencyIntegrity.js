import { createPassResult, issue } from '../helpers.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Validate explicit `dependsOn` references and mark tasks with broken or
 * unmet dependencies as blocked. Tasks remain in the context.
 *
 * @param {ExecutionContext} context
 * @returns {{ context: ExecutionContext, result: import('../../models/ExecutionValidation.ts').ValidationPassResult }}
 */
export function validateDependencyIntegrity(context) {
  /** @type {import('../../models/ExecutionValidation.ts').ValidationIssue[]} */
  const issues = [];

  const taskById = new Map(context.tasks.map((t) => [t.id, t]));
  const completedIds = new Set(
    context.tasks.filter((t) => t.status === 'completed').map((t) => t.id)
  );

  const tasks = context.tasks.map((task) => {
    if (task.status === 'completed') return task;

    const deps = task.dependsOn ?? [];
    if (deps.length === 0) return task;

    for (const depId of deps) {
      if (!taskById.has(depId)) {
        issues.push(issue(
          'dependency.missing_reference',
          `Task "${task.title}" depends on missing task "${depId}".`,
          'error',
          { entityId: task.id, path: `tasks.${task.id}.dependsOn` }
        ));
        return {
          ...task,
          isBlocked: true,
          blockedByTaskId: depId,
          blockedByTitle: 'Missing dependency',
          blockedReason: `Depends on missing task "${depId}".`,
        };
      }
    }

    const unmet = deps.filter((depId) => !completedIds.has(depId));
    if (unmet.length > 0) {
      const blocker = taskById.get(unmet[0]);
      issues.push(issue(
        'dependency.unmet',
        `Task "${task.title}" is blocked until dependency "${blocker?.title ?? unmet[0]}" completes.`,
        'info',
        { entityId: task.id, path: `tasks.${task.id}.dependsOn` }
      ));
      return {
        ...task,
        isBlocked: true,
        blockedByTaskId: unmet[0],
        blockedByTitle: blocker?.title ?? 'Dependency',
        blockedReason: `Blocked until "${blocker?.title ?? unmet[0]}" completes.`,
      };
    }

    return task;
  });

  const cycles = detectDependencyCycles(tasks);
  if (cycles.length > 0) {
    for (const cycle of cycles) {
      issues.push(issue(
        'dependency.cycle',
        `Circular dependency detected: ${cycle.join(' → ')}.`,
        'error',
        { path: 'tasks.dependsOn' }
      ));
    }

    const cycleIds = new Set(cycles.flat());
    for (let i = 0; i < tasks.length; i += 1) {
      if (cycleIds.has(tasks[i].id)) {
        tasks[i] = {
          ...tasks[i],
          isBlocked: true,
          blockedReason: 'Part of a circular dependency chain.',
        };
      }
    }
  }

  return {
    context: { ...context, tasks },
    result: createPassResult('dependencyIntegrity', issues),
  };
}

/**
 * @param {import('../../models/ExecutionTask.ts').ExecutionTask[]} tasks
 * @returns {string[][]}
 */
function detectDependencyCycles(tasks) {
  const graph = new Map();
  for (const task of tasks) {
    graph.set(task.id, task.dependsOn ?? []);
  }

  /** @type {string[][]} */
  const cycles = [];
  const visited = new Set();
  const stack = new Set();

  /**
   * @param {string} node
   * @param {string[]} path
   */
  function visit(node, path) {
    if (stack.has(node)) {
      const cycleStart = path.indexOf(node);
      if (cycleStart >= 0) cycles.push(path.slice(cycleStart).concat(node));
      return;
    }
    if (visited.has(node)) return;

    visited.add(node);
    stack.add(node);

    for (const dep of graph.get(node) ?? []) {
      visit(dep, path.concat(node));
    }

    stack.delete(node);
  }

  for (const task of tasks) {
    visit(task.id, []);
  }

  return cycles;
}
