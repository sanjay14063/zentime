import { createPassResult, issue } from '../helpers.js';

/** @typedef {import('../../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Detect duplicate IDs across tasks, projects, and commitments.
 *
 * @param {ExecutionContext} context
 * @returns {{ context: ExecutionContext, result: import('../../models/ExecutionValidation.ts').ValidationPassResult }}
 */
export function validateDuplicateIds(context) {
  /** @type {import('../../models/ExecutionValidation.ts').ValidationIssue[]} */
  const issues = [];

  collectDuplicates(context.tasks.map((t) => t.id), 'task', issues);
  collectDuplicates(context.projects.map((p) => p.id), 'project', issues);
  collectCommitmentDuplicates(context.commitments, issues);

  const emptyTasks = context.tasks.filter((t) => !t.id);
  for (const task of emptyTasks) {
    issues.push(issue(
      'duplicate_id.missing_task_id',
      `Task "${task.title}" is missing an ID.`,
      'error',
      { path: 'tasks.id' }
    ));
  }

  return {
    context,
    result: createPassResult('duplicateIds', issues),
  };
}

/**
 * @param {string[]} ids
 * @param {'task'|'project'|'commitment'} kind
 * @param {import('../../models/ExecutionValidation.ts').ValidationIssue[]} issues
 */
function collectDuplicates(ids, kind, issues) {
  const seen = new Map();
  for (const id of ids) {
    if (!id) continue;
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }

  for (const [id, count] of seen.entries()) {
    if (count > 1) {
      issues.push(issue(
        `duplicate_id.${kind}`,
        `Duplicate ${kind} ID "${id}" appears ${count} times.`,
        'error',
        { entityId: id, path: `${kind}s.${id}` }
      ));
    }
  }
}

/**
 * Commitments may reuse source IDs across days (recurring anchors).
 * Flag duplicates only when the same id occurs twice on the same day/time.
 * @param {import('../../models/Commitment.ts').Commitment[]} commitments
 * @param {import('../../models/ExecutionValidation.ts').ValidationIssue[]} issues
 */
function collectCommitmentDuplicates(commitments, issues) {
  const seen = new Map();
  for (const c of commitments) {
    const key = `${c.id}|${c.dateKey}|${c.startMinutes}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }

  for (const [key, count] of seen.entries()) {
    if (count > 1) {
      const [id] = key.split('|');
      issues.push(issue(
        'duplicate_id.commitment',
        `Duplicate commitment "${id}" appears ${count} times at the same slot.`,
        'error',
        { entityId: id, path: 'commitments' }
      ));
    }
  }
}
