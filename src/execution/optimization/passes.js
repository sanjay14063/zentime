/**
 * Optimization passes — each improves Expected Execution via productivity heuristics.
 *
 * @module optimization/passes
 */

import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { passDayCompaction } from './dayCompaction.js';
import {
  analyzeDayWithContext,
  cognitiveTier,
  compositeWorkload,
  estimateBlockCognitiveLoad,
  getWorkTheme,
  scoreCognitiveTransition,
  scoreDayCognitiveSequence,
} from './heuristics.js';
import {
  assembleTimeline,
  partitionBlocks,
  repackDayTasks,
  tryMoveTaskToDay,
} from './passUtils.js';
import { moveOptionsForTask, recoveryGapMinutes } from './schedulingOptions.js';
import {
  passImportantWorkEarly,
  passDayStarter,
  passDeepWorkProtection,
  passIntelligentSplitting,
  passWeeklyFlow,
  passHumanCognitiveOrder,
  passPlannedRecovery,
} from './plannerPasses.js';
import { formatDayName } from './plannerHeuristics.js';
import {
  blockDuration,
} from './timelineUtils.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */

/**
 * @typedef {Object} PassResult
 * @property {ExecutionTimeline} timeline
 * @property {boolean} changed
 * @property {string[]} reasons
 */

/**
 * 1. Daily Capacity — rebalance overload and fill underutilized days.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {ExecutionContext} [executionContext]
 * @returns {PassResult}
 */
export function passDailyCapacity(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  for (let round = 0; round < 4; round += 1) {
    let movedThisRound = false;
    const dayLoads = timeline.days.map((day) => ({
      dateKey: day.dateKey,
      metrics: analyzeDayWithContext(timeline, day.dateKey, taskContext, tasks.filter((t) => t.dateKey === day.dateKey), executionContext),
    }));

    dayLoads.sort((a, b) => {
      const overloadA = a.metrics.plannedMinutes - a.metrics.targetCapacity;
      const overloadB = b.metrics.plannedMinutes - b.metrics.targetCapacity;
      return overloadB - overloadA;
    });

    for (const { dateKey: heavyDay, metrics: heavyMetrics } of dayLoads) {
      if (heavyMetrics.plannedMinutes <= heavyMetrics.hardCeiling * 0.98) continue;

      const movable = tasks
        .filter((t) => t.dateKey === heavyDay && !t.isLocked)
        .sort((a, b) => blockDuration(a) - blockDuration(b));

      for (const task of movable) {
        const lighterDays = dayLoads
          .filter((d) => d.dateKey !== heavyDay)
          .sort((a, b) => a.metrics.plannedMinutes - b.metrics.plannedMinutes);

        for (const { dateKey: targetDay, metrics: targetMetrics } of lighterDays) {
          if (targetMetrics.plannedMinutes + blockDuration(task) > targetMetrics.hardCeiling) {
            continue;
          }

          const moved = tryMoveTaskToDay(
            task,
            targetDay,
            commitments,
            tasks,
            moveOptionsForTask(task, taskContext, executionContext)
          );
          if (!moved) continue;

          const idx = tasks.findIndex((t) => t.id === task.id);
          tasks[idx] = moved;
          changed = true;
          movedThisRound = true;
          reasons.push(
            `Moved "${task.title ?? task.taskId}" off ${formatDayName(heavyDay)} (${heavyMetrics.plannedMinutes}m planned) to ${formatDayName(targetDay)} to stay within sustainable capacity`
          );
          break;
        }
        if (movedThisRound) break;
      }
      if (movedThisRound) break;
    }

    if (!movedThisRound) {
      const underutilized = dayLoads
        .filter((d) => d.metrics.remainingCapacity >= 30)
        .sort((a, b) => b.metrics.remainingCapacity - a.metrics.remainingCapacity);

      for (const { dateKey: targetDay, metrics: targetMetrics } of underutilized) {
        const laterTasks = tasks
          .filter((t) => t.dateKey > targetDay && !t.isLocked)
          .sort((a, b) => {
            const pa = taskContext.get(a.taskId ?? '')?.priority ?? 3;
            const pb = taskContext.get(b.taskId ?? '')?.priority ?? 3;
            if (pb !== pa) return pb - pa;
            return b.dateKey.localeCompare(a.dateKey);
          });

        for (const task of laterTasks) {
          const duration = blockDuration(task);
          if (duration > targetMetrics.remainingCapacity + 10) continue;
          if (targetMetrics.plannedMinutes + duration > targetMetrics.hardCeiling) continue;

          const moved = tryMoveTaskToDay(
            task,
            targetDay,
            commitments,
            tasks,
            moveOptionsForTask(task, taskContext, executionContext, { preferSpread: true })
          );
          if (!moved) continue;

          const idx = tasks.findIndex((t) => t.id === task.id);
          tasks[idx] = moved;
          changed = true;
          movedThisRound = true;
          reasons.push(
            `Filled ${formatDayName(targetDay)} with "${task.title ?? task.taskId}" — day had ${Math.round(targetMetrics.remainingCapacity)}m sustainable capacity remaining`
          );
          break;
        }
        if (movedThisRound) break;
      }
    }

    if (!movedThisRound) break;
    timeline = assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline);
  }

  return { timeline, changed, reasons };
}

