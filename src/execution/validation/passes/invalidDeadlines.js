import { deadlineToDateKey } from '../../input/normalizers/helpers.js';
import { createPassResult, issue } from '../helpers.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Normalize and validate task due dates.
 *
 * @param {ExecutionContext} context
 * @returns {{ context: ExecutionContext, result: import('../../models/ExecutionValidation.ts').ValidationPassResult }}
 */
export function validateInvalidDeadlines(context) {
  /** @type {import('../../models/ExecutionValidation.ts').ValidationIssue[]} */
  const issues = [];

  const tasks = context.tasks.map((task) => {
    if (!task.dueDate) return task;

    const normalized = deadlineToDateKey(task.dueDate);
    if (!normalized) {
      issues.push(issue(
        'deadline.invalid',
        `Invalid deadline for "${task.title}" — cleared.`,
        'warning',
        { entityId: task.id, path: `tasks.${task.id}.dueDate` }
      ));
      return { ...task, dueDate: null };
    }

    if (normalized < context.currentDate) {
      issues.push(issue(
        'deadline.past',
        `Deadline for "${task.title}" is in the past (${normalized}).`,
        'warning',
        { entityId: task.id, path: `tasks.${task.id}.dueDate` }
      ));
    }

    if (normalized !== task.dueDate) {
      return { ...task, dueDate: normalized };
    }

    return task;
  });

  return {
    context: { ...context, tasks },
    result: createPassResult('invalidDeadlines', issues),
  };
}
