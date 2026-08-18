/**
 * Human-planner optimization passes.
 *
 * @module optimization/plannerPasses
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { isWeekend } from '../scheduling/heuristics.js';
import {
  analyzeDayWithContext,
  cognitiveTier,
  compositeWorkload,
  estimateBlockCognitiveLoad,
  scoreCognitiveTransition,
  scoreDayCognitiveSequence,
  DEEP_WORK_THRESHOLD_MINUTES,
} from './heuristics.js';
import { getBlockTaskMeta } from './buildTaskContext.js';
import {
  formatDayName,
  isAdminTask,
  needsDeepWork,
  pickDayStarter,
  isEmptyWeekday,
  deadlineJustifiesWeekend,
} from './plannerHeuristics.js';
import {
  assembleTimeline,
  partitionBlocks,
  repackDayTasks,
  tryMoveTaskToDay,
} from './passUtils.js';
import { moveOptionsForTask, recoveryGapMinutes } from './schedulingOptions.js';
import {
  blockDuration,
  getTaskBlocks,
  rebuildTimeline,
  splitLongTaskBlock,
} from './timelineUtils.js';
import { syncRecoveryBlocks } from './recoverySync.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */
/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('./passes.js').PassResult} PassResult */

/**
 * Finish important work early — without front-loading every difficult task.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @param {ExecutionContext} [executionContext]
 * @returns {PassResult}
 */
export function passImportantWorkEarly(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  const dateKeys = timeline.days.map((d) => d.dateKey).sort();
  const midWeek = dateKeys[Math.floor(dateKeys.length / 2)] ?? dateKeys[0];

  const candidates = tasks
    .filter((t) => {
      const meta = taskContext.get(t.taskId ?? '');
      return meta && meta.priority >= 4 && !t.isLocked && t.dateKey > midWeek;
    })
    .sort((a, b) => {
      const pa = taskContext.get(a.taskId ?? '')?.priority ?? 0;
      const pb = taskContext.get(b.taskId ?? '')?.priority ?? 0;
      if (pb !== pa) return pb - pa;
      return String(a.taskId).localeCompare(String(b.taskId));
    });

  for (const task of candidates) {
    const load = estimateBlockCognitiveLoad(task, taskContext);
    const isHeavy = cognitiveTier(load) === 'hard' && blockDuration(task) >= 75;

    for (const dateKey of dateKeys.filter((d) => d <= midWeek && !isWeekend(d))) {
      if (isHeavy && dateKey === dateKeys[0]) continue;

      const moved = tryMoveTaskToDay(task, dateKey, commitments, tasks, {
        ...moveOptionsForTask(task, taskContext, executionContext),
        preferLargest: isHeavy,
      });
      if (!moved) continue;

      const idx = tasks.findIndex((t) => t.id === task.id);
      tasks[idx] = moved;
      changed = true;
      reasons.push(
        `Moved important "${task.title ?? task.taskId}" to ${formatDayName(dateKey)} to finish key work early without rushing the end of the week`
      );
      break;
    }
    if (changed) break;
  }

  return {
    timeline: assembleTimeline(commitments, tasks, partitionBlocks(timeline).preserved, timeline),
    changed,
    reasons,
  };
}

