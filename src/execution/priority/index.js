/**
 * Task priority engine — deterministic urgency scoring.
 */

export { scoreTask, scoreTasks, computeConfidence, buildExplanation } from './scoreTask.js';

export {
  scoreDeadlineUrgency,
  scorePriority,
  scoreDependencyChain,
  scoreProjectImportance,
  scoreEstimatedDuration,
  scoreTaskAge,
  scoreOverduePenalty,
  scoreCalendarPressure,
  scoreAvailableFocusTime,
  getTodayCapacity,
  daysBetweenDateKeys,
} from './components.js';
