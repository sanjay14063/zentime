/**
 * Execution Engine — public entry point.
 */

export { runSchedule, createExecutionEngine, EXECUTION_ENGINE_VERSION } from './engine/index.js';
export { buildScheduleExplainability, getTaskExplanation, formatSchedulingWhy } from './explain/index.js';
export { toLegacyDaySchedule, toLegacyWeeklyPlan, toWeekBlocks } from './adapters/timelineAdapter.js';
export {
  validateScheduleHardConstraints,
  isScheduleValid,
  HARD_CONSTRAINT_CODES,
} from './constraints/index.js';
