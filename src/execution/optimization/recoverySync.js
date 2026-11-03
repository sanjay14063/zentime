/**
 * Keep recovery blocks honest after the optimizer moves work around.
 *
 * Recovery is *derived* from the session layout, not an independent fact: a break
 * only means something relative to the work on either side of it. The optimizer
 * moves task blocks between days, so any recovery it carried over verbatim would
 * describe a session that is no longer there — a break following nothing, or two
 * sessions running back to back with the gap between them unlabelled.
 *
 * So derived recovery is discarded and re-emitted from the resulting layout.
 * Blocks the user or the calendar own (lunch, commitments, anything the engine did
 * not generate) are left untouched.
 *
 * @module optimization/recoverySync
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { classifyGapForRecovery } from '../config/resolveAdaptiveRecovery.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';

/** @typedef {import('../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */
/** @typedef {import('../models/SchedulingConfig.ts').SchedulingConfig} SchedulingConfig */

/** Sources whose break/buffer blocks the engine generates and may regenerate. */
const DERIVED_SOURCES = new Set([
  'schedulerV1.sessions',
  'optimizer.buffer',
  'optimizer.recovery',
  'optimizer.split',
]);

/**
 * Is this a break the engine derived from a session, rather than one that was
 * reserved on the user's behalf?
 *
 * Lunch is reserved against the clock rather than against a session, so it
 * survives regardless of how the work around it moves.
 *
 * @param {ExecutionBlock} block
 * @returns {boolean}
 */
export function isDerivedRecoveryBlock(block) {
  if (block.type !== ExecutionBlockType.BREAK && block.type !== ExecutionBlockType.BUFFER) {
    return false;
  }
  if (block.recoveryKind === 'lunch') return false;
  return DERIVED_SOURCES.has(String(block.source));
}

/**
 * Classify a gap between two sessions against the configured recovery bands.
 *
 * @param {number} gap
 * @param {SchedulingConfig} config
 * @returns {{ kind: 'micro'|'medium'|'long', minutes: number }|null}
 */
function classifyGap(gap, config) {
  return classifyGapForRecovery(gap, config, { hasFollowingWork: true });
}

/**
 * Re-derive recovery blocks for a set of blocks spanning any number of days.
 *
 * A recovery block is emitted only between two task blocks on the same day, which
 * is what stops a day from ending on a break that leads nowhere. Gaps already
 * explained by something else — a commitment, a reserved lunch — are left as they
 * are rather than being labelled twice. Interior leftover time longer than a
 * recovery band is labelled as free time so it is not an unexplained hole.
 *
 * @param {ExecutionBlock[]} blocks
 * @param {SchedulingConfig|Record<string, unknown>} [schedulingConfig]
 * @returns {ExecutionBlock[]}
 */
export function syncRecoveryBlocks(blocks, schedulingConfig) {
  const config = resolveSchedulingConfig(schedulingConfig);
  const { minEmittedMinutes } = config.recovery;

  const kept = blocks.filter((b) => !isDerivedRecoveryBlock(b));

  /** @type {Map<string, ExecutionBlock[]>} */
  const tasksByDay = new Map();
  /** @type {Map<string, ExecutionBlock[]>} */
  const occupiedByDay = new Map();

  for (const block of kept) {
    if (block.type === ExecutionBlockType.TASK) {
      if (!tasksByDay.has(block.dateKey)) tasksByDay.set(block.dateKey, []);
      tasksByDay.get(block.dateKey).push(block);
    } else {
      if (!occupiedByDay.has(block.dateKey)) occupiedByDay.set(block.dateKey, []);
      occupiedByDay.get(block.dateKey).push(block);
    }
  }

  /** @type {ExecutionBlock[]} */
  const recovery = [];

  for (const [dateKey, dayTasks] of tasksByDay.entries()) {
    const sorted = [...dayTasks].sort((a, b) => a.startMinutes - b.startMinutes);
    const occupied = occupiedByDay.get(dateKey) ?? [];

    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1];
      const next = sorted[i];
      const from = prev.endMinutes;
      const gap = next.startMinutes - from;
      if (gap < minEmittedMinutes) continue;

      const classified = classifyGap(gap, config);
      if (!classified) continue;

      const { kind, minutes } = classified;
      const to = Math.min(from + minutes, next.startMinutes);
      if (to - from < minEmittedMinutes) continue;

      const alreadyExplained = occupied.some(
        (b) => b.startMinutes < to && b.endMinutes > from
      );
      if (alreadyExplained) continue;

      const isBreak = kind !== 'micro';
      const title = kind === 'free'
        ? (config.recovery.freeTimeTitle || 'Recovery / Free time')
        : (isBreak ? 'Recovery' : undefined);

      recovery.push({
        id: `rec-${dateKey}-${from}-${kind}`,
        type: isBreak ? ExecutionBlockType.BREAK : ExecutionBlockType.BUFFER,
        dateKey,
        startMinutes: from,
        endMinutes: to,
        ...(title ? { title } : {}),
        ...(isBreak ? { breakKind: kind === 'long' || kind === 'free' ? 'long' : 'short' } : {}),
        isLocked: true,
        source: 'optimizer.recovery',
        followsBlockId: prev.id,
        afterSessionId: prev.sessionId ?? null,
        recoveryKind: kind,
      });
    }
  }

  return [...kept, ...recovery];
}
