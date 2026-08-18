import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import {
  blockDuration,
  canPlace,
  cloneTimeline,
  dailyTaskMinutes,
  getCommitmentBlocks,
  getFreeWindows,
  getTaskBlocks,
  rebuildTimeline,
  repositionTaskBlock,
} from '../timelineUtils.js';
import { isDerivedRecoveryBlock, syncRecoveryBlocks } from '../recoverySync.js';

/** @typedef {import('../../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */
/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */

/**
 * Redistribute tasks from overloaded to lighter days.
 * Targets momentum consistency and effort distribution (Expected Execution rewards)
 * while respecting burnout risk constraints.
 * @see ../objective.js
 * @param {ExecutionTimeline} timeline
 * @returns {{ strategy: string, timeline: ExecutionTimeline }}
 */
export function generateBalancedCandidate(timeline) {
  const cloned = cloneTimeline(timeline);
  const commitments = getCommitmentBlocks(cloned.blocks);
  /** @type {ExecutionBlock[]} */
  let tasks = getTaskBlocks(cloned.blocks).map((t) => ({ ...t }));

  const loads = dailyTaskMinutes({ ...cloned, blocks: [...commitments, ...tasks] });
  const values = [...loads.values()];
  const total = values.reduce((a, b) => a + b, 0);
  const ideal = total / Math.max(1, cloned.days.length);

  const sortedTasks = [...tasks].sort((a, b) => {
    const dDiff = blockDuration(b) - blockDuration(a);
    if (dDiff !== 0) return dDiff;
    return String(a.taskId).localeCompare(String(b.taskId));
  });

  for (let pass = 0; pass < 3; pass += 1) {
    const currentLoads = dailyTaskMinutes(rebuildTimeline(cloned, [...commitments, ...tasks]));
    let maxDay = '';
    let maxLoad = -1;
    let minDay = '';
    let minLoad = Infinity;

    for (const [dateKey, minutes] of currentLoads.entries()) {
      if (minutes > maxLoad) { maxLoad = minutes; maxDay = dateKey; }
      if (minutes < minLoad) { minLoad = minutes; minDay = dateKey; }
    }

    if (!maxDay || !minDay || maxDay === minDay) break;
    if (maxLoad <= ideal * 1.2 || minLoad >= ideal * 0.8) break;

    const movable = sortedTasks
      .filter((t) => t.dateKey === maxDay && !t.isLocked)
      .sort((a, b) => blockDuration(a) - blockDuration(b));

    let moved = false;
    for (const task of movable) {
      const duration = blockDuration(task);
      const windows = getFreeWindows(minDay, [...commitments, ...tasks]);
      for (const window of windows) {
        if (window.endMinutes - window.startMinutes < duration + 10) continue;
        const candidate = repositionTaskBlock(task, minDay, window.startMinutes);
        if (!canPlace([...commitments, ...tasks.filter((t) => t.id !== task.id)], candidate)) continue;
        tasks = tasks.map((t) => (t.id === task.id ? candidate : t));
        moved = true;
        break;
      }
      if (moved) break;
    }
    if (!moved) break;
  }

  // Reserved breaks such as lunch belong to the clock, not to a session, so they
  // survive redistribution; session recovery is re-derived from where work landed.
  const reserved = cloned.blocks.filter(
    (b) => b.type !== ExecutionBlockType.TASK
      && b.type !== ExecutionBlockType.COMMITMENT
      && !isDerivedRecoveryBlock(b)
  );

  return {
    strategy: 'balanced',
    timeline: rebuildTimeline(cloned, syncRecoveryBlocks([...commitments, ...tasks, ...reserved])),
  };
}
