import { resolveSchedulingConfig } from '../../config/schedulingConfig.js';
import { ExecutionBlockType } from '../../models/ExecutionBlock.ts';
import {
  cloneTimeline,
  getCommitmentBlocks,
  getTaskBlocks,
  rebuildTimeline,
  splitLongTaskBlock,
} from '../timelineUtils.js';
import { isDerivedRecoveryBlock, syncRecoveryBlocks } from '../recoverySync.js';

/** @typedef {import('../../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * A recovery-heavy variant: cap bouts at the shortest deep-session length the
 * policy allows and give each one a full micro break.
 *
 * Reduces cognitive overload and improves schedule confidence (Expected Execution).
 *
 * @see ../objective.js
 * @param {ExecutionTimeline} timeline
 * @param {import('../../models/ExecutionContext.ts').ExecutionContext} [context]
 * @returns {{ strategy: string, timeline: ExecutionTimeline }}
 */
export function generateRecoveryCandidate(timeline, context) {
  const config = resolveSchedulingConfig(context?.schedulingConfig);
  const deep = config.session.kinds.deep;
  const boutMinutes = deep?.minMinutes ?? config.session.minMinutes;
  const breakMinutes = config.recovery.micro.maxMinutes;

  const cloned = cloneTimeline(timeline);
  const commitments = getCommitmentBlocks(cloned.blocks);
  const preserved = cloned.blocks.filter(
    (b) => b.type !== ExecutionBlockType.TASK
      && b.type !== ExecutionBlockType.COMMITMENT
      && !isDerivedRecoveryBlock(b)
  );

  /** @type {import('../../models/ExecutionBlock.ts').ExecutionBlock[]} */
  const expanded = [...commitments];

  for (const task of getTaskBlocks(cloned.blocks)) {
    expanded.push(...splitLongTaskBlock(task, boutMinutes, breakMinutes));
  }

  return {
    strategy: 'recovery',
    timeline: rebuildTimeline(
      cloned,
      syncRecoveryBlocks([...expanded, ...preserved], context?.schedulingConfig)
    ),
  };
}
