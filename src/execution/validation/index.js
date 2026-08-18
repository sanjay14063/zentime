/**
 * Validation layer — ExecutionContext integrity checks.
 */

export {
  validateExecutionContext,
  validateCompletedTasks,
  validateDependencyIntegrity,
  validateDuplicateIds,
  validateImpossibleConstraints,
  validateInvalidDeadlines,
  validateMissingDurations,
} from './validateExecutionContext.js';

export { aggregatePassResults } from './helpers.js';