/**
 * Day momentum — open each day with an achievable starter task.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passDayStarter(timeline, taskContext, executionContext) {
  const { commitments, tasks, preserved } = partitionBlocks(timeline);
  const minGap = recoveryGapMinutes(executionContext);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  for (const day of timeline.days) {
    const dayTasks = tasks.filter((t) => t.dateKey === day.dateKey && !t.isLocked);
    if (dayTasks.length < 2) continue;

    const ordered = [...dayTasks].sort((a, b) => a.startMinutes - b.startMinutes);
    const first = ordered[0];
    if (pickDayStarter(dayTasks, taskContext)?.id === first.id) continue;

    const starter = pickDayStarter(dayTasks, taskContext);
    if (!starter || starter.id === first.id) continue;

    const rest = ordered.filter((t) => t.id !== starter.id);
    const newOrder = [starter, ...rest];
    const repacked = repackDayTasks(day.dateKey, newOrder, commitments, tasks, minGap);
    if (!repacked) continue;

    for (const block of repacked) {
      const idx = tasks.findIndex((t) => t.id === block.id || t.taskId === block.taskId);
      if (idx >= 0) tasks[idx] = block;
    }

    changed = true;
    reasons.push(
      `Opened ${formatDayName(day.dateKey)} with "${starter.title ?? starter.taskId}" — an achievable momentum builder before deeper work`
    );
  }

  return {
    timeline: assembleTimeline(commitments, tasks, preserved, timeline, executionContext?.schedulingConfig),
    changed,
    reasons,
  };
}

/**
 * Protect deep work — match demanding tasks to large windows; admin tasks to gaps.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passDeepWorkProtection(timeline, taskContext, executionContext) {
  const { commitments, tasks, preserved } = partitionBlocks(timeline);
  const minGap = recoveryGapMinutes(executionContext);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  for (const day of timeline.days) {
    const dayTasks = tasks.filter((t) => t.dateKey === day.dateKey && !t.isLocked);
    if (dayTasks.length < 2) continue;

    const deepTasks = dayTasks.filter((t) => needsDeepWork(getBlockTaskMeta(t, taskContext), t));
    const adminTasks = dayTasks.filter((t) => isAdminTask(getBlockTaskMeta(t, taskContext), t));
    if (deepTasks.length === 0 || adminTasks.length === 0) continue;

    const misplacedDeep = deepTasks.find((t) => {
      const w = blockDuration(t);
      return w < DEEP_WORK_THRESHOLD_MINUTES && needsDeepWork(getBlockTaskMeta(t, taskContext), t);
    });
    const adminInLargeSlot = adminTasks.find((t) => {
      const following = dayTasks.filter((x) => x.startMinutes > t.startMinutes);
      const gapAfter = following[0]
        ? following[0].startMinutes - t.endMinutes
        : 120;
      return gapAfter >= 60 || blockDuration(t) <= 30;
    });

    if (!misplacedDeep && !adminInLargeSlot) continue;

    const deepFirst = [
      ...deepTasks.sort((a, b) => blockDuration(b) - blockDuration(a)),
      ...dayTasks.filter((t) => !deepTasks.includes(t) && !adminTasks.includes(t)),
      ...adminTasks.sort((a, b) => blockDuration(a) - blockDuration(b)),
    ];
    const uniqueOrder = [...new Map(deepFirst.map((t) => [t.id, t])).values()];
    const repacked = repackDayTasks(day.dateKey, uniqueOrder, commitments, tasks, minGap);
    if (!repacked) continue;

    for (const block of repacked) {
      const idx = tasks.findIndex((t) => t.id === block.id || t.taskId === block.taskId);
      if (idx >= 0) tasks[idx] = block;
    }

    changed = true;
    reasons.push(
      `Protected deep work on ${formatDayName(day.dateKey)} — large blocks reserved for demanding tasks, shorter gaps for admin work`
    );
  }

  return {
    timeline: assembleTimeline(commitments, tasks, preserved, timeline, executionContext?.schedulingConfig),
    changed,
    reasons,
  };
}

/**
 * Split long tasks only when cognitively demanding — avoid excessive fragmentation.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passIntelligentSplitting(timeline, taskContext, executionContext) {
  const config = resolveSchedulingConfig(executionContext?.schedulingConfig);
  const deep = config.session.kinds.deep;
  const maxBoutMinutes = deep?.maxMinutes ?? config.session.minMinutes;
  const splitBoutMinutes = deep?.minMinutes ?? config.session.minMinutes;
  const breakMinutes = config.recovery.micro.maxMinutes;

  const { commitments, preserved } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  /** @type {import('../models/ExecutionBlock.ts').ExecutionBlock[]} */
  const result = [...commitments];

  for (const task of getTaskBlocks(timeline.blocks)) {
    const meta = getBlockTaskMeta(task, taskContext);
    const duration = blockDuration(task);
    const shouldSplit = duration > maxBoutMinutes
      && (needsDeepWork(meta, task) || estimateBlockCognitiveLoad(task, taskContext) >= 60);

    if (shouldSplit) {
      result.push(...splitLongTaskBlock(task, splitBoutMinutes, breakMinutes));
      changed = true;
      reasons.push(
        `Split "${task.title ?? task.taskId}" into focused segments with recovery — long demanding work benefits from breaks`
      );
    } else {
      result.push(task);
    }
  }

  return {
    timeline: rebuildTimeline(timeline, [...result, ...preserved]),
    changed,
    reasons,
  };
}

