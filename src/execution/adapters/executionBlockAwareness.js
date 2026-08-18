/**
 * Runtime execution-block awareness from the final ExecutionTimeline.
 *
 * @module adapters/executionBlockAwareness
 */

import { ExecutionBlockType } from '../models/ExecutionBlock.ts';
import { toLocalDateKey } from '../utils/dates.js';
import { isSleepBlock } from './blockSemantics.js';

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} timeline
 * @param {string} [dateKey]
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock[]}
 */
export function getTodayBlocks(timeline, dateKey = toLocalDateKey(new Date())) {
  return (timeline?.blocks ?? [])
    .filter((block) => block.dateKey === dateKey)
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} timeline
 * @param {string} dateKey
 * @param {number} nowMinutes
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function getCurrentTaskBlockFromTimeline(timeline, dateKey, nowMinutes) {
  const taskBlocks = getTodayBlocks(timeline, dateKey)
    .filter((block) =>
      block.type === ExecutionBlockType.TASK
      && block.startMinutes <= nowMinutes
      && block.endMinutes > nowMinutes
    );

  return taskBlocks[0] ?? null;
}

/**
 * Active commitment/recovery block containing now (including sleep).
 *
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} timeline
 * @param {string} dateKey
 * @param {number} nowMinutes
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function getCurrentProtectedBlockFromTimeline(timeline, dateKey, nowMinutes) {
  return getTodayBlocks(timeline, dateKey).find((block) =>
    (block.type === ExecutionBlockType.COMMITMENT
      || block.type === ExecutionBlockType.BREAK
      || block.type === ExecutionBlockType.BUFFER)
    && block.startMinutes <= nowMinutes
    && block.endMinutes > nowMinutes
  ) ?? null;
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} timeline
 * @param {string} dateKey
 * @param {number} nowMinutes
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function getNextTaskBlockFromTimeline(timeline, dateKey, nowMinutes) {
  const current = getCurrentTaskBlockFromTimeline(timeline, dateKey, nowMinutes);
  const threshold = current?.endMinutes ?? nowMinutes;

  const todayUpcoming = getTodayBlocks(timeline, dateKey)
    .filter((block) =>
      block.type === ExecutionBlockType.TASK
      && block.startMinutes >= threshold
      && block.id !== current?.id
    );

  if (todayUpcoming.length > 0) return todayUpcoming[0];

  const futureTaskBlocks = (timeline?.blocks ?? [])
    .filter((block) =>
      block.type === ExecutionBlockType.TASK
      && block.dateKey > dateKey
    )
    .sort((a, b) => {
      const dateCmp = a.dateKey.localeCompare(b.dateKey);
      if (dateCmp !== 0) return dateCmp;
      return a.startMinutes - b.startMinutes;
    });

  return futureTaskBlocks[0] ?? getTodayBlocks(timeline, dateKey)
    .find((block) => block.type === ExecutionBlockType.TASK && block.endMinutes > nowMinutes) ?? null;
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} timeline
 * @param {string} dateKey
 * @param {number} nowMinutes
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function getUpcomingBreakBlockFromTimeline(timeline, dateKey, nowMinutes) {
  const todayBreak = getTodayBlocks(timeline, dateKey).find((block) =>
    (block.type === ExecutionBlockType.BREAK || block.type === ExecutionBlockType.BUFFER)
    && block.startMinutes >= nowMinutes
  );
  if (todayBreak) return todayBreak;

  return (timeline?.blocks ?? [])
    .filter((block) =>
      (block.type === ExecutionBlockType.BREAK || block.type === ExecutionBlockType.BUFFER)
      && (block.dateKey > dateKey || (block.dateKey === dateKey && block.startMinutes >= nowMinutes))
    )
    .sort((a, b) => {
      const dateCmp = a.dateKey.localeCompare(b.dateKey);
      if (dateCmp !== 0) return dateCmp;
      return a.startMinutes - b.startMinutes;
    })[0] ?? null;
}

/**
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} timeline
 * @param {string} dateKey
 * @param {number} nowMinutes
 * @returns {import('../models/ExecutionBlock.ts').ExecutionBlock|null}
 */
export function getUpcomingCommitmentBlockFromTimeline(timeline, dateKey, nowMinutes) {
  const todayCommitment = getTodayBlocks(timeline, dateKey).find((block) =>
    block.type === ExecutionBlockType.COMMITMENT
    && block.startMinutes >= nowMinutes
  );
  if (todayCommitment) return todayCommitment;

  return (timeline?.blocks ?? [])
    .filter((block) =>
      block.type === ExecutionBlockType.COMMITMENT
      && block.dateKey > dateKey
    )
    .sort((a, b) => {
      const dateCmp = a.dateKey.localeCompare(b.dateKey);
      if (dateCmp !== 0) return dateCmp;
      return a.startMinutes - b.startMinutes;
    })[0] ?? null;
}

/**
 * @param {Object} params
 * @param {import('../models/ExecutionTimeline.ts').ExecutionTimeline|null|undefined} params.timeline
 * @param {string} [params.dateKey]
 * @param {number|null} [params.nowMinutes]
 * @returns {{
 *   dateKey: string,
 *   nowMinutes: number,
 *   currentBlock: import('../models/ExecutionBlock.ts').ExecutionBlock | null,
 *   nextBlock: import('../models/ExecutionBlock.ts').ExecutionBlock | null,
 *   upcomingBreak: import('../models/ExecutionBlock.ts').ExecutionBlock | null,
 *   upcomingCommitment: import('../models/ExecutionBlock.ts').ExecutionBlock | null,
 *   currentProtectedBlock: import('../models/ExecutionBlock.ts').ExecutionBlock | null,
 *   inSleepWindow: boolean,
 * }}
 */
export function deriveExecutionBlockAwareness({
  timeline,
  dateKey = toLocalDateKey(new Date()),
  nowMinutes = null,
}) {
  const now = nowMinutes ?? ((new Date().getHours() * 60) + new Date().getMinutes());
  const currentProtectedBlock = getCurrentProtectedBlockFromTimeline(timeline, dateKey, now);

  return {
    dateKey,
    nowMinutes: now,
    currentBlock: getCurrentTaskBlockFromTimeline(timeline, dateKey, now),
    nextBlock: getNextTaskBlockFromTimeline(timeline, dateKey, now),
    upcomingBreak: getUpcomingBreakBlockFromTimeline(timeline, dateKey, now),
    upcomingCommitment: getUpcomingCommitmentBlockFromTimeline(timeline, dateKey, now),
    currentProtectedBlock,
    inSleepWindow: isSleepBlock(currentProtectedBlock),
  };
}
