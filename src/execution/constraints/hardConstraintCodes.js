/**
 * Hard schedule constraint violation codes.
 *
 * Hard constraints MUST NEVER be violated. The scheduler produces a valid
 * schedule; the optimizer may only accept candidates that remain valid.
 *
 * @module constraints/hardConstraintCodes
 */

/** @typedef {typeof HARD_CONSTRAINT_CODES[keyof typeof HARD_CONSTRAINT_CODES]} HardConstraintCode */

export const HARD_CONSTRAINT_CODES = {
  COMMITMENT_MODIFIED: 'hard.commitment_modified',
  COMMITMENT_MISSING: 'hard.commitment_missing',
  BLOCK_OVERLAP: 'hard.block_overlap',
  SCHEDULED_IN_PAST: 'hard.scheduled_in_past',
  OUTSIDE_WORKING_HOURS: 'hard.outside_working_hours',
  DAILY_MAX_EXCEEDED: 'hard.daily_max_exceeded',
  DEPENDENCY_ORDER: 'hard.dependency_order',
  TIME_WINDOW: 'hard.time_window',
  LOCKED_BLOCK_MOVED: 'hard.locked_block_moved',
};

/** Human-readable descriptions for debugging (internal). */
export const HARD_CONSTRAINT_LABELS = {
  [HARD_CONSTRAINT_CODES.COMMITMENT_MODIFIED]: 'Commitment block was moved or resized',
  [HARD_CONSTRAINT_CODES.COMMITMENT_MISSING]: 'Commitment block missing from schedule',
  [HARD_CONSTRAINT_CODES.BLOCK_OVERLAP]: 'Blocks overlap on the same day',
  [HARD_CONSTRAINT_CODES.SCHEDULED_IN_PAST]: 'Task scheduled in the past',
  [HARD_CONSTRAINT_CODES.OUTSIDE_WORKING_HOURS]: 'Block outside working hours',
  [HARD_CONSTRAINT_CODES.DAILY_MAX_EXCEEDED]: 'Daily maximum work minutes exceeded',
  [HARD_CONSTRAINT_CODES.DEPENDENCY_ORDER]: 'Task scheduled before its dependency',
  [HARD_CONSTRAINT_CODES.TIME_WINDOW]: 'Task outside earliestStart / latestFinish window',
  [HARD_CONSTRAINT_CODES.LOCKED_BLOCK_MOVED]: 'Locked block was repositioned',
};
