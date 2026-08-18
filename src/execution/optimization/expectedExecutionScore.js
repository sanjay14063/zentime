/**
 * Expected Execution Score (EES) — internal schedule objective function.
 *
 * EES ranks whole candidate schedules by the days they produce. Most components
 * are day-level measurements from {@link ./dayShape.js} aggregated across the
 * horizon: execution density, session continuity, break quality, recovery,
 * project variety and context switching, plus penalties for the day shapes we
 * want to avoid — long idle gaps, marooned tasks, work only at the day's edges.
 * Cross-day questions (deadline progress, dependency order, how evenly the week
 * is loaded) are answered at schedule level.
 *
 * The remaining per-placement components — energy fit against window quality —
 * stay per-block because they describe the slot, not the day.
 *
 * NOT for user-facing UI. Deterministic, explainable, reproducible.
 *
 * @module optimization/expectedExecutionScore
 */

import { EES_WEIGHTS } from './expectedExecutionScore.ts';
import { resolveEESWeights } from '../config/executionIntensityProfiles.js';
import { isWeekend } from '../scheduling/heuristics.js';
import { getBlockTaskMeta } from './buildTaskContext.js';
import { aggregateDayScore, computeScheduleShape } from './dayShape.js';
import { analyzeTimeline } from './heuristics.js';
import {
  scoreSlotQuality,
  scoreTaskEnergyFit,
  scoreEnergyMisalignment,
} from '../scheduling/slotQuality.js';
import {
  isGoodDayStarter,
  pickDayStarter,
} from './plannerHeuristics.js';
import {
  blockDuration,
  getTaskBlocks,
} from './timelineUtils.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('./dayShape.ts').ScheduleShape} ScheduleShape */
/** @typedef {import('./expectedExecutionScore.ts').EESContext} EESContext */
/** @typedef {import('./expectedExecutionScore.ts').ExpectedExecutionScoreResult} ExpectedExecutionScoreResult */
/** @typedef {import('./expectedExecutionScore.ts').EESBreakdownComponent} EESBreakdownComponent */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Penalties count every day equally: one badly shaped day is one bad day. */
const perDay = () => 1;

/**
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {import('../models/ExecutionContext.ts').ExecutionContext|undefined} executionContext
 */
function slotOptionsForBlock(block, executionContext) {
  return {
    peakHourRanges: executionContext?.constraints?.peakHourRanges ?? [],
    energyProfiles: executionContext?.preferences?.energyProfiles ?? [],
    executionWindowProfiles: executionContext?.preferences?.executionWindowProfiles ?? [],
    workingHoursEnd: executionContext?.constraints?.workingHours?.endMinutes ?? 1200,
    dateKey: block.dateKey,
  };
}

/**
 * Average task–window energy fit across scheduled blocks (0–100).
 *
 * @param {ExecutionTimeline} schedule
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} taskContext
 * @param {import('../models/ExecutionContext.ts').ExecutionContext|undefined} executionContext
 */
function computeEnergyAlignmentRaw(schedule, taskContext, executionContext) {
  const taskBlocks = getTaskBlocks(schedule.blocks);
  if (taskBlocks.length === 0) return 50;

  let totalFit = 0;
  for (const block of taskBlocks) {
    const meta = taskContext.get(block.taskId ?? '');
    const energy = meta?.energy ?? 'medium';
    const slotQuality = scoreSlotQuality(
      { startMinutes: block.startMinutes, endMinutes: block.endMinutes, dateKey: block.dateKey },
      slotOptionsForBlock(block, executionContext)
    );
    totalFit += scoreTaskEnergyFit(energy, slotQuality);
  }

  return clamp(totalFit / taskBlocks.length, 0, 100);
}

/**
 * Penalty for mismatched task energy and slot quality (0–100).
 *
 * @param {ExecutionTimeline} schedule
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} taskContext
 * @param {import('../models/ExecutionContext.ts').ExecutionContext|undefined} executionContext
 */
function computeEnergyMisalignmentPenaltyRaw(schedule, taskContext, executionContext) {
  const taskBlocks = getTaskBlocks(schedule.blocks);
  if (taskBlocks.length === 0) return 0;

  let totalMisalignment = 0;
  for (const block of taskBlocks) {
    const meta = taskContext.get(block.taskId ?? '');
    const energy = meta?.energy ?? 'medium';
    const slotQuality = scoreSlotQuality(
      { startMinutes: block.startMinutes, endMinutes: block.endMinutes, dateKey: block.dateKey },
      slotOptionsForBlock(block, executionContext)
    );
    let misalignment = scoreEnergyMisalignment(energy, slotQuality);

    const mid = (block.startMinutes + block.endMinutes) / 2;
    if (energy === 'high' && mid >= 1260) {
      misalignment = Math.max(misalignment, 85);
    }
    if (energy === 'low' && slotQuality >= 85) {
      misalignment = Math.max(misalignment, 70);
    }

    totalMisalignment += misalignment;
  }

  return clamp(totalMisalignment / taskBlocks.length, 0, 100);
}

