import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import {
  blockDuration,
  canPlace,
  cloneTimeline,
  getCommitmentBlocks,
  getFreeWindows,
  getTaskBlocks,
  rebuildTimeline,
  repositionTaskBlock,
} from '../timelineUtils.js';
import { syncRecoveryBlocks } from '../recoverySync.js';

/** @typedef {import('../../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * Reorder tasks within each day to batch by project.
 * Reduces context-switching constraint violations for higher Expected Execution.
 * @see ../objective.js
 * @param {ExecutionTimeline} timeline
 * @returns {{ strategy: string, timeline: ExecutionTimeline }}
 */
export function generateBatchedCandidate(timeline) {
  const cloned = cloneTimeline(timeline);
  const commitments = getCommitmentBlocks(cloned.blocks);
  const preserved = cloned.blocks.filter(
    (b) => b.type !== ExecutionBlockType.COMMITMENT &&
      b.type !== ExecutionBlockType.TASK
  );

  /** @type {import('../../models/ExecutionBlock.ts').ExecutionBlock[]} */
  const placed = [...commitments];

  for (const day of cloned.days) {
    const dayTasks = getTaskBlocks(day.blocks).map((t) => ({ ...t }));
    dayTasks.sort((a, b) => {
      const pa = a.projectId ?? 'zzz';
      const pb = b.projectId ?? 'zzz';
      const projDiff = pa.localeCompare(pb);
      if (projDiff !== 0) return projDiff;
      return a.startMinutes - b.startMinutes;
    });

    for (const task of dayTasks) {
      const duration = blockDuration(task);
      const windows = getFreeWindows(day.dateKey, placed);
      let positioned = null;

      for (const window of windows) {
        if (window.endMinutes - window.startMinutes < duration) continue;
        const candidate = repositionTaskBlock(task, day.dateKey, window.startMinutes);
        if (canPlace(placed, candidate)) {
          positioned = candidate;
          break;
        }
      }

      if (positioned) placed.push(positioned);
      else placed.push(task);
    }
  }

  return {
    strategy: 'batched',
    timeline: rebuildTimeline(cloned, syncRecoveryBlocks([...placed, ...preserved])),
  };
}