/**
 * 2. Cognitive Load Balancing — prefer Hard→Medium/Easy over Hard→Hard chains.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passCognitiveBalance(timeline, taskContext, executionContext) {
  const { commitments, tasks, preserved } = partitionBlocks(timeline);
  const minGap = recoveryGapMinutes(executionContext);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  for (const day of timeline.days) {
    const dayTasks = tasks.filter((t) => t.dateKey === day.dateKey && !t.isLocked);
    if (dayTasks.length < 2) continue;

    const currentOrder = [...dayTasks].sort((a, b) => a.startMinutes - b.startMinutes);
    const currentScore = scoreDayCognitiveSequence(currentOrder, taskContext);

    /** @type {typeof dayTasks} */
    const remaining = [...dayTasks];
    /** @type {typeof dayTasks} */
    const ordered = [];

    while (remaining.length > 0) {
      if (ordered.length === 0) {
        remaining.sort((a, b) => {
          const loadDiff = estimateBlockCognitiveLoad(b, taskContext) - estimateBlockCognitiveLoad(a, taskContext);
          if (Math.abs(loadDiff) > 5) return loadDiff;
          return String(a.taskId).localeCompare(String(b.taskId));
        });
        ordered.push(remaining.shift());
        continue;
      }

      const prevTier = cognitiveTier(estimateBlockCognitiveLoad(ordered[ordered.length - 1], taskContext));
      remaining.sort((a, b) => {
        const tierA = cognitiveTier(estimateBlockCognitiveLoad(a, taskContext));
        const tierB = cognitiveTier(estimateBlockCognitiveLoad(b, taskContext));
        const transDiff = scoreCognitiveTransition(prevTier, tierB) - scoreCognitiveTransition(prevTier, tierA);
        if (transDiff !== 0) return transDiff;
        return String(a.taskId).localeCompare(String(b.taskId));
      });
      ordered.push(remaining.shift());
    }

    const newScore = scoreDayCognitiveSequence(ordered, taskContext);
    if (newScore <= currentScore + 2) continue;

    const repacked = repackDayTasks(day.dateKey, ordered, commitments, tasks, minGap);
    if (!repacked) continue;

    for (const block of repacked) {
      const idx = tasks.findIndex((t) => t.id === block.id || t.taskId === block.taskId);
      if (idx >= 0) tasks[idx] = block;
    }

    changed = true;
    reasons.push(
      `Reordered ${day.dateKey} for cognitive balance (${Math.round(currentScore)}→${Math.round(newScore)})`
    );
  }

  const result = assembleTimeline(commitments, tasks, preserved, timeline, executionContext?.schedulingConfig);
  return { timeline: result, changed, reasons };
}

