import { validateCompletedTasks } from './passes/completedTasks.js';
import { validateDependencyIntegrity } from './passes/dependencyIntegrity.js';
import { validateDuplicateIds } from './passes/duplicateIds.js';
import { validateImpossibleConstraints } from './passes/impossibleConstraints.js';
import { validateInvalidDeadlines } from './passes/invalidDeadlines.js';
import { validateMissingDurations } from './passes/missingDurations.js';
import { aggregatePassResults } from './helpers.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * Run all validation passes on an ExecutionContext.
 *
 * Mutates task fields in-place through immutable updates (deadlines, blocked
 * flags, `needsDuration`). Does not invoke the scheduler.
 *
 * @param {ExecutionContext} context
 * @returns {ExecutionContext}
 */
export function validateExecutionContext(context) {
  let current = context;
  const passResults = [];

  const run = (fn, ...args) => {
    const outcome = fn(current, ...args);
    current = outcome.context;
    passResults.push(outcome.result);
  };

  run(validateDuplicateIds);
  run(validateImpossibleConstraints);
  run(validateCompletedTasks);
  run(validateDependencyIntegrity);
  run(validateMissingDurations);
  run(validateInvalidDeadlines);

  const validation = aggregatePassResults(passResults);

  return {
    ...current,
    validation,
  };
}

export {
  validateCompletedTasks,
  validateDependencyIntegrity,
  validateDuplicateIds,
  validateImpossibleConstraints,
  validateInvalidDeadlines,
  validateMissingDurations,
};
