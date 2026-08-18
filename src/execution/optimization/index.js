/**
 * Optimization layer — timeline refinement via Expected Execution scoring.
 *
 * @see ./PHILOSOPHY.md
 */

export { optimizeTimeline } from './optimizeTimeline.js';
export {
  scoreTimeline,
  scoreExpectedExecution,
  computeExpectedExecutionScore,
  explainEESDelta,
  EES_WEIGHTS,
} from './scoreTimeline.js';
export { improveTimelineIteratively } from './improveTimeline.js';
export { buildTaskContext, resolveCognitiveLoad } from './buildTaskContext.js';
export {
  computeDayShape,
  computeScheduleShape,
  aggregateDayScore,
} from './dayShape.js';
export { passDayCompaction } from './dayCompaction.js';
export {
  analyzeTimeline,
  getPlanningUtilization,
  estimatePlacementConfidence,
} from './heuristics.js';
export {
  OPTIMIZATION_OBJECTIVE,
  OPTIMIZATION_OBJECTIVE_LABEL,
  EXPECTED_EXECUTION_DEFINITION,
  REWARD_DIMENSIONS,
  CONSTRAINT_DIMENSIONS,
  REWARD_KEYS,
  CONSTRAINT_KEYS,
} from './objective.js';

export {
  cloneTimeline,
  rebuildTimeline,
  dailyTaskMinutes,
  splitLongTaskBlock,
} from './timelineUtils.js';
export { syncRecoveryBlocks, isDerivedRecoveryBlock } from './recoverySync.js';

export { generateOriginalCandidate } from './candidates/original.js';
export { generateBalancedCandidate } from './candidates/balanced.js';
export { generateBatchedCandidate } from './candidates/batched.js';
export { generateRecoveryCandidate } from './candidates/recovery.js';
