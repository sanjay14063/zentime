import { insertCommitments } from './passes/insertCommitments.js';
import { computeFreeTime } from './passes/computeFreeTime.js';
import { sortTasksByScore } from './passes/sortTasksByScore.js';
import { resolveDependencies } from './passes/resolveDependencies.js';
import { prepareWorkSegments } from './passes/prepareWorkSegments.js';
import { buildWorkSessions } from './passes/buildWorkSessions.js';
import { enforcePlanningHorizon } from './passes/enforcePlanningHorizon.js';
import { generateExecutionBlocks } from './passes/generateExecutionBlocks.js';
import { enrichContextWithPlanningHorizon, findPlanningHorizonViolations } from './planningHorizon.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * @typedef {Object} SchedulerV1Result
 * @property {ExecutionTimeline} timeline
 * @property {import('../models/ExecutionTask.ts').ExecutionTask[]} unscheduledTasks
 * @property {import('../models/ExecutionTask.ts').ExecutionTask[]} deferredTasks
 * @property {import('../models/ExecutionTask.ts').ExecutionTask[]} tasksNeedingDuration
 * @property {Array<{ task: import('../models/ExecutionTask.ts').ExecutionTask, score: import('../models/TaskPriorityScore.ts').TaskPriorityScore }>} scoredTasks
 * @property {import('../models/WorkSession.ts').WorkSession[]} sessions
 * @property {import('../explain/placementFactors.js').PlacementRecord[]} placements
 * @property {ExecutionContext} context
 * @property {string} version
 */

/**
 * Scheduler Version 1 — deterministic pipeline that plans in work sessions.
 *
 * Pass 5 is session-based: rather than searching for a slot per task, it opens a
 * session sized from `config/schedulingConfig.js`, fills it with compatible
 * tasks, books recovery, and moves on to the next session.
 *
 * Does not mutate the input context.
 *
 * @param {ExecutionContext} context Validated execution context
 * @param {{ horizonDays?: number }} [options]
 * @returns {SchedulerV1Result}
 */
export function runSchedulerV1(context, options = {}) {
  const pass1 = insertCommitments(context);
  const schedulingContext = enrichContextWithPlanningHorizon(context, pass1.commitmentBlocks);
  const pass2 = computeFreeTime(schedulingContext, pass1.state, options);
  const pass3 = sortTasksByScore(schedulingContext);
  const pass4 = resolveDependencies(schedulingContext, pass3.state);
  const pass4b = prepareWorkSegments(schedulingContext, pass4.state, pass3.scoredTasks);
  const pass5 = buildWorkSessions(schedulingContext, {
    commitmentBlocks: pass1.commitmentBlocks,
    freeWindowsByDay: pass2.freeWindowsByDay,
    dailyCapacityByDay: pass2.dailyCapacityByDay,
    dailyHardCeilingByDay: pass2.dailyHardCeilingByDay,
    dailyCapacityModelByDay: pass2.dailyCapacityModelByDay,
    workSegments: pass4b.workSegments,
  }, options);
  const pass5b = enforcePlanningHorizon(schedulingContext, {
    taskBlocks: pass5.taskBlocks,
    unscheduledTasks: pass5.unscheduledTasks,
  });
  const pass6 = generateExecutionBlocks(schedulingContext, {
    commitmentBlocks: pass1.commitmentBlocks,
    taskBlocks: pass5b.taskBlocks,
    recoveryBlocks: pass5.recoveryBlocks,
    unscheduledTasks: pass5b.unscheduledTasks,
    deferredTasks: pass4.deferredTasks,
  }, options);

  if (import.meta.env?.DEV) {
    const violations = findPlanningHorizonViolations(pass6.timeline, schedulingContext);
    if (violations.length > 0) {
      console.error('[ZenTime] Planning horizon invariant violated', violations);
    }
  }

  return {
    timeline: pass6.timeline,
    unscheduledTasks: [
      ...pass5b.unscheduledTasks,
      ...pass4.deferredTasks,
      ...pass4.tasksNeedingDuration,
    ],
    deferredTasks: pass4.deferredTasks,
    tasksNeedingDuration: pass4.tasksNeedingDuration,
    scoredTasks: pass3.scoredTasks,
    sessions: pass5.sessions,
    placements: pass5.placements,
    context: schedulingContext,
    version: '1.0.0',
  };
}