/**
 * @param {number} raw
 * @param {number} weight
 * @param {'reward'|'penalty'} kind
 * @returns {number}
 */
function contribution(raw, weight, kind) {
  const c = Math.round(raw * weight * 100) / 100;
  return kind === 'penalty' ? -c : c;
}

/**
 * @param {string} key
 * @param {string} label
 * @param {'reward'|'penalty'} kind
 * @param {number} weight
 * @param {number} rawScore
 * @returns {EESBreakdownComponent}
 */
function component(key, label, kind, weight, rawScore) {
  const raw = clamp(rawScore, 0, 100);
  return {
    key,
    label,
    kind,
    weight,
    rawScore: raw,
    contribution: contribution(raw, weight, kind),
  };
}

/**
 * Meaningful work, weighted by priority, and how early it lands (0–100).
 *
 * Volume is measured against sustainable capacity rather than against the raw
 * task list, so scheduling more work only helps while the days stay liveable.
 *
 * @param {ScheduleShape} shape
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} taskContext
 * @param {ExecutionTimeline} schedule
 * @param {{ momentumRaw: number }} analysis
 */
function computeWorkValueRaw(shape, taskContext, schedule, analysis) {
  const taskBlocks = getTaskBlocks(schedule.blocks);
  if (taskBlocks.length === 0) return 0;

  const volumeRaw = shape.sustainableTargetMinutes > 0
    ? clamp((shape.productiveMinutes / shape.sustainableTargetMinutes) * 100, 0, 100)
    : 100;

  const dateKeys = schedule.days.map((d) => d.dateKey).sort();
  const horizon = Math.max(1, dateKeys.length - 1);

  let weightedEarliness = 0;
  let priorityWeight = 0;
  for (const block of taskBlocks) {
    const dayIndex = dateKeys.indexOf(block.dateKey);
    if (dayIndex < 0) continue;
    const priority = taskContext.get(block.taskId ?? '')?.priority ?? 3;
    // Priority drives how much finishing early is worth, so a schedule that
    // pulls important work forward beats one that merely front-loads minutes.
    const weight = Math.max(1, priority) * blockDuration(block);
    weightedEarliness += (1 - (dayIndex / horizon)) * 100 * weight;
    priorityWeight += weight;
  }

  const earlinessRaw = priorityWeight > 0 ? weightedEarliness / priorityWeight : 50;

  const uniqueTasks = new Set(taskBlocks.map((block) => block.taskId).filter(Boolean)).size;
  const breadthRaw = clamp(uniqueTasks * 25, 0, 100);

  return clamp(
    volumeRaw * 0.35 + earlinessRaw * 0.35 + analysis.momentumRaw * 0.15 + breadthRaw * 0.15,
    0,
    100,
  );
}

/**
 * Progress made against deadlines (0–100).
 *
 * Measures how much of each deadline-bearing task is actually placed before it
 * is due — not merely whether one block of it landed early — weighted by
 * priority, with a bonus for comfortable lead time.
 *
 * @param {ExecutionTimeline} schedule
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} taskContext
 * @param {string} planFrom
 */
function computeDeadlineProgressRaw(schedule, taskContext, planFrom) {
  /** @type {Map<string, { minutes: number, beforeDue: number, leadSum: number, meta: any }>} */
  const byTask = new Map();

  for (const block of getTaskBlocks(schedule.blocks)) {
    const meta = taskContext.get(block.taskId ?? '');
    if (!meta?.dueDate) continue;

    const entry = byTask.get(meta.id) ?? { minutes: 0, beforeDue: 0, leadSum: 0, meta };
    const minutes = blockDuration(block);
    const daysBeforeDue = dayDiff(block.dateKey, meta.dueDate);
    const horizon = Math.max(1, dayDiff(planFrom, meta.dueDate));

    entry.minutes += minutes;
    if (daysBeforeDue >= 0) {
      entry.beforeDue += minutes;
      entry.leadSum += clamp(daysBeforeDue / horizon, 0, 1) * minutes;
    }
    byTask.set(meta.id, entry);
  }

  if (byTask.size === 0) return 50;

  let weighted = 0;
  let weight = 0;

  for (const entry of byTask.values()) {
    if (entry.minutes <= 0) continue;

    const onTime = (entry.beforeDue / entry.minutes) * 100;
    const lead = (entry.leadSum / entry.minutes) * 100;
    // Landing the work before the deadline is most of the score; runway on top of
    // that is a bonus, since a task finished the morning it is due still counts.
    const taskScore = clamp(onTime * 0.75 + lead * 0.25, 0, 100);
    const taskWeight = Math.max(1, entry.meta.priority ?? 3) * entry.minutes;

    weighted += taskScore * taskWeight;
    weight += taskWeight;
  }

  return weight > 0 ? clamp(weighted / weight, 0, 100) : 50;
}

