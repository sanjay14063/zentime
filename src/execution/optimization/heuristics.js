/**
 * Productivity heuristics for the optimization engine.
 *
 * Evaluates candidate schedules against Expected Execution principles —
 * not slot-filling. See PHILOSOPHY.md.
 *
 * @module optimization/heuristics
 */

import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { getBlockTaskMeta } from './buildTaskContext.js';
import {
  computeDailyCapacityModel,
  getSustainableUtilizationTarget,
} from '../scheduling/dailyCapacity.js';
import {
  annotateWindowsWithQuality,
  computeEffectiveAvailableMinutes,
} from '../scheduling/slotQuality.js';
import { getCommitmentBlocks, getFreeWindows, getTaskBlocks, blockDuration, dailyTaskMinutes } from './timelineUtils.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */

export const PLANNING_UTILIZATION_MIN = 0.60;
export const PLANNING_UTILIZATION_MAX = 0.90;
export const DEEP_WORK_THRESHOLD_MINUTES = 75;
export const MIN_MEANINGFUL_IMPROVEMENT = 0.25;
export const MAX_OPTIMIZATION_ITERATIONS = 10;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Dynamic planning utilization — delegates to shared daily capacity model.
 *
 * @param {number} freeMinutes
 * @param {string} [dateKey]
 * @param {number} [commitmentMinutes]
 * @returns {number}
 */
export function getPlanningUtilization(freeMinutes, dateKey = '2026-01-01', commitmentMinutes = 0) {
  if (freeMinutes <= 0) return PLANNING_UTILIZATION_MIN;
  return getSustainableUtilizationTarget({
    availableMinutes: freeMinutes,
    commitmentMinutes,
    dateKey,
  });
}

/**
 * @param {number} load
 * @returns {'easy'|'medium'|'hard'}
 */
export function cognitiveTier(load) {
  if (load >= 66) return 'hard';
  if (load >= 36) return 'medium';
  return 'easy';
}

/** @type {Record<'easy'|'medium'|'hard', Record<'easy'|'medium'|'hard', number>>} */
export const COGNITIVE_TRANSITION_SCORES = {
  hard: { hard: -35, medium: 18, easy: 22 },
  medium: { hard: 12, medium: 10, easy: 16 },
  easy: { hard: 18, medium: 12, easy: 6 },
};

/**
 * @param {'easy'|'medium'|'hard'} from
 * @param {'easy'|'medium'|'hard'} to
 * @returns {number}
 */
export function scoreCognitiveTransition(from, to) {
  return COGNITIVE_TRANSITION_SCORES[from][to];
}

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {number}
 */
export function estimateBlockCognitiveLoad(block, taskContext) {
  const meta = getBlockTaskMeta(block, taskContext);
  if (!meta) return 40;
  const durationFactor = Math.min(15, (blockDuration(block) / 90) * 15);
  return clamp(meta.cognitiveLoad + durationFactor, 0, 100);
}

/**
 * Work theme for context-switching heuristics (project + primary tag).
 *
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {string}
 */
export function getWorkTheme(block, taskContext) {
  const meta = getBlockTaskMeta(block, taskContext);
  const project = block.projectId ?? meta?.projectId ?? 'inbox';
  const tag = meta?.tags?.[0];
  return tag ? `${project}:${tag}` : String(project);
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} extraBlocks
 * @returns {number}
 */
export function getDayFreeMinutes(timeline, dateKey, extraBlocks = []) {
  const dayBlocks = [
    ...timeline.blocks.filter((b) => b.dateKey === dateKey && b.type !== ExecutionBlockType.BUFFER),
    ...extraBlocks.filter((b) => b.dateKey === dateKey),
  ];
  return getFreeWindows(dateKey, dayBlocks)
    .reduce((sum, w) => sum + (w.endMinutes - w.startMinutes), 0);
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} [taskBlocks]
 * @param {string[]} [peakHourRanges]
 * @param {import('../scheduling/slotQuality.js').EnergyProfile[]} [energyProfiles]
 * @param {import('../scheduling/slotQuality.js').ExecutionWindowProfile[]} [executionWindowProfiles]
 */
