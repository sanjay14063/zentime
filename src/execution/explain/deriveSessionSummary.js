/**
 * Summarize the final timeline as a sequence of work sessions and recovery.
 *
 * Read back off the rendered schedule, not from the scheduler's own session
 * records, so the debug panel describes the day the user actually sees even after
 * optimization has moved blocks around.
 *
 * @module explain/deriveSessionSummary
 */

import { resolveSchedulingConfig } from '../config/schedulingConfig.js';
import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { deriveSessionsFromDay } from './derivePlacements.js';

/** @typedef {import('../models/ExecutionContext.ts').ExecutionContext} ExecutionContext */
/** @typedef {import('../models/ExecutionTimeline.ts').ExecutionTimeline} ExecutionTimeline */

/**
 * @typedef {Object} SessionSummaryEntry
 * @property {string} dateKey
 * @property {number} indexInDay
 * @property {string|null} kind Config key of the session kind, when known
 * @property {string|null} label Display name of the kind
 * @property {number} startMinutes
 * @property {number} endMinutes
 * @property {number} minutes
 * @property {string[]} taskIds
 * @property {string[]} titles
 * @property {{ kind: string, minutes: number }|null} recovery Break that follows
 */

/**
 * @param {ExecutionTimeline} timeline Final, post-optimization timeline
 * @param {ExecutionContext} context
 * @returns {SessionSummaryEntry[]}
 */
export function deriveSessionSummary(timeline, context) {
  const config = resolveSchedulingConfig(context.schedulingConfig);
  const maxGap = Math.max(0, config.recovery.minEmittedMinutes - 1);

  /** @type {SessionSummaryEntry[]} */
  const summary = [];

  for (const day of timeline.days ?? []) {
    const taskBlocks = day.blocks
      .filter((b) => b.type === ExecutionBlockType.TASK && b.taskId)
      .sort((a, b) => a.startMinutes - b.startMinutes);
    if (taskBlocks.length === 0) continue;

    const recoveryBlocks = day.blocks
      .filter((b) => b.type === ExecutionBlockType.BREAK || b.type === ExecutionBlockType.BUFFER)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    deriveSessionsFromDay(taskBlocks, maxGap).forEach((session, indexInDay) => {
      const kind = session.blocks[0]?.sessionKind ?? null;
      const following = recoveryBlocks.find((b) => b.startMinutes === session.endMinutes) ?? null;

      summary.push({
        dateKey: day.dateKey,
        indexInDay,
        kind,
        label: kind ? config.session.kinds[kind]?.label ?? null : null,
        startMinutes: session.startMinutes,
        endMinutes: session.endMinutes,
        minutes: session.endMinutes - session.startMinutes,
        taskIds: session.blocks.map((b) => b.taskId),
        titles: session.blocks.map((b) => b.title ?? ''),
        recovery: following
          ? {
            kind: following.recoveryKind ?? (following.type === ExecutionBlockType.BREAK ? 'medium' : 'micro'),
            minutes: following.endMinutes - following.startMinutes,
          }
          : null,
      });
    });
  }

  return summary;
}
