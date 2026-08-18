import { computeExpectedExecutionScore, explainEESDelta } from './expectedExecutionScore.js';
import {
  MIN_MEANINGFUL_IMPROVEMENT,
  MAX_OPTIMIZATION_ITERATIONS,
} from './heuristics.js';
import { OPTIMIZATION_PASSES } from './passes.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';
import { deepClone } from '../utils/clone.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */
/** @typedef {import('./expectedExecutionScore.ts').ExpectedExecutionScoreResult} ExpectedExecutionScoreResult */

/**
 * @typedef {Object} OptimizationDecision
 * @property {string} pass
 * @property {number} iteration
 * @property {number} scoreBefore EES before change (internal)
 * @property {number} scoreAfter EES after change (internal)
 * @property {string[]} reasons Human-readable decision reasons
 * @property {ExpectedExecutionScoreResult} [eesBefore] Internal — not for UI
 * @property {ExpectedExecutionScoreResult} [eesAfter] Internal — not for UI
 */

/**
 * @typedef {Object} ImproveTimelineResult
 * @property {ExecutionTimeline} timeline
 * @property {OptimizationDecision[]} decisions
 * @property {number} iterations
 * @property {number} finalScore EES totalScore
 * @property {number} originalScore EES totalScore at start
 * @property {ExpectedExecutionScoreResult} ees Final EES breakdown (internal)
 */

/**
 * @param {ExecutionTimeline} schedule
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {ExecutionContext} [executionContext]
 * @returns {ExpectedExecutionScoreResult}
 */
function scoreSchedule(schedule, taskContext, executionContext) {
  return computeExpectedExecutionScore(schedule, {
    taskContext,
    executionContext,
    planFromDate: schedule.planFromDate,
    currentDate: executionContext?.currentDate,
  });
}

/**
 * @param {ExecutionTimeline} candidate
 * @param {ExecutionContext} executionContext
 * @param {ExecutionTimeline} commitmentReference
 * @param {ExecutionTimeline} lockedReference
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {boolean}
 */
function satisfiesHardConstraints(candidate, executionContext, commitmentReference, lockedReference, taskContext) {
  const result = validateScheduleHardConstraints(candidate, executionContext, {
    commitmentReference,
    lockedReference,
    taskContext,
  });
  return result.valid;
}

/**
 * Iteratively apply passes. Accept only candidates that:
 * 1. Satisfy all HARD constraints (feasibility)
 * 2. Improve Expected Execution Score (soft objective)
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {{ maxIterations?: number, minImprovement?: number, executionContext?: ExecutionContext, commitmentReference?: ExecutionTimeline }} [options]
 * @returns {ImproveTimelineResult}
 */
export function improveTimelineIteratively(timeline, taskContext, options = {}) {
  const maxIterations = options.maxIterations ?? MAX_OPTIMIZATION_ITERATIONS;
  const minImprovement = options.minImprovement ?? MIN_MEANINGFUL_IMPROVEMENT;
  const executionContext = options.executionContext;
  const commitmentReference = options.commitmentReference ?? timeline;

  if (executionContext) {
    const baselineValid = validateScheduleHardConstraints(timeline, executionContext, {
      commitmentReference,
      taskContext,
    });
    if (!baselineValid.valid) {
      return {
        timeline: deepClone(timeline),
        decisions: [],
        iterations: 0,
        finalScore: scoreSchedule(timeline, taskContext, executionContext).totalScore,
        originalScore: scoreSchedule(timeline, taskContext, executionContext).totalScore,
        ees: scoreSchedule(timeline, taskContext, executionContext),
      };
    }
  }

  let current = deepClone(timeline);
  let currentEES = scoreSchedule(current, taskContext, executionContext);
  const originalScore = currentEES.totalScore;

  /** @type {OptimizationDecision[]} */
  const decisions = [];

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let improved = false;

    for (const { name, fn } of OPTIMIZATION_PASSES) {
      const result = fn(current, taskContext, executionContext);
      if (!result.changed) continue;

      if (executionContext && !satisfiesHardConstraints(
        result.timeline,
        executionContext,
        commitmentReference,
        current,
        taskContext
      )) {
        continue;
      }

      const candidateEES = scoreSchedule(result.timeline, taskContext, executionContext);
      const delta = candidateEES.totalScore - currentEES.totalScore;

      if (delta >= minImprovement) {
        const reasons = explainEESDelta(currentEES, candidateEES, result.reasons);
        decisions.push({
          pass: name,
          iteration,
          scoreBefore: currentEES.totalScore,
          scoreAfter: candidateEES.totalScore,
          reasons,
          eesBefore: currentEES,
          eesAfter: candidateEES,
        });
        current = result.timeline;
        currentEES = candidateEES;
        improved = true;
      }
    }

    if (!improved) break;
  }

  return {
    timeline: current,
    decisions,
    iterations: decisions.length > 0
      ? Math.max(...decisions.map((d) => d.iteration)) + 1
      : 0,
    finalScore: currentEES.totalScore,
    originalScore,
    ees: currentEES,
  };
}