export function analyzeDay(timeline, dateKey, taskContext, taskBlocks, peakHourRanges = [], energyProfiles = [], executionWindowProfiles = []) {
  const commitments = getCommitmentBlocks(timeline.blocks).filter((b) => b.dateKey === dateKey);
  const tasks = taskBlocks ?? getTaskBlocks(timeline.blocks).filter((b) => b.dateKey === dateKey);
  const dayBlocks = [...commitments, ...tasks];
  const freeMinutes = getDayFreeMinutes(timeline, dateKey, commitments);

  const slotOpts = { peakHourRanges, dateKey, energyProfiles, executionWindowProfiles };
  let effectiveFreeMinutes = freeMinutes;
  if ((peakHourRanges.length > 0 || energyProfiles.length > 0 || executionWindowProfiles.length > 0) && freeMinutes > 0) {
    const windows = getFreeWindows(dateKey, dayBlocks).map((w) => ({ ...w, dateKey }));
    const scored = annotateWindowsWithQuality(windows, slotOpts);
    effectiveFreeMinutes = computeEffectiveAvailableMinutes(scored, slotOpts);
  }

  const commitmentMinutes = commitments.reduce((sum, b) => sum + blockDuration(b), 0);
  const plannedMinutes = tasks.reduce((sum, b) => sum + blockDuration(b), 0);
  const cognitiveLoad = tasks.reduce((sum, b) => sum + estimateBlockCognitiveLoad(b, taskContext), 0);

  const profile = computeDailyCapacityModel({
    availableMinutes: freeMinutes,
    effectiveAvailableMinutes: effectiveFreeMinutes,
    commitmentMinutes,
    plannedMinutes,
    cognitiveLoad,
    dateKey,
  });

  const deepSessions = tasks.filter((b) => blockDuration(b) >= DEEP_WORK_THRESHOLD_MINUTES).length;
  const themes = [...new Set(tasks.map((b) => getWorkTheme(b, taskContext)))];

  return {
    plannedMinutes,
    targetCapacity: profile.targetWorkloadMinutes,
    hardCeiling: profile.hardCeilingMinutes,
    remainingCapacity: profile.remainingCapacity,
    remainingTargetMinutes: profile.remainingTargetMinutes,
    remainingCeilingMinutes: profile.remainingCeilingMinutes,
    deepWorkCapacity: profile.deepWorkCapacityMinutes,
    adminCapacity: profile.adminCapacityMinutes,
    recoveryRequirement: profile.recoveryRequirementMinutes,
    commitmentLoad: profile.commitmentLoadMinutes,
    executionProbability: profile.executionProbability,
    energyPreservationScore: profile.energyPreservationScore,
    capacityModel: profile,
    freeMinutes,
    effectiveFreeMinutes,
    utilization: freeMinutes > 0 ? plannedMinutes / freeMinutes : 0,
    cognitiveLoad,
    deepSessions,
    themes,
    utilizationTarget: profile.utilizationTarget,
  };
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} [taskBlocks]
 * @param {import('../models/ExecutionContext.ts').ExecutionContext|undefined} [executionContext]
 */
export function analyzeDayWithContext(timeline, dateKey, taskContext, taskBlocks, executionContext) {
  const peakHourRanges = executionContext?.constraints?.peakHourRanges ?? [];
  const energyProfiles = executionContext?.preferences?.energyProfiles ?? [];
  const executionWindowProfiles = executionContext?.preferences?.executionWindowProfiles ?? [];
  return analyzeDay(
    timeline,
    dateKey,
    taskContext,
    taskBlocks,
    peakHourRanges,
    energyProfiles,
    executionWindowProfiles
  );
}

/**
 * Composite workload score for variance detection.
 *
 * @param {ReturnType<typeof analyzeDay>} dayMetrics
 * @returns {number}
 */
