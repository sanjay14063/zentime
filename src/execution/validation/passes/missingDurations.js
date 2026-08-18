import { createPassResult } from '../helpers.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Annotate tasks with resolved duration metadata.
 *
 * Durations are resolved during normalization (`normalizeExecutionTask`).
 * This pass records informational notes for low-confidence estimates — it
 * never blocks scheduling.
 *
 * @param {ExecutionContext} context
 */
export function validateMissingDurations(context) {
  /** @type {import('../../models/ExecutionValidation.ts').ValidationIssue[]} */
  const issues = [];

  const tasks = context.tasks.map((task) => {
    if (task.status === 'completed') {
      return task.needsDuration ? { ...task, needsDuration: false } : task;
    }

    if (task.durationSource === 'DEFAULT' && task.durationConfidence === 'LOW') {
      issues.push({
        code: 'duration.estimated_default',
        message: `"${task.title}" uses a default ${task.estimatedMinutes}m estimate — add a duration for tighter scheduling.`,
        severity: 'info',
        entityId: task.id,
        path: `tasks.${task.id}.estimatedMinutes`,
      });
    }

    return { ...task, needsDuration: false };
  });

  return {
    context: { ...context, tasks },
    result: createPassResult('missingDurations', issues),
  };
}

/** @deprecated No longer shown to users — kept for legacy imports. */
export const NEEDS_DURATION_MESSAGE =
  'Add a duration for tighter scheduling accuracy.';
