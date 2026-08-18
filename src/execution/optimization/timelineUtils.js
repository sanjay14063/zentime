import { DEFAULT_SCHEDULING_CONFIG } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { carveFreeWindows } from '../scheduling/utils.js';
import { deepClone } from '../utils/clone.js';

/** @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimelineDay} ExecutionTimelineDay */

const DEFAULT_DAY_START = 480;
const DEFAULT_DAY_END = 1200;

/**
 * Deep-clone a timeline (does not mutate the input).
 * @param {ExecutionTimeline} timeline
 * @returns {ExecutionTimeline}
 */
export function cloneTimeline(timeline) {
  return deepClone(timeline);
}

/**
 * @param {ExecutionBlock[]} blocks
 * @returns {ExecutionBlock[]}
 */
export function getCommitmentBlocks(blocks) {
  return blocks.filter((b) => b.type === ExecutionBlockType.COMMITMENT);
}

/**
 * @param {ExecutionBlock[]} blocks
 * @returns {ExecutionBlock[]}
 */
export function getTaskBlocks(blocks) {
  return blocks.filter((b) => b.type === ExecutionBlockType.TASK);
}

/**
 * @param {ExecutionBlock} block
 * @returns {number}
 */
export function blockDuration(block) {
  return Math.max(0, block.endMinutes - block.startMinutes);
}

/**
 * @param {ExecutionTimeline} timeline
 * @param {ExecutionBlock[]} blocks
 * @returns {ExecutionTimeline}
 */
export function rebuildTimeline(timeline, blocks) {
  const sorted = [...blocks].sort((a, b) => {
    const d = a.dateKey.localeCompare(b.dateKey);
    if (d !== 0) return d;
    return a.startMinutes - b.startMinutes;
  });

  const days = timeline.days.map((day) => {
    const dayBlocks = sorted.filter((b) => b.dateKey === day.dateKey);
    return {
      ...day,
      blocks: dayBlocks,
      totalScheduledMinutes: dayBlocks.reduce((sum, b) => sum + blockDuration(b), 0),
    };
  });

  return {
    ...timeline,
    blocks: sorted,
    days,
  };
}

/**
 * @param {string} dateKey
 * @param {ExecutionBlock[]} allBlocks
 * @param {number} [dayStart]
 * @param {number} [dayEnd]
 * @returns {Array<{ startMinutes: number, endMinutes: number }>}
 */
export function getFreeWindows(dateKey, allBlocks, dayStart = DEFAULT_DAY_START, dayEnd = DEFAULT_DAY_END) {
  const occupied = allBlocks.filter((b) => b.type !== ExecutionBlockType.BUFFER);
  return carveFreeWindows(dateKey, occupied, dayStart, dayEnd).map(
    ({ startMinutes, endMinutes }) => ({ startMinutes, endMinutes })
  );
}

/**
 * Can `candidate` sit here without colliding with existing work?
 *
 * `minGapMinutes` additionally keeps the candidate clear of other *task* blocks by
 * that much, which is how the session policy's micro break survives a move.
 * Commitments are excluded from the gap rule — work may legitimately start the
 * moment a meeting ends.
 *
 * @param {ExecutionBlock[]} blocks
 * @param {ExecutionBlock} candidate
 * @param {number} [minGapMinutes=0]
 * @returns {boolean}
 */
export function canPlace(blocks, candidate, minGapMinutes = 0) {
  return !blocks.some((b) => {
    if (b.dateKey !== candidate.dateKey) return false;
    if (b.type === ExecutionBlockType.BUFFER) return false;

    const gap = b.type === ExecutionBlockType.TASK ? minGapMinutes : 0;
    return candidate.startMinutes - gap < b.endMinutes
      && b.startMinutes - gap < candidate.endMinutes;
  });
}

/**
 * @param {ExecutionBlock} block
 * @param {string} dateKey
 * @param {number} startMinutes
 * @returns {ExecutionBlock}
 */
export function repositionTaskBlock(block, dateKey, startMinutes) {
  const duration = blockDuration(block);
  return {
    ...block,
    id: `opt-task-${dateKey}-${startMinutes}-${block.taskId}`,
    dateKey,
    startMinutes,
    endMinutes: startMinutes + duration,
    source: `${block.source ?? 'scheduler'}.optimizer`,
  };
}

/**
 * @param {ExecutionTimeline} timeline
 * @returns {Map<string, number>}
 */
export function dailyTaskMinutes(timeline) {
  const map = new Map();
  for (const day of timeline.days) {
    const minutes = day.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK)
      .reduce((sum, b) => sum + blockDuration(b), 0);
    map.set(day.dateKey, minutes);
  }
  return map;
}

/**
 * Split a task block that exceeds one deep-work session, inserting recovery.
 *
 * Defaults track the session policy so the optimizer cannot produce a bout longer
 * than the scheduler would have booked.
 *
 * @param {ExecutionBlock} block
 * @param {number} [maxMinutes]
 * @param {number} [breakMinutes]
 * @returns {ExecutionBlock[]}
 */
export function splitLongTaskBlock(
  block,
  maxMinutes = DEFAULT_SCHEDULING_CONFIG.session.kinds.deep.maxMinutes,
  breakMinutes = DEFAULT_SCHEDULING_CONFIG.recovery.micro.maxMinutes
) {
  const duration = blockDuration(block);
  if (duration <= maxMinutes) return [block];

  /** @type {ExecutionBlock[]} */
  const parts = [];
  let cursor = block.startMinutes;
  let remaining = duration;
  let part = 0;

  while (remaining > 0) {
    const chunk = Math.min(maxMinutes, remaining);
    parts.push({
      ...block,
      id: `${block.id}-part${part}`,
      startMinutes: cursor,
      endMinutes: cursor + chunk,
      source: `${block.source ?? 'task'}.optimizer.split`,
    });
    cursor += chunk;
    remaining -= chunk;
    part += 1;

    if (remaining > 0) {
      parts.push({
        id: `opt-break-${block.dateKey}-${cursor}-${block.taskId}`,
        type: ExecutionBlockType.BREAK,
        dateKey: block.dateKey,
        startMinutes: cursor,
        endMinutes: cursor + breakMinutes,
        title: 'Recovery break',
        isLocked: true,
        source: 'optimizer.recovery',
        breakKind: 'short',
        recoveryKind: 'micro',
      });
      cursor += breakMinutes;
    }
  }

  return parts;
}