export function compositeWorkload(dayMetrics) {
  return (dayMetrics.plannedMinutes * 0.45)
    + (dayMetrics.cognitiveLoad * 0.35)
    + (dayMetrics.deepSessions * 28 * 0.20);
}

/**
 * Score a day's project variety (0–100).
 *
 * A day inside the ideal spread scores highest. Below it, a single theme is fine
 * for a light day but reads as a marathon once several tasks pile onto it; above
 * it, each extra theme costs a fixed amount.
 *
 * @param {string[]} themes
 * @param {number} taskCount
 * @param {{ min: number, max: number }} [variety] Ideal distinct-project spread
 * @returns {number}
 */
export function scoreDayThemeBalance(
  themes,
  taskCount,
  variety = DEFAULT_SCHEDULING_CONFIG.day.projectVariety
) {
  const count = themes.length;
  if (taskCount === 0) return 100;

  const min = Math.max(1, variety.min);
  const max = Math.max(min, variety.max);

  if (count >= min && count <= max) return 95;
  if (count < min) return taskCount >= 4 ? 35 : 75;
  if (count === max + 1) return 60;
  return clamp(100 - (count - max) * 15, 20, 100);
}

/**
 * Score cognitive sequence within a day (0–100).
 *
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} orderedTasks
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {number}
 */
export function scoreDayCognitiveSequence(orderedTasks, taskContext) {
  if (orderedTasks.length < 2) return 90;

  let transitionSum = 0;
  let consecutiveHard = 0;
  let maxConsecutiveHard = 0;

  for (let i = 0; i < orderedTasks.length; i += 1) {
    const load = estimateBlockCognitiveLoad(orderedTasks[i], taskContext);
    const tier = cognitiveTier(load);
    if (tier === 'hard') {
      consecutiveHard += 1;
      maxConsecutiveHard = Math.max(maxConsecutiveHard, consecutiveHard);
    } else {
      consecutiveHard = 0;
    }

    if (i === 0) continue;
    const prevTier = cognitiveTier(estimateBlockCognitiveLoad(orderedTasks[i - 1], taskContext));
    transitionSum += scoreCognitiveTransition(prevTier, tier);
  }

  const avgTransition = transitionSum / (orderedTasks.length - 1);
  const transitionScore = clamp(50 + avgTransition * 2, 0, 100);
  const hardChainPenalty = maxConsecutiveHard >= 3 ? (maxConsecutiveHard - 2) * 18 : 0;

  return clamp(transitionScore - hardChainPenalty, 0, 100);
}

/**
 * Estimate execution confidence for a task placement (0–100).
 *
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {ReturnType<typeof analyzeDay>} dayMetrics
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {number}
 */
export function estimatePlacementConfidence(block, dayMetrics, taskContext) {
  const meta = getBlockTaskMeta(block, taskContext);
  const duration = blockDuration(block);
  let score = 70;

  if (dayMetrics.targetCapacity > 0) {
    const loadRatio = (dayMetrics.plannedMinutes + duration) / dayMetrics.targetCapacity;
    if (loadRatio <= 0.85) score += 15;
    else if (loadRatio <= 1.0) score += 5;
    else if (loadRatio <= 1.15) score -= 10;
    else score -= 25;
  }

  if (duration >= 120) score -= 12;
  else if (duration <= 30) score += 5;

  if (meta && meta.dependsOn.length > 0) score -= 5;

  const cognitive = estimateBlockCognitiveLoad(block, taskContext);
  if (cognitive >= 70 && dayMetrics.deepSessions >= 2) score -= 15;

  return clamp(score, 0, 100);
}

/**
 * Full timeline analysis for scoring and explainability.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} [taskContext]
 * @returns {Object}
 */