/**
 * @param {string} a YYYY-MM-DD
 * @param {string} b YYYY-MM-DD
 * @returns {number}
 */
function dayDiff(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

/**
 * Day-start quality and cognitive sequencing (0–100).
 *
 * @param {ExecutionTimeline} schedule
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} taskContext
 * @param {{ cognitiveSequenceRaw: number }} analysis
 */
function computeMomentumRaw(schedule, taskContext, analysis) {
  let starterScore = 0;
  let daysWithTasks = 0;

  for (const day of schedule.days) {
    const tasks = getTaskBlocks(day.blocks).sort((a, b) => a.startMinutes - b.startMinutes);
    if (tasks.length === 0) continue;
    daysWithTasks += 1;

    const first = tasks[0];
    const starter = pickDayStarter(tasks, taskContext);
    if (starter && first.id === starter.id && isGoodDayStarter(getBlockTaskMeta(first, taskContext), first, taskContext)) {
      starterScore += 100;
    } else if (isGoodDayStarter(getBlockTaskMeta(first, taskContext), first, taskContext)) {
      starterScore += 75;
    } else {
      starterScore += 35;
    }

    const smallUnblocker = tasks.find((t) => {
      const meta = getBlockTaskMeta(t, taskContext);
      return meta && meta.unblockValue > 0 && blockDuration(t) <= 45;
    });
    if (smallUnblocker && tasks.indexOf(smallUnblocker) <= 1) {
      starterScore += 15;
    }
  }

  const avgStarter = daysWithTasks > 0 ? starterScore / daysWithTasks : 70;
  return clamp(avgStarter * 0.65 + analysis.cognitiveSequenceRaw * 0.35, 0, 100);
}

/**
 * @param {ExecutionTimeline} schedule
 * @param {Map<string, import('./buildTaskContext.js').TaskContextEntry>} taskContext
 */
function computeDependencyRaw(schedule, taskContext) {
  const taskBlocks = getTaskBlocks(schedule.blocks);
  if (taskBlocks.length === 0) return 75;

  const placementIndex = new Map();
  const dateKeys = schedule.days.map((d) => d.dateKey).sort();
  for (const block of [...taskBlocks].sort((a, b) => {
    const d = a.dateKey.localeCompare(b.dateKey);
    if (d !== 0) return d;
    return a.startMinutes - b.startMinutes;
  })) {
    if (block.taskId) placementIndex.set(block.taskId, dateKeys.indexOf(block.dateKey));
  }

  let unblockScore = 0;
  let unblockCount = 0;
  let orderViolations = 0;
  let orderChecks = 0;

  for (const block of taskBlocks) {
    const meta = getBlockTaskMeta(block, taskContext);
    if (!meta) continue;

    if (meta.unblockValue > 0) {
      unblockCount += 1;
      const idx = placementIndex.get(meta.id) ?? dateKeys.length;
      const earlyBonus = (1 - idx / Math.max(1, dateKeys.length - 1)) * 100;
      unblockScore += earlyBonus * (1 + meta.unblockValue * 0.15);
    }

    for (const depId of meta.dependsOn) {
      orderChecks += 1;
      const depIdx = placementIndex.get(depId);
      const selfIdx = placementIndex.get(meta.id);
      if (depIdx !== undefined && selfIdx !== undefined && depIdx > selfIdx) {
        orderViolations += 1;
      }
    }
  }

  const unblockRaw = unblockCount > 0 ? clamp(unblockScore / unblockCount, 0, 100) : 70;
  const orderRaw = orderChecks > 0
    ? clamp(100 - (orderViolations / orderChecks) * 100, 0, 100)
    : 100;

  return clamp(unblockRaw * 0.6 + orderRaw * 0.4, 0, 100);
}

/**
 * How evenly the horizon is loaded (0–100 penalty).
 *
 * @param {ScheduleShape} shape
 * @param {{ variancePenalty: number }} analysis
 */
function computeImbalancePenaltyRaw(shape, analysis) {
  const dailyMinutes = shape.days.map((d) => d.productiveMinutes);
  const maxLoad = Math.max(...dailyMinutes, 0);
  const avgLoad = dailyMinutes.reduce((a, b) => a + b, 0) / Math.max(1, dailyMinutes.length);

  const emptyWeekdays = shape.days.filter(
    (d) => d.productiveMinutes === 0 && d.scorable && !isWeekend(d.dateKey)
  ).length;

  const spike = avgLoad > 0 ? clamp(((maxLoad / avgLoad) - 1) * 50, 0, 100) : 0;
  const empty = (emptyWeekdays / Math.max(1, shape.days.length)) * 100;

  return clamp(spike * 0.4 + empty * 0.25 + analysis.variancePenalty * 0.35, 0, 100);
}

/**
 * Compute Expected Execution Score for an entire candidate schedule.
 *
 * Internal engine metric only — not for user-facing UI.
 *
 * @param {ExecutionTimeline} schedule
 * @param {EESContext} [context]
 * @returns {ExpectedExecutionScoreResult}
 */
export function computeExpectedExecutionScore(schedule, context = {}) {
  const taskContext = context.taskContext ?? new Map();
  const planFrom = context.planFromDate ?? schedule.planFromDate;
  const execCtx = context.executionContext;
  const intensity = context.executionIntensity
    ?? execCtx?.settings?.executionIntensity
    ?? execCtx?.schedulingConfig?.executionIntensity?.level;
  const weights = resolveEESWeights(intensity);

  const shape = computeScheduleShape(schedule, { taskContext, executionContext: execCtx });
  const analysis = analyzeTimeline(schedule, taskContext, {
    peakHourRanges: execCtx?.constraints?.peakHourRanges ?? [],
    energyProfiles: execCtx?.preferences?.energyProfiles ?? [],
    executionWindowProfiles: execCtx?.preferences?.executionWindowProfiles ?? [],
  });

  const contextSwitchScale = execCtx?.schedulingConfig?.executionIntensity?.contextSwitchPenalty ?? 1;

  const breakdown = [
    component('executionDensity', 'Execution Density', 'reward', weights.executionDensity,
      aggregateDayScore(shape.days, 'density', {
        fallback: 0,
        weight: (day) => Math.max(1, day.sustainableTargetMinutes),
      })),
    component('workValue', 'Work Value', 'reward', weights.workValue,
      computeWorkValueRaw(shape, taskContext, schedule, analysis)),
    component('deadlineProgress', 'Deadline Progress', 'reward', weights.deadlineProgress,
      computeDeadlineProgressRaw(schedule, taskContext, planFrom)),
    component('sessionContinuity', 'Session Continuity', 'reward', weights.sessionContinuity,
      aggregateDayScore(shape.days, 'continuity')),
    component('recovery', 'Recovery Quality', 'reward', weights.recovery,
      aggregateDayScore(shape.days, 'recovery')),
    component('momentum', 'Momentum', 'reward', weights.momentum,
      computeMomentumRaw(schedule, taskContext, analysis)),
    component('breakQuality', 'Break Quality', 'reward', weights.breakQuality,
      aggregateDayScore(shape.days, 'breakQuality', { fallback: 75 })),
    component('energyAlignment', 'Energy Alignment', 'reward', weights.energyAlignment,
      computeEnergyAlignmentRaw(schedule, taskContext, execCtx)),
    component('dependency', 'Dependency', 'reward', weights.dependency,
      computeDependencyRaw(schedule, taskContext)),
    component('scheduleConfidence', 'Schedule Confidence', 'reward', weights.scheduleConfidence,
      clamp(analysis.executionConfidenceRaw, 0, 100)),

    component('idleFragmentation', 'Idle Fragmentation', 'penalty', weights.penalties.idleFragmentation,
      aggregateDayScore(shape.days, 'idle', { fallback: 0, weight: perDay })),
    component('capacityUnderutilization', 'Capacity Underutilization', 'penalty',
      weights.penalties.capacityUnderutilization,
      aggregateDayScore(shape.days, 'capacityUtilization', { fallback: 0, weight: perDay })),
    component('isolation', 'Isolated Work', 'penalty', weights.penalties.isolation,
      aggregateDayScore(shape.days, 'isolation', { fallback: 0, weight: perDay })),
    component('contextSwitching', 'Context Switching Cost', 'penalty', weights.penalties.contextSwitching,
      clamp(
        aggregateDayScore(shape.days, 'contextSwitching', { fallback: 0, weight: perDay })
          * contextSwitchScale,
        0,
        100,
      )),
    component('overload', 'Overload Penalty', 'penalty', weights.penalties.overload,
      aggregateDayScore(shape.days, 'overload', { fallback: 0, weight: perDay })),
    component('imbalance', 'Imbalance Penalty', 'penalty', weights.penalties.imbalance,
      computeImbalancePenaltyRaw(shape, analysis)),
    component('energyMisalignment', 'Energy Misalignment', 'penalty', weights.penalties.energyMisalignment,
      computeEnergyMisalignmentPenaltyRaw(schedule, taskContext, execCtx)),
  ];

  const rewardSubtotal = Math.round(
    breakdown
      .filter((b) => b.kind === 'reward')
      .reduce((s, b) => s + b.contribution, 0) * 100
  ) / 100;

  const penaltyTotal = Math.round(
    breakdown
      .filter((b) => b.kind === 'penalty')
      .reduce((s, b) => s + Math.abs(b.contribution), 0) * 100
  ) / 100;

  const totalScore = clamp(Math.round((rewardSubtotal - penaltyTotal) * 100) / 100, 0, 100);

  return {
    totalScore,
    breakdown,
    rewardSubtotal,
    penaltyTotal,
    shape,
  };
}

/** @type {Record<string, string>} */
const DELTA_MESSAGES = {
  executionDensity: 'Increased execution density — more of the day’s capacity is doing useful work.',
  workValue: 'Improved meaningful work value while staying within sustainable bounds.',
  deadlineProgress: 'Improved deadline progress by placing more of the work before it is due.',
  sessionContinuity: 'Consolidated scattered work into fewer, longer sessions.',
  recovery: 'Improved recovery quality and sustainable spacing.',
  momentum: 'Improved momentum by strengthening day-start execution.',
  breakQuality: 'Improved the breaks between sessions.',
  energyAlignment: 'Improved energy alignment — demanding work in peak windows.',
  dependency: 'Improved dependency completion and unblock order.',
  scheduleConfidence: 'Improved schedule confidence with more realistic placements.',
  idleFragmentation: 'Closed an avoidable idle gap in the day.',
  capacityUnderutilization: 'Used more of the day\'s viable capacity when meaningful work could fit.',
  isolation: 'Grouped isolated work with the rest of the day.',
  contextSwitching: 'Reduced context switching.',
  overload: 'Reduced overload by easing unrealistic daily expectations.',
  imbalance: 'Improved Expected Execution Score by reducing workload variance.',
  energyMisalignment: 'Reduced energy misalignment — better task-to-window matching.',
};

/**
 * Generate explainability strings from EES delta between two schedules.
 *
 * @param {ExpectedExecutionScoreResult} before
 * @param {ExpectedExecutionScoreResult} after
 * @param {string[]} [passReasons]
 * @returns {string[]}
 */
export function explainEESDelta(before, after, passReasons = []) {
  /** @type {string[]} */
  const reasons = [...passReasons];

  const beforeMap = new Map(before.breakdown.map((b) => [b.key, b]));
  /** @type {Array<{ key: string, delta: number }>} */
  const deltas = [];

  for (const comp of after.breakdown) {
    const prev = beforeMap.get(comp.key);
    if (!prev) continue;

    let delta;
    if (comp.kind === 'reward') {
      delta = comp.contribution - prev.contribution;
    } else {
      delta = prev.contribution - comp.contribution;
    }

    if (Math.abs(delta) >= 0.05) {
      deltas.push({ key: comp.key, delta });
    }
  }

  deltas.sort((a, b) => b.delta - a.delta);

  for (const { key, delta } of deltas.slice(0, 2)) {
    if (delta <= 0) continue;
    const msg = DELTA_MESSAGES[key];
    if (msg && !reasons.some((r) => r.includes(msg.slice(0, 20)))) {
      reasons.push(msg);
    }
  }

  const totalDelta = after.totalScore - before.totalScore;
  if (totalDelta >= 0.25 && !reasons.some((r) => r.includes('Expected Execution Score'))) {
    reasons.unshift(
      `Improved Expected Execution Score by ${totalDelta.toFixed(1)} points.`
    );
  }

  return reasons;
}

export { EES_WEIGHTS };
