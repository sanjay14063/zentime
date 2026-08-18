/**
 * Scheduling layer — Scheduler v1 pipeline.
 */

export { runSchedulerV1 } from './schedulerV1.js';

export { insertCommitments } from './passes/insertCommitments.js';
export { computeFreeTime } from './passes/computeFreeTime.js';
export { sortTasksByScore } from './passes/sortTasksByScore.js';
export { resolveDependencies } from './passes/resolveDependencies.js';
export { prepareWorkSegments } from './passes/prepareWorkSegments.js';
export { buildWorkSessions } from './passes/buildWorkSessions.js';
export { generateExecutionBlocks } from './passes/generateExecutionBlocks.js';

export {
  chooseSession,
  createDayPlanState,
  planDaySessions,
} from './sessions/planDaySessions.js';
export { fillSession, isCompatible, sessionEnergy } from './sessions/fillSession.js';
export { reserveLunch } from './sessions/reserveLunch.js';

export {
  getDailyCapacityMinutes,
  inferEnergyFromTitle,
  resolveTaskDuration,
  splitIntoWorkSegments,
} from './heuristics.js';

export {
  scoreSlotQuality,
  scoreTaskEnergyFit,
  scoreEnergyMisalignment,
  scoreEnergyAwareWindowPlacement,
  computeEffectiveAvailableMinutes,
  annotateWindowsWithQuality,
  describeSlotQuality,
  historicalQualityFromProfiles,
  historicalQualityFromExecutionProfiles,
  blendHistoricalQuality,
  MIN_ENERGY_PROFILE_SAMPLES,
  MIN_EXECUTION_WINDOW_SAMPLES,
} from './slotQuality.js';

export { horizonDateKeys, rangesOverlapMinutes } from './utils.js';