export function analyzeTimeline(timeline, taskContext = new Map(), options = {}) {
  const peakHourRanges = options.peakHourRanges ?? [];
  const energyProfiles = options.energyProfiles ?? [];
  const executionWindowProfiles = options.executionWindowProfiles ?? [];
  const dayAnalyses = timeline.days.map((day) => ({
    dateKey: day.dateKey,
    ...analyzeDay(
      timeline,
      day.dateKey,
      taskContext,
      undefined,
      peakHourRanges,
      energyProfiles,
      executionWindowProfiles
    ),
  }));

  const workloads = dayAnalyses.map((d) => compositeWorkload(d));
  const avgWorkload = workloads.length > 0
    ? workloads.reduce((a, b) => a + b, 0) / workloads.length
    : 0;

  let themeScoreSum = 0;
  let cognitiveScoreSum = 0;
  let confidenceSum = 0;
  let confidenceCount = 0;
  let capacityScoreSum = 0;
  let recoveryBlockCount = 0;
  let momentumEarly = 0;
  let momentumTotal = 0;

  const dateKeys = timeline.days.map((d) => d.dateKey).sort();
  const horizonMid = dateKeys[Math.floor(dateKeys.length / 2)] ?? dateKeys[0];

  for (const day of timeline.days) {
    const tasks = getTaskBlocks(day.blocks).sort((a, b) => a.startMinutes - b.startMinutes);
    const metrics = dayAnalyses.find((d) => d.dateKey === day.dateKey);
    if (!metrics) continue;

    themeScoreSum += scoreDayThemeBalance(metrics.themes, tasks.length);
    cognitiveScoreSum += scoreDayCognitiveSequence(tasks, taskContext);
    capacityScoreSum += metrics.targetCapacity > 0
      ? clamp(100 - Math.max(0, (metrics.plannedMinutes / metrics.targetCapacity - 1) * 100), 0, 100)
      : 100;

    for (const task of tasks) {
      confidenceSum += estimatePlacementConfidence(task, metrics, taskContext);
      confidenceCount += 1;

      const meta = getBlockTaskMeta(task, taskContext);
      if (meta && meta.unblockValue > 0) {
        momentumTotal += 1;
        if (day.dateKey <= horizonMid) momentumEarly += 1;
      }
    }
  }

  for (const block of timeline.blocks) {
    if (block.type === ExecutionBlockType.BREAK || block.type === ExecutionBlockType.BUFFER) {
      recoveryBlockCount += 1;
    }
  }

  const activeDays = dayAnalyses.filter((d) => d.plannedMinutes > 0).length || 1;
  const taskBlocks = getTaskBlocks(timeline.blocks);
  const expectedRecovery = Math.max(taskBlocks.length - activeDays, taskBlocks.filter(
    (b) => blockDuration(b) >= DEEP_WORK_THRESHOLD_MINUTES
  ).length);

  const workloadVariance = workloads.length > 1
    ? workloads.reduce((sum, w) => sum + Math.abs(w - avgWorkload), 0) / workloads.length
    : 0;
  const maxWorkload = Math.max(...workloads, 0);
  const variancePenalty = avgWorkload > 0 ? (workloadVariance / avgWorkload) * 100 : 0;

  const dailyMinutes = [...dailyTaskMinutes(timeline).values()];
  const totalMinutes = dailyMinutes.reduce((a, b) => a + b, 0);

  return {
    dayAnalyses,
    avgWorkload,
    maxWorkload,
    workloadVariance,
    variancePenalty: clamp(variancePenalty, 0, 100),
    themeBalanceRaw: activeDays > 0 ? themeScoreSum / activeDays : 80,
    cognitiveSequenceRaw: activeDays > 0 ? cognitiveScoreSum / activeDays : 80,
    capacityComplianceRaw: activeDays > 0 ? capacityScoreSum / activeDays : 80,
    executionConfidenceRaw: confidenceCount > 0 ? confidenceSum / confidenceCount : 70,
    recoveryPlannedRaw: clamp((recoveryBlockCount / Math.max(1, expectedRecovery)) * 100, 0, 100),
    momentumRaw: momentumTotal > 0 ? (momentumEarly / momentumTotal) * 100 : 75,
    totalPlannedMinutes: totalMinutes,
    overloadDayCount: dayAnalyses.filter(
      (d) => d.targetCapacity > 0 && d.plannedMinutes > d.targetCapacity * 1.08
    ).length,
  };
}