/**
 * 3. Context Switching — prefer 2–3 coherent work themes per day.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passContextThemes(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  for (const day of timeline.days) {
    const dayTasks = tasks.filter((t) => t.dateKey === day.dateKey);
    const themes = [...new Set(dayTasks.map((t) => getWorkTheme(t, taskContext)))];

    if (themes.length === 1 && dayTasks.length >= 4) {
      const toMove = [...dayTasks]
        .filter((t) => !t.isLocked)
        .sort((a, b) => blockDuration(a) - blockDuration(b))
        .slice(0, Math.ceil(dayTasks.length / 3));

      for (const task of toMove) {
        const targetDays = timeline.days
          .filter((d) => d.dateKey !== day.dateKey)
          .sort((a, b) => {
            const themesA = analyzeDayWithContext(timeline, a.dateKey, taskContext, undefined, executionContext).themes.length;
            const themesB = analyzeDayWithContext(timeline, b.dateKey, taskContext, undefined, executionContext).themes.length;
            return themesA - themesB;
          });

        for (const target of targetDays) {
          const moved = tryMoveTaskToDay(
            task,
            target.dateKey,
            commitments,
            tasks,
            moveOptionsForTask(task, taskContext, executionContext)
          );
          if (!moved) continue;
          const idx = tasks.findIndex((t) => t.id === task.id);
          tasks[idx] = moved;
          changed = true;
          reasons.push(
            `Moved "${task.title ?? task.taskId}" from ${day.dateKey} to ${target.dateKey} to avoid single-theme day`
          );
          break;
        }
      }
    } else if (themes.length > 3) {
      const themeCounts = new Map();
      for (const task of dayTasks) {
        const theme = getWorkTheme(task, taskContext);
        themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1);
      }

      const smallestTheme = [...themeCounts.entries()]
        .sort((a, b) => a[1] - b[1])[0]?.[0];

      if (smallestTheme) {
        const task = dayTasks.find(
          (t) => !t.isLocked && getWorkTheme(t, taskContext) === smallestTheme
        );
        if (task) {
          for (const target of timeline.days.filter((d) => d.dateKey !== day.dateKey)) {
            const moved = tryMoveTaskToDay(
            task,
            target.dateKey,
            commitments,
            tasks,
            moveOptionsForTask(task, taskContext, executionContext)
          );
            if (!moved) continue;
            const idx = tasks.findIndex((t) => t.id === task.id);
            tasks[idx] = moved;
            changed = true;
            reasons.push(
              `Moved "${task.title ?? task.taskId}" off ${day.dateKey} to reduce theme count (${themes.length}→${themes.length - 1})`
            );
            break;
          }
        }
      }
    }
  }

  return {
    timeline: assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline),
    changed,
    reasons,
  };
}

/**
 * 4. Workload Variance — rebalance days significantly heavier than neighbors.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passWorkloadVariance(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  const workloads = timeline.days.map((day) => {
    const metrics = analyzeDayWithContext(
      timeline,
      day.dateKey,
      taskContext,
      tasks.filter((t) => t.dateKey === day.dateKey),
      executionContext
    );
    return { dateKey: day.dateKey, workload: compositeWorkload(metrics), metrics };
  });

  for (let i = 0; i < workloads.length; i += 1) {
    const current = workloads[i];
    const neighbors = [workloads[i - 1], workloads[i + 1]].filter(Boolean);
    if (neighbors.length === 0) continue;

    const neighborAvg = neighbors.reduce((s, n) => s + n.workload, 0) / neighbors.length;
    if (current.workload <= neighborAvg * 1.35) continue;
    if (current.metrics.remainingCapacity > 45) continue;

    const movable = tasks
      .filter((t) => t.dateKey === current.dateKey && !t.isLocked)
      .sort((a, b) => blockDuration(a) - blockDuration(b));

    for (const task of movable) {
      const target = neighbors.sort((a, b) => a.workload - b.workload)[0];
      if (!target) break;
      if (target.workload + blockDuration(task) > neighborAvg * 1.1) continue;

      const moved = tryMoveTaskToDay(
        task,
        target.dateKey,
        commitments,
        tasks,
        moveOptionsForTask(task, taskContext, executionContext)
      );
      if (!moved) continue;

      const idx = tasks.findIndex((t) => t.id === task.id);
      tasks[idx] = moved;
      changed = true;
      reasons.push(
        `Moved to ${formatDayName(target.dateKey)} to reduce ${formatDayName(current.dateKey)} workload`
      );
      break;
    }
  }

  return {
    timeline: assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline),
    changed,
    reasons,
  };
}

/**
 * 5. Recovery — planned buffer blocks (splitting is separate).
 */
export function passRecoveryBuffers(timeline, taskContext, executionContext) {
  return passPlannedRecovery(timeline, taskContext, executionContext);
}

/**
 * 6. Momentum — prefer early placement of tasks that unblock dependency chains.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {ExecutionContext} [executionContext]
 * @returns {PassResult}
 */
