/**
 * Legacy adapter — maps EES to the previous ExpectedExecutionScore shape.
 * EES ({@link computeExpectedExecutionScore}) is the canonical internal metric.
 */

import {
  OPTIMIZATION_OBJECTIVE,
  OPTIMIZATION_OBJECTIVE_LABEL,
} from './objective.js';
import { computeExpectedExecutionScore } from './expectedExecutionScore.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExpectedExecutionScore.ts').ExpectedExecutionScore} ExpectedExecutionScore */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * @param {import('./expectedExecutionScore.ts').ExpectedExecutionScoreResult} ees
 * @returns {ExpectedExecutionScore}
 */
function mapEESToLegacyScore(ees) {
  const rewards = ees.breakdown
    .filter((b) => b.kind === 'reward')
    .map((b) => ({
      key: b.key,
      label: b.label,
      score: b.rawScore,
      weight: b.weight,
      weightedContribution: b.contribution,
      kind: 'reward',
      description: b.label,
    }));

  const constraints = ees.breakdown
    .filter((b) => b.kind === 'penalty')
    .map((b) => ({
      key: b.key,
      label: b.label,
      score: b.rawScore,
      weight: b.weight,
      weightedContribution: b.contribution,
      penaltyContribution: Math.abs(b.contribution),
      kind: 'constraint',
      description: b.label,
    }));

  return {
    objective: OPTIMIZATION_OBJECTIVE,
    objectiveLabel: OPTIMIZATION_OBJECTIVE_LABEL,
    total: clamp(ees.totalScore, 0, 100),
    rewardSubtotal: ees.rewardSubtotal,
    constraintPenalty: ees.penaltyTotal,
    rewards,
    constraints,
    dimensions: [...rewards, ...constraints],
  };
}

/**
 * Score a timeline via Expected Execution Score (internal).
 *
 * @param {ExecutionTimeline} candidate
 * @param {ExecutionTimeline} [_reference]
 * @param {Map<string, TaskContextEntry>} [taskContext]
 * @param {import('../models/ExecutionContext.ts').ExecutionContext} [executionContext]
 * @returns {ExpectedExecutionScore}
 */
export function scoreExpectedExecution(candidate, _reference, taskContext = new Map(), executionContext) {
  const ees = computeExpectedExecutionScore(candidate, {
    taskContext,
    executionContext,
    planFromDate: candidate.planFromDate,
    currentDate: executionContext?.currentDate,
  });
  return mapEESToLegacyScore(ees);
}
