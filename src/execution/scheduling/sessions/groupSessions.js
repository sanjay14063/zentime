/**
 * Read work sessions back off a timeline.
 *
 * The planner stamps `sessionId` on every task block it books, but optimization
 * may move blocks afterwards. Anything that reasons about how a day is grouped —
 * the optimizer scoring day shape, explanations describing what the user sees —
 * must therefore re-derive sessions from block positions rather than trusting
 * the stamp. Both do it through this module so they always agree.
 *
 * @module scheduling/sessions/groupSessions
 */

/** @typedef {import('../../models/ExecutionBlock.ts').ExecutionBlock} ExecutionBlock */

/**
 * @typedef {Object} DerivedSession
 * @property {ExecutionBlock[]} blocks Task blocks in start order
 * @property {number} startMinutes
 * @property {number} endMinutes
 */

/**
 * Group task blocks into runs with no meaningful gap between them.
 *
 * @param {ExecutionBlock[]} dayTaskBlocks Sorted by start time
 * @param {number} maxGapMinutes Largest gap still considered "same session"
 * @returns {DerivedSession[]}
 */
export function groupBlocksIntoSessions(dayTaskBlocks, maxGapMinutes) {
  /** @type {DerivedSession[]} */
  const sessions = [];

  for (const block of dayTaskBlocks) {
    const current = sessions[sessions.length - 1];
    if (current && block.startMinutes - current.endMinutes <= maxGapMinutes) {
      current.blocks.push(block);
      current.endMinutes = Math.max(current.endMinutes, block.endMinutes);
      continue;
    }
    sessions.push({
      blocks: [block],
      startMinutes: block.startMinutes,
      endMinutes: block.endMinutes,
    });
  }

  return sessions;
}

/**
 * Minutes of actual work in a session, excluding any gaps inside it.
 *
 * @param {DerivedSession} session
 * @returns {number}
 */
export function sessionWorkMinutes(session) {
  return session.blocks.reduce((sum, b) => sum + (b.endMinutes - b.startMinutes), 0);
}

/**
 * Largest gap that still reads as "one session" under a given policy.
 *
 * Tasks batched into a session run back to back, so anything the engine would
 * bother emitting as recovery ends the session.
 *
 * @param {import('../../models/SchedulingConfig.ts').SchedulingConfig} config
 * @returns {number}
 */
export function sessionGapMinutes(config) {
  return Math.max(0, config.recovery.minEmittedMinutes - 1);
}