export function passMomentum(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  const dateKeys = timeline.days.map((d) => d.dateKey).sort();
  const earlyCutoff = dateKeys[Math.floor(dateKeys.length / 3)] ?? dateKeys[0];

  const unblockers = tasks
    .filter((t) => {
      const meta = taskContext.get(t.taskId ?? '');
      return meta && meta.unblockValue > 0 && !t.isLocked;
    })
    .sort((a, b) => {
      const ua = taskContext.get(a.taskId ?? '')?.unblockValue ?? 0;
      const ub = taskContext.get(b.taskId ?? '')?.unblockValue ?? 0;
      if (ub !== ua) return ub - ua;
      return String(a.taskId).localeCompare(String(b.taskId));
    });

  for (const task of unblockers) {
    if (task.dateKey <= earlyCutoff) continue;

    for (const dateKey of dateKeys.filter((d) => d <= earlyCutoff)) {
      const moved = tryMoveTaskToDay(
        task,
        dateKey,
        commitments,
        tasks,
        moveOptionsForTask(task, taskContext, executionContext)
      );
      if (!moved) continue;

      const meta = taskContext.get(task.taskId ?? '');
      const idx = tasks.findIndex((t) => t.id === task.id);
      tasks[idx] = moved;
      changed = true;
      reasons.push(
        `Placed "${task.title ?? task.taskId}" on ${formatDayName(dateKey)} early — unlocks ${meta?.unblockValue ?? 0} dependent task${(meta?.unblockValue ?? 0) === 1 ? '' : 's'}`
      );
      break;
    }
  }

  return {
    timeline: assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline),
    changed,
    reasons,
  };
}

/**
 * Final capacity fill — pull meaningful work earlier when days have sustainable room.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passCapacityFill(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  const dateKeys = timeline.days.map((d) => d.dateKey).sort();

  for (let round = 0; round < 8; round += 1) {
    let movedThisRound = false;

    for (const dateKey of dateKeys) {
      const dayTasks = tasks.filter((t) => t.dateKey === dateKey);
      const metrics = analyzeDayWithContext(timeline, dateKey, taskContext, dayTasks, executionContext);
      if (metrics.remainingCapacity < 25) continue;

      const laterTasks = tasks
        .filter((t) => t.dateKey > dateKey && !t.isLocked)
        .sort((a, b) => {
          const pa = taskContext.get(a.taskId ?? '')?.priority ?? 3;
          const pb = taskContext.get(b.taskId ?? '')?.priority ?? 3;
          if (pb !== pa) return pb - pa;
          return b.dateKey.localeCompare(a.dateKey);
        });

      for (const task of laterTasks) {
        const duration = blockDuration(task);
        if (duration > metrics.remainingCapacity + 10) continue;
        if (metrics.plannedMinutes + duration > metrics.hardCeiling) continue;

        const moved = tryMoveTaskToDay(
          task,
          dateKey,
          commitments,
          tasks,
          moveOptionsForTask(task, taskContext, executionContext, { preferSpread: true })
        );
        if (!moved) continue;

        const idx = tasks.findIndex((t) => t.id === task.id);
        tasks[idx] = moved;
        changed = true;
        movedThisRound = true;
        reasons.push(
          `Pulled "${task.title ?? task.taskId}" forward to ${formatDayName(dateKey)} — using remaining sustainable capacity (${Math.round(metrics.remainingCapacity)}m available)`
        );
        timeline = assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline);
        break;
      }
      if (movedThisRound) break;
    }

    if (!movedThisRound) break;
  }

  return {
    timeline: assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline),
    changed,
    reasons,
  };
}

/**
 * Passes run in this order each iteration, and every candidate is accepted only
 * if it improves Expected Execution. `dayCompaction` runs last because it works
 * on whatever shape the task-level passes settled on.
 *
 * @type {Array<{ name: string, fn: (timeline: ExecutionTimeline, taskContext: Map<string, TaskContextEntry>, executionContext?: ExecutionContext) => PassResult }>}
 */
export const OPTIMIZATION_PASSES = [
  { name: 'importantWorkEarly', fn: passImportantWorkEarly },
  { name: 'momentum', fn: passMomentum },
  { name: 'weeklyFlow', fn: passWeeklyFlow },
  { name: 'dayStarter', fn: passDayStarter },
  { name: 'deepWorkProtection', fn: passDeepWorkProtection },
  { name: 'humanCognitiveOrder', fn: passHumanCognitiveOrder },
  { name: 'contextThemes', fn: passContextThemes },
  { name: 'workloadVariance', fn: passWorkloadVariance },
  { name: 'dailyCapacity', fn: passDailyCapacity },
  { name: 'intelligentSplitting', fn: passIntelligentSplitting },
  { name: 'plannedRecovery', fn: passPlannedRecovery },
  { name: 'capacityFill', fn: passCapacityFill },
  { name: 'dayCompaction', fn: passDayCompaction },
];
