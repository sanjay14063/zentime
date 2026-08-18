import { createPassResult, issue } from '../helpers.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Ensure completed tasks are labelled correctly and surface informational notes.
 * Completed tasks remain in the context but are not schedulable.
 *
 * @param {ExecutionContext} context
 * @returns {{ context: ExecutionContext, result: import('../../models/ExecutionValidation.ts').ValidationPassResult }}
 */
export function validateCompletedTasks(context) {
  /** @type {import('../../models/ExecutionValidation.ts').ValidationIssue[]} */
  const issues = [];

  const tasks = context.tasks.map((task) => {
    if (task.status === 'completed') {
      issues.push(issue(
        'completed_task.present',
        `Task "${task.title}" is completed and will not be scheduled.`,
        'info',
        { entityId: task.id, path: `tasks.${task.id}.status` }
      ));
      return task;
    }

    if (task.status !== 'completed' && (task.status === 'skipped')) {
      return task;
    }

    return task;
  });

  return {
    context: { ...context, tasks },
    result: createPassResult('completedTasks', issues),
  };
}
