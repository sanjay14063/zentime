import { buildExecutionContext } from '../input/buildExecutionContext.js';
import { validateExecutionContext } from '../validation/validateExecutionContext.js';
import { runSchedulerV1 } from '../scheduling/schedulerV1.js';
import { buildScheduleInputFromLegacy } from './scheduleInput.js';
import { buildScheduleExplainability } from '../explain/buildScheduleExplainability.js';
import { optimizeTimeline } from '../optimization/optimizeTimeline.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';
import { buildTaskContext } from '../optimization/buildTaskContext.js';
import { findPlanningHorizonViolations } from '../scheduling/planningHorizon.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../scheduling/schedulerV1.js').SchedulerV1Result} SchedulerV1Result */
/** @typedef {import('../models/ScheduleExplainability.ts').ScheduleExplainability} ScheduleExplainability */

/**
 * @typedef {SchedulerV1Result & {
 *   context: ExecutionContext,
 *   input: Record<string, unknown>,
 *   explainability: ScheduleExplainability,
 *   optimization?: import('../optimization/optimizeTimeline.js').OptimizationResult,
 * }} ScheduleResult
 */

/**
 * Single scheduling entry point for the application.
 * All pages must schedule through this function.
 *
 * Pipeline order is fixed and explanations come last:
 *
 *   ExecutionContext → validation → scoring → initial placement →
 *   optimization → final ExecutionBlocks → explanations → UI
 *
 * Nothing between placement and optimization produces user-facing reasons, so
 * the debug panel can only ever describe the final schedule.
 *
 * @param {Record<string, unknown>} [input]
 * @param {{ optimize?: boolean, horizonDays?: number }} [options]
 * @returns {ScheduleResult}
 */
export function runSchedule(input = {}, options = {}) {
  const normalizedInput = buildScheduleInputFromLegacy(input);
  const context = validateExecutionContext(buildExecutionContext(normalizedInput));
  const schedulerResult = runSchedulerV1(context, {
    horizonDays: normalizedInput.horizonDays ?? 7,
  });

  const schedulingContext = schedulerResult.context ?? context;

  let timeline = schedulerResult.timeline;
  /** @type {import('../optimization/optimizeTimeline.js').OptimizationResult | undefined} */
  let optimization;

  const shouldOptimize = options.optimize !== false;

  if (shouldOptimize) {
    optimization = optimizeTimeline(timeline, {
      tasks: schedulingContext.tasks,
      currentDate: schedulingContext.currentDate,
      executionContext: schedulingContext,
    });
    timeline = optimization.timeline;

    const taskContext = buildTaskContext(schedulingContext.tasks);
    const hardCheck = validateScheduleHardConstraints(timeline, schedulingContext, {
      commitmentReference: schedulerResult.timeline,
      taskContext,
    });
    if (!hardCheck.valid) {
      timeline = schedulerResult.timeline;
      optimization = {
        ...optimization,
        timeline,
        strategy: 'baseline',
        revertedFromInvalidOptimization: true,
      };
    }

    const horizonViolations = findPlanningHorizonViolations(timeline, schedulingContext);
    if (horizonViolations.length > 0 && import.meta.env?.DEV) {
      console.error('[ZenTime] Planning horizon invariant violated after optimization', horizonViolations);
    }
  }

  const explainability = buildScheduleExplainability({
    context: schedulingContext,
    timeline,
    unscheduledTasks: schedulerResult.unscheduledTasks,
    deferredTasks: schedulerResult.deferredTasks,
    tasksNeedingDuration: schedulerResult.tasksNeedingDuration,
    scoredTasks: schedulerResult.scoredTasks,
    optimization: optimization ?? null,
    engineVersion: schedulerResult.version,
  });

  return {
    ...schedulerResult,
    timeline,
    context: schedulingContext,
    input: normalizedInput,
    explainability,
    optimization,
  };
}
