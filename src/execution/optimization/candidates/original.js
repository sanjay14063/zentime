import { cloneTimeline, rebuildTimeline } from '../timelineUtils.js';
import { syncRecoveryBlocks } from '../recoverySync.js';

/** @typedef {import('../../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * Baseline candidate — normalize recovery without moving tasks.
 *
 * Preserves scheduler output exactly, re-deriving recovery from it so the baseline
 * every pass is compared against is already coherent.
 *
 * Scored by Expected Execution; does not optimize for slot-filling.
 *
 * @see ../objective.js
 * @param {ExecutionTimeline} timeline
 * @param {import('../../models/ExecutionContext.ts').ExecutionContext} [context]
 * @returns {{ strategy: string, timeline: ExecutionTimeline }}
 */
export function generateOriginalCandidate(timeline, context) {
  const cloned = cloneTimeline(timeline);
  return {
    strategy: 'original',
    timeline: rebuildTimeline(
      cloned,
      syncRecoveryBlocks(cloned.blocks, context?.schedulingConfig)
    ),
  };
}
