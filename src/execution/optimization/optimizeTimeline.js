import { deepClone } from '../utils/clone.js';
import { buildTaskContext } from './buildTaskContext.js';
import { improveTimelineIteratively } from './improveTimeline.js';
import { scoreTimeline } from './scoreTimeline.js';
import { generateOriginalCandidate } from './candidates/original.js';
import { syncRecoveryBlocks } from './recoverySync.js';
import { rebuildTimeline } from './timelineUtils.js';
import { validateScheduleHardConstraints } from '../constraints/validateScheduleHardConstraints.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionScore.ts').ExecutionScore} ExecutionScore */
/** @typedef {import('../models/ExecutionTask.ts').ExecutionTask} ExecutionTask */
/** @typedef {import('./improveTimeline.js').OptimizationDecision} OptimizationDecision */

/**
 * @typedef {Object} OptimizationResult
 * @property {ExecutionTimeline} timeline Improved timeline (new object)
 * @property {ExecutionScore} score Winning score after heuristic optimization
 * @property {string} strategy Primary strategy label
 * @property {number} candidateCount Number of optimization steps evaluated
 * @property {number} originalScore Score of the input timeline
 * @property {Array<{ strategy: string, score: number }>} rankings Step history ranked by score
 * @property {OptimizationDecision[]} decisions Explainable optimization decisions
 * @property {number} iterations Iteration count until convergence
 * @property {import('./expectedExecutionScore.ts').ExpectedExecutionScoreResult} [ees] Internal EES — not for UI
 * @property {ExecutionTimeline} baselineTimeline Pre-optimization timeline, for move detection downstream
 */

/**
 * @typedef {Object} OptimizeTimelineOptions
 * @property {ExecutionTask[]} [tasks] Task metadata for cognitive load, momentum, confidence
 * @property {import('../models/ExecutionContext.ts').ExecutionContext} [executionContext]
 * @property {number} [maxIterations]
 * @property {number} [minImprovement]
 * @property {boolean} [enforceBuffers=true] Apply buffer enforcement on baseline before passes
 * @property {string} [currentDate] For completion-probability explanations
 */

function firstValidTimeline(candidates, executionContext, commitmentReference, taskContext) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const check = validateScheduleHardConstraints(candidate, executionContext, {
      commitmentReference,
      taskContext,
    });
    if (check.valid) return candidate;
  }
  return candidates.find(Boolean) ?? null;
}

/**
 * Optimize a timeline using productivity heuristics and Expected Execution scoring.
 *
 * Iteratively applies passes (daily capacity, cognitive balance, context themes,
 * workload variance, recovery buffers, momentum) until no meaningful improvement.
 *
 * Does not mutate the input timeline.
 *
 * @param {ExecutionTimeline} timeline
 * @param {OptimizeTimelineOptions} [options]
 * @returns {OptimizationResult}
 */
export function optimizeTimeline(timeline, options = {}) {
  const baseline = deepClone(timeline);
  const taskContext = buildTaskContext(options.tasks ?? []);

  const buffered = options.enforceBuffers !== false
    ? generateOriginalCandidate(baseline, options.executionContext).timeline
    : baseline;

  const originalScore = scoreTimeline(buffered, baseline, taskContext, options.executionContext);

  const improved = improveTimelineIteratively(buffered, taskContext, {
    maxIterations: options.maxIterations,
    minImprovement: options.minImprovement,
    executionContext: options.executionContext,
    commitmentReference: baseline,
  });

  // Re-derive recovery from the layout the passes settled on, using the run's own
  // config, so the timeline that gets scored, validated and explained describes
  // breaks that actually sit between two sessions.
  let outputTimeline = rebuildTimeline(
    improved.timeline,
    syncRecoveryBlocks(improved.timeline.blocks, options.executionContext?.schedulingConfig)
  );

  if (options.executionContext) {
    outputTimeline = firstValidTimeline(
      [outputTimeline, buffered, baseline],
      options.executionContext,
      baseline,
      taskContext,
    ) ?? outputTimeline;
  }

  const finalScore = scoreTimeline(outputTimeline, baseline, taskContext, options.executionContext);

  /** @type {Array<{ strategy: string, score: number }>} */
  const rankings = [
    { strategy: 'baseline', score: originalScore.total },
    ...improved.decisions.map((d) => ({
      strategy: d.pass,
      score: d.scoreAfter,
    })),
  ].sort((a, b) => {
    const diff = b.score - a.score;
    if (diff !== 0) return diff;
    return a.strategy.localeCompare(b.strategy);
  });

  const winningPass = improved.decisions.length > 0
    ? improved.decisions[improved.decisions.length - 1].pass
    : 'baseline';

  return {
    timeline: outputTimeline,
    score: { ...finalScore, strategy: winningPass },
    strategy: improved.decisions.length > 0 ? 'heuristic' : 'baseline',
    candidateCount: improved.decisions.length + 1,
    originalScore: originalScore.total,
    rankings,
    decisions: improved.decisions,
    iterations: improved.iterations,
    ees: improved.ees,
    baselineTimeline: buffered,
  };
}