/**
 * Weekly flow — intentional rhythm; sparing weekend use; no empty weekdays.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passWeeklyFlow(timeline, taskContext, executionContext) {
  const { commitments, tasks } = partitionBlocks(timeline);
  /** @type {string[]} */
  const reasons = [];
  let changed = false;

  const dateKeys = timeline.days.map((d) => d.dateKey).sort();

  for (const dateKey of dateKeys.filter(isWeekend)) {
    const weekendTasks = tasks.filter((t) => t.dateKey === dateKey && !t.isLocked);
    for (const task of weekendTasks) {
      const meta = getBlockTaskMeta(task, taskContext);
      if (deadlineJustifiesWeekend(meta, dateKey)) continue;

      for (const weekday of dateKeys.filter((d) => !isWeekend(d))) {
        if (!isEmptyWeekday({ ...timeline, blocks: [...commitments, ...tasks] }, weekday)) {
          const metrics = analyzeDayWithContext(
            timeline,
            weekday,
            taskContext,
            tasks.filter((t) => t.dateKey === weekday),
            executionContext
          );
          if (metrics.plannedMinutes + blockDuration(task) > metrics.targetCapacity) continue;
        }

        const moved = tryMoveTaskToDay(
          task,
          weekday,
          commitments,
          tasks,
          moveOptionsForTask(task, taskContext, executionContext)
        );
        if (!moved) continue;

        const idx = tasks.findIndex((t) => t.id === task.id);
        tasks[idx] = moved;
        changed = true;
        reasons.push(
          `Moved "${task.title ?? task.taskId}" from weekend to ${formatDayName(weekday)} — weekdays preferred unless deadlines require weekend work`
        );
        break;
      }
      if (changed) break;
    }
    if (changed) break;
  }

  if (!changed) {
    for (const emptyDay of dateKeys.filter((d) => isEmptyWeekday({ ...timeline, blocks: [...commitments, ...tasks] }, d))) {
      const workloads = dateKeys.map((dk) => {
        const metrics = analyzeDayWithContext(
          timeline,
          dk,
          taskContext,
          tasks.filter((t) => t.dateKey === dk),
          executionContext
        );
        return {
          dateKey: dk,
          metrics,
          workload: compositeWorkload(metrics),
        };
      });

      const heavy = workloads
        .filter((d) => d.dateKey > emptyDay && d.workload > 0)
        .sort((a, b) => b.workload - a.workload)[0];

      if (!heavy || heavy.workload <= 0) continue;
      if (heavy.metrics.remainingCapacity > 30) continue;

      const movable = tasks
        .filter((t) => t.dateKey === heavy.dateKey && !t.isLocked)
        .sort((a, b) => blockDuration(a) - blockDuration(b));

      for (const task of movable) {
        const moved = tryMoveTaskToDay(
          task,
          emptyDay,
          commitments,
          tasks,
          moveOptionsForTask(task, taskContext, executionContext)
        );
        if (!moved) continue;

        const idx = tasks.findIndex((t) => t.id === task.id);
        tasks[idx] = moved;
        changed = true;
        reasons.push(
          `Moved "${task.title ?? task.taskId}" to ${formatDayName(emptyDay)} — later day had spare capacity; keeps the week intentional without leaving weekdays empty`
        );
        break;
      }
      if (changed) break;
    }
  }

  if (!changed) {
    const hardByDay = dateKeys.map((dk) => {
      const dayTasks = tasks.filter((t) => t.dateKey === dk);
      const hardMinutes = dayTasks
        .filter((t) => cognitiveTier(estimateBlockCognitiveLoad(t, taskContext)) === 'hard')
        .reduce((s, t) => s + blockDuration(t), 0);
      return { dateKey: dk, hardMinutes };
    });

    const maxHard = hardByDay.sort((a, b) => b.hardMinutes - a.hardMinutes)[0];
    const lightDay = hardByDay.filter((d) => d.hardMinutes < maxHard.hardMinutes * 0.5 && !isWeekend(d.dateKey))[0];

    if (maxHard && lightDay && maxHard.hardMinutes > 120) {
      const hardTask = tasks
        .filter((t) => t.dateKey === maxHard.dateKey && !t.isLocked)
        .find((t) => cognitiveTier(estimateBlockCognitiveLoad(t, taskContext)) === 'hard');

      if (hardTask) {
        const moved = tryMoveTaskToDay(hardTask, lightDay.dateKey, commitments, tasks, {
          ...moveOptionsForTask(hardTask, taskContext, executionContext),
          preferLargest: true,
        });
        if (moved) {
          const idx = tasks.findIndex((t) => t.id === hardTask.id);
          tasks[idx] = moved;
          changed = true;
          reasons.push(
            `Spread difficult work from ${formatDayName(maxHard.dateKey)} to ${formatDayName(lightDay.dateKey)} — avoids concentrating all demanding work on one day`
          );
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
 * Enhanced cognitive balance — starter-first, then sustainable transitions.
 *
 * @param {ExecutionTimeline} timeline
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {PassResult}
 */
export function passHumanCognitiveOrder(timeline, taskContext, executionContext) {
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

    const starter = pickDayStarter(dayTasks, taskContext);
    /** @type {typeof dayTasks} */
    const remaining = dayTasks.filter((t) => t.id !== starter?.id);
    /** @type {typeof dayTasks} */
    const ordered = starter ? [starter] : [];

    while (remaining.length > 0) {
      const prevTier = ordered.length > 0
        ? cognitiveTier(estimateBlockCognitiveLoad(ordered[ordered.length - 1], taskContext))
        : 'medium';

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
      `Shaped ${formatDayName(day.dateKey)} for sustainable focus — momentum first, then balanced cognitive load`
    );
  }

  return {
    timeline: assembleTimeline(commitments, tasks, preserved, timeline, executionContext?.schedulingConfig),
    changed,
    reasons,
  };
}

/**
 * Recovery buffers only — splitting handled by intelligent splitting pass.
 *
 * @param {ExecutionTimeline} timeline
 * @returns {PassResult}
 */
export function passPlannedRecovery(timeline, _taskContext, executionContext) {
  return passPlannedRecoveryImpl(timeline, executionContext);
}

function passPlannedRecoveryImpl(timeline, executionContext) {
  const { commitments, preserved } = partitionBlocks(timeline);
  const tasks = getTaskBlocks(timeline.blocks);
  const synced = syncRecoveryBlocks(
    [...commitments, ...tasks, ...preserved],
    executionContext?.schedulingConfig
  );

  // Recovery can be added *or* dropped here, so compare the resulting set rather
  // than just its size.
  const before = new Set(timeline.blocks.map((b) => b.id));
  const changed = synced.length !== timeline.blocks.length
    || synced.some((b) => !before.has(b.id));

  return {
    timeline: rebuildTimeline(timeline, synced),
    changed,
    reasons: changed ? ['Aligned recovery blocks with the work either side of them'] : [],
  };
}
