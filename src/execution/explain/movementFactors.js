/**
 * Explain what the optimizer changed, by comparing the baseline placement to
 * the final timeline.
 *
 * Runs after optimization as part of the explain step. These factors cover
 * optimizer *intent* only ("moved to Tuesday to reduce Monday's workload");
 * final-state facts such as start time, enclosing window, and neighbouring
 * blocks come from `derivePlacements.js` + `reasons.js`.
 *
 * @module explain/movementFactors
 */

import { getBlockTaskMeta } from '../optimization/buildTaskContext.js';
import {
  formatDayName,
  isAdminTask,
  isFirstTaskOfDay,
  isGoodDayStarter,
  needsDeepWork,
  isEarlyInWeek,
  getBlockWindow,
} from '../optimization/plannerHeuristics.js';
import { getTaskBlocks } from '../optimization/timelineUtils.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/TaskScheduleExplanation.ts').SchedulingFactor} SchedulingFactor */
/** @typedef {import('../optimization/buildTaskContext.js').TaskContextEntry} TaskContextEntry */
/** @typedef {import('../optimization/improveTimeline.js').OptimizationDecision} OptimizationDecision */

/**
 * @param {ExecutionTimeline} baseline
 * @param {string} taskId
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
function findBaselineBlock(baseline, taskId) {
  return getTaskBlocks(baseline.blocks).find((b) => b.taskId === taskId) ?? null;
}

/**
 * @param {OptimizationDecision[]} decisions
 * @param {string} taskTitle
 * @returns {string|null}
 */
function reasonFromDecisions(decisions, taskTitle) {
  const title = taskTitle.toLowerCase();
  for (const decision of decisions) {
    for (const reason of decision.reasons) {
      if (reason.toLowerCase().includes(title)) return reason;
    }
  }
  return null;
}

/**
 * Build per-block optimizer factors keyed by `taskId:blockId` (and `taskId`).
 *
 * @param {ExecutionTimeline} baseline Pre-optimization timeline
 * @param {ExecutionTimeline} optimized Final timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {OptimizationDecision[]} [decisions]
 * @param {string} [currentDate]
 * @returns {Map<string, SchedulingFactor[]>}
 */
export function buildMovementFactors(
  baseline,
  optimized,
  taskContext,
  decisions = [],
  currentDate
) {
  /** @type {Map<string, SchedulingFactor[]>} */
  const byBlockKey = new Map();
  const allTasks = getTaskBlocks(optimized.blocks);
  const planFrom = optimized.planFromDate;
  const today = currentDate ?? planFrom;

  for (const block of allTasks) {
    if (!block.taskId) continue;

    const meta = getBlockTaskMeta(block, taskContext);
    const orig = findBaselineBlock(baseline, block.taskId);
    /** @type {SchedulingFactor[]} */
    const factors = [];
    const blockKey = `${block.taskId}:${block.id}`;

    const decisionReason = reasonFromDecisions(decisions, block.title ?? meta?.title ?? block.taskId);
    if (decisionReason) {
      factors.push({ code: 'optimizer_decision', message: decisionReason });
    }

    if (meta && meta.unblockValue >= 2) {
      factors.push({
        code: 'unblocks_dependents',
        message: `Placed early because it unlocks ${meta.unblockValue} dependent tasks.`,
      });
    } else if (meta && meta.unblockValue === 1) {
      factors.push({
        code: 'unblocks_dependent',
        message: 'Placed before dependent work because it unlocks a later task.',
      });
    }

    if (orig && orig.dateKey !== block.dateKey) {
      factors.push({
        code: 'moved_for_balance',
        message: `Moved to ${formatDayName(block.dateKey)} to reduce ${formatDayName(orig.dateKey)} workload.`,
      });
    } else if (orig && orig.startMinutes !== block.startMinutes && orig.dateKey === block.dateKey) {
      factors.push({
        code: 'reordered',
        message: `Reordered on ${formatDayName(block.dateKey)} for a more executable flow.`,
      });
    }

    if (isFirstTaskOfDay(optimized, block) && isGoodDayStarter(meta, block, taskContext)) {
      factors.push({
        code: 'day_starter',
        message: 'Opens the day with an achievable task to build momentum.',
      });
    }

    if (needsDeepWork(meta, block)) {
      const window = getBlockWindow(optimized, block, allTasks);
      if (window && window.size >= 75) {
        factors.push({
          code: 'deep_work_protected',
          message: 'Protected in a long uninterrupted block for deep work.',
        });
      }
    }

    if (isAdminTask(meta, block)) {
      factors.push({
        code: 'gap_fill',
        message: 'Fits a shorter available gap — admin work naturally fills smaller windows.',
      });
    }

    if (meta && meta.priority >= 4 && isEarlyInWeek(block.dateKey, planFrom, optimized.horizonDays)) {
      if (!orig || orig.dateKey > block.dateKey) {
        factors.push({
          code: 'important_early',
          message: 'Scheduled early in the week to finish important work without last-minute rush.',
        });
      }
    }

    if (block.dateKey === today && orig && orig.dateKey > today) {
      factors.push({
        code: 'completion_probability',
        message: 'Scheduled today because delaying would reduce completion probability.',
      });
    }

    if (meta?.dueDate && block.dateKey <= meta.dueDate) {
      factors.push({
        code: 'deadline_aware',
        message: 'Positioned to allow comfortable completion before the due date.',
      });
    }

    if (factors.length === 0) {
      factors.push({
        code: 'executable_plan',
        message: 'Placed where it fits a calm, realistic daily rhythm.',
      });
    }

    byBlockKey.set(blockKey, factors);
    if (!byBlockKey.has(block.taskId)) {
      byBlockKey.set(block.taskId, factors);
    }
  }

  return byBlockKey;
}

/**
 * @param {import('../models/TaskScheduleExplanation.ts').TaskScheduleExplanation} explanation
 * @param {SchedulingFactor[]} movementFactors
 * @returns {import('../models/TaskScheduleExplanation.ts').TaskScheduleExplanation}
 */
export function mergeMovementFactors(explanation, movementFactors) {
  if (!movementFactors.length) return explanation;

  const existingMessages = new Set(explanation.schedulingReasons);
  const newFactors = movementFactors.filter((f) => !existingMessages.has(f.message));
  if (newFactors.length === 0) return explanation;

  // Never truncate: the debug panel must show every reason behind the final
  // placement. Surfaces that want a short list use `summary`.
  const schedulingReasons = [...newFactors.map((f) => f.message), ...explanation.schedulingReasons];
  const schedulingReasonCodes = [...newFactors.map((f) => f.code), ...explanation.schedulingReasonCodes];
  const summary = schedulingReasons.slice(0, 3).join(' · ');

  return {
    ...explanation,
    schedulingReasons,
    schedulingReasonCodes,
    summary,
    explanations: [
      ...newFactors.map((f, index) => ({
        id: `exp-opt-${explanation.taskId}-${index}`,
        code: f.code,
        message: f.message,
        severity: 'decision',
        taskId: explanation.taskId,
        blockId: explanation.blockId,
        dimension: 'optimization',
      })),
      ...explanation.explanations,
    ],
  };
}
