/**
 * Human-planner helpers for the optimization engine.
 *
 * @module optimization/plannerHeuristics
 */

import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { isWeekend } from '../scheduling/heuristics.js';
import { getBlockTaskMeta } from './buildTaskContext.js';
import {
  blockDuration,
  getCommitmentBlocks,
  getFreeWindows,
  getTaskBlocks,
} from './timelineUtils.js';
import { cognitiveTier, estimateBlockCognitiveLoad, DEEP_WORK_THRESHOLD_MINUTES } from './heuristics.js';

/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('./buildTaskContext.js').TaskContextEntry} TaskContextEntry */

const ADMIN_TITLE = /\b(email|call|reply|text|dm|inbox|file|sort|organize|admin|errand|quick)\b/i;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * @param {string} dateKey
 * @returns {string}
 */
export function formatDayName(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return DAY_NAMES[new Date(y, m - 1, d).getDay()];
}

/**
 * @param {TaskContextEntry|null|undefined} meta
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @returns {boolean}
 */
export function isAdminTask(meta, block) {
  const duration = blockDuration(block);
  if (duration > 45) return false;
  if (meta?.energy === 'low') return true;
  if (meta && meta.cognitiveLoad <= 35) return true;
  return ADMIN_TITLE.test(block.title ?? meta?.title ?? '');
}

/**
 * @param {TaskContextEntry|null|undefined} meta
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @returns {boolean}
 */
export function needsDeepWork(meta, block) {
  const duration = blockDuration(block);
  if (duration >= DEEP_WORK_THRESHOLD_MINUTES) return true;
  if (meta?.energy === 'high') return true;
  if (meta && meta.cognitiveLoad >= 66) return true;
  return (meta?.tags ?? []).some((t) => /deep|focus|complex/i.test(t));
}

/**
 * @param {TaskContextEntry|null|undefined} meta
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {boolean}
 */
export function isGoodDayStarter(meta, block, taskContext) {
  const load = estimateBlockCognitiveLoad(block, taskContext);
  const tier = cognitiveTier(load);
  const duration = blockDuration(block);
  if (tier === 'hard' && duration >= 60) return false;
  if (tier === 'easy') return true;
  return duration <= 45 && tier !== 'hard';
}

/**
 * Pick the best momentum-building opener for a day.
 *
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} dayTasks
 * @param {Map<string, TaskContextEntry>} taskContext
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function pickDayStarter(dayTasks, taskContext) {
  if (dayTasks.length === 0) return null;

  const scored = dayTasks.map((task) => {
    const meta = getBlockTaskMeta(task, taskContext);
    const load = estimateBlockCognitiveLoad(task, taskContext);
    const tier = cognitiveTier(load);
    const duration = blockDuration(task);
    let score = 0;
    if (tier === 'easy') score += 40;
    else if (tier === 'medium') score += 20;
    if (duration <= 30) score += 25;
    else if (duration <= 45) score += 15;
    if (meta && meta.unblockValue > 0) score += meta.unblockValue * 8;
    if (isAdminTask(meta, task)) score += 10;
    return { task, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.task.taskId).localeCompare(String(b.task.taskId));
  });

  return scored[0]?.task ?? null;
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function getPrecedingBlock(timeline, block) {
  const dayBlocks = timeline.blocks
    .filter((b) => b.dateKey === block.dateKey && b.type !== ExecutionBlockType.BUFFER)
    .sort((a, b) => a.startMinutes - b.startMinutes);

  let prev = null;
  for (const b of dayBlocks) {
    if (b.id === block.id) return prev;
    if (b.endMinutes <= block.startMinutes) prev = b;
  }
  return prev;
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @returns {boolean}
 */
export function isFirstTaskOfDay(timeline, block) {
  const tasks = getTaskBlocks(timeline.blocks)
    .filter((b) => b.dateKey === block.dateKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);
  return tasks[0]?.id === block.id;
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} allTasks
 * @returns {Array<{ startMinutes: number, endMinutes: number, size: number }>}
 */
export function getDayWindows(timeline, dateKey, allTasks) {
  const commitments = getCommitmentBlocks(timeline.blocks);
  const occupied = [
    ...commitments.filter((b) => b.dateKey === dateKey),
    ...allTasks.filter((b) => b.dateKey === dateKey),
  ];
  return getFreeWindows(dateKey, occupied).map((w) => ({
    ...w,
    size: w.endMinutes - w.startMinutes,
  }));
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock} block
 * @param {import('../models/ExecutionBlock.ts').ExecutionBlock[]} allTasks
 * @returns {{ size: number }|null}
 */
export function getBlockWindow(timeline, block, allTasks) {
  const windows = getDayWindows(timeline, block.dateKey, allTasks.filter((t) => t.id !== block.id));
  for (const w of windows) {
    if (block.startMinutes >= w.startMinutes && block.endMinutes <= w.endMinutes) {
      return { size: w.size };
    }
  }
  return null;
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {string} dateKey
 * @returns {boolean}
 */
export function isEmptyWeekday(timeline, dateKey) {
  if (isWeekend(dateKey)) return false;
  const minutes = getTaskBlocks(timeline.blocks)
    .filter((b) => b.dateKey === dateKey)
    .reduce((s, b) => s + blockDuration(b), 0);
  return minutes === 0;
}

/**
 * @param {string} dateKey
 * @param {string} planFromDate
 * @param {number} horizonDays
 * @returns {boolean}
 */
export function isEarlyInWeek(dateKey, planFromDate, horizonDays) {
  const keys = [];
  const [y, m, d] = planFromDate.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  for (let i = 0; i < horizonDays; i += 1) {
    const dt = new Date(start);
    dt.setDate(start.getDate() + i);
    keys.push(dt.toISOString().slice(0, 10));
  }
  const third = Math.max(1, Math.floor(keys.length / 3));
  return keys.indexOf(dateKey) <= third;
}

/**
 * @param {TaskContextEntry|null|undefined} meta
 * @param {string} dateKey
 * @returns {boolean}
 */
export function deadlineJustifiesWeekend(meta, dateKey) {
  if (!meta?.dueDate) return false;
  if (!isWeekend(dateKey)) return false;
  return meta.dueDate <= dateKey;
}

export { isWeekend };
