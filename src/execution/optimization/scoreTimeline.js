import { scoreExpectedExecution } from './scoreExpectedExecution.js';

export { computeExpectedExecutionScore, explainEESDelta, EES_WEIGHTS } from './expectedExecutionScore.js';

/** @typedef {import('../models/ExpectedExecutionScore.ts').ExpectedExecutionScore} ExpectedExecutionScore */

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} candidate
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline} [reference]
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} [taskContext]
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} [executionContext]
 * @returns {ExpectedExecutionScore}
 */
export function scoreTimeline(candidate, reference, taskContext, executionContext) {
  return scoreExpectedExecution(candidate, reference, taskContext, executionContext);
}

export { scoreExpectedExecution };
