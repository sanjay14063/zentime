import type { DateKey, MinutesSinceMidnight } from './common';

/**
 * Discriminator for block kinds on the execution timeline.
 *
 * - `TASK` — scheduled work block linked to a task.
 * - `COMMITMENT` — external fixed obligation mirrored onto the timeline.
 * - `BREAK` — rest period (Pomodoro short/long break or recovery).
 * - `FOCUS` — active focus session (may overlap a TASK block during execution).
 * - `BUFFER` — transition gap between blocks for context switching recovery.
 */
export const ExecutionBlockType = {
  TASK: 'TASK',
  COMMITMENT: 'COMMITMENT',
  BREAK: 'BREAK',
  FOCUS: 'FOCUS',
  BUFFER: 'BUFFER',
} as const;

/** Union of all valid {@link ExecutionBlockType} string values. */
export type ExecutionBlockType =
  (typeof ExecutionBlockType)[keyof typeof ExecutionBlockType];

/** Fields shared by every block regardless of type. */
export interface ExecutionBlockBase {
  /** Unique block identifier (UUID or deterministic hash). */
  id: string;

  /** Block kind — determines which type-specific fields are present. */
  type: ExecutionBlockType;

  /** Calendar day this block occupies. */
  dateKey: DateKey;

  /** Start time as minutes since local midnight. */
  startMinutes: MinutesSinceMidnight;

  /** End time as minutes since local midnight (exclusive). */
  endMinutes: MinutesSinceMidnight;

  /** Optional display title (derived from task/commitment if omitted). */
  title?: string;

  /**
   * When `true`, the block cannot be moved by optimization passes.
   * Hard commitments and user-pinned blocks set this flag.
   */
  isLocked?: boolean;

  /**
   * Provenance hint: strategy or subsystem that created the block
   * (e.g. `'balanced'`, `'adapter.legacy'`, `'postpass.buffer'`).
   */
  source?: string;
}

/** Scheduled work time allocated to a specific task. */
export interface TaskExecutionBlock extends ExecutionBlockBase {
  type: typeof ExecutionBlockType.TASK;
  /** Task being scheduled. Required for TASK blocks. */
  taskId: string;
  /** Denormalized project for batching / coloring without task lookup. */
  projectId?: string | null;

  /**
   * Work session this block belongs to. Tasks sharing a `sessionId` were
   * deliberately batched together — see {@link WorkSession}.
   */
  sessionId?: string;

  /** Config key of the session's kind (e.g. `'deep'`, `'admin'`). */
  sessionKind?: string;

  /** Position of this block within its session, counting from 1. */
  positionInSession?: number;

  /** Total task blocks in this session. */
  sessionTaskCount?: number;
}

/** Commitment mirrored as a timeline block. */
export interface CommitmentExecutionBlock extends ExecutionBlockBase {
  type: typeof ExecutionBlockType.COMMITMENT;
  /** Source commitment identifier. */
  commitmentId: string;

  /**
   * Shared identifier when the commitment crosses midnight and was split into
   * one block per calendar day. `undefined` for same-day commitments.
   */
  overnightGroupId?: string;

  /** Zero-based index of this block within its overnight group. */
  segmentIndex?: number;

  /** Total number of blocks in this overnight group. */
  segmentTotal?: number;

  /** `true` when this block runs to midnight and resumes the next day. */
  continuesNextDay?: boolean;

  /** `true` when this block starts at midnight, continuing the previous day. */
  continuedFromPreviousDay?: boolean;
}

/** Rest or recovery period between work blocks. */
export interface BreakExecutionBlock extends ExecutionBlockBase {
  type: typeof ExecutionBlockType.BREAK;
  /** `'short'` | `'long'` — Pomodoro break classification when applicable. */
  breakKind?: 'short' | 'long';

  /**
   * Why this recovery exists: a micro break between sessions, a medium reset
   * after repeated deep sessions, a long reset on a heavy day, lunch, or
   * intentional free time longer than a recovery band.
   */
  recoveryKind?: 'micro' | 'medium' | 'long' | 'lunch' | 'free';

  /** Session this recovery follows, when it was booked by the session planner. */
  afterSessionId?: string;
}

/** Active focus session (runtime execution, often Pomodoro-driven). */
export interface FocusExecutionBlock extends ExecutionBlockBase {
  type: typeof ExecutionBlockType.FOCUS;
  /** Task being focused on, if any. */
  taskId?: string | null;
  /** Linked Pomodoro session identifier when applicable. */
  pomodoroSessionId?: string | null;
}

/** Intentional gap inserted for context-switch recovery. */
export interface BufferExecutionBlock extends ExecutionBlockBase {
  type: typeof ExecutionBlockType.BUFFER;
  /** ID of the block this buffer immediately follows. */
  followsBlockId?: string | null;
}

/**
 * A single time allocation on the execution timeline.
 *
 * Modelled as a discriminated union on {@link ExecutionBlockType} so consumers
 * can narrow type-specific fields safely.
 *
 * @example
 * ```ts
 * const block: ExecutionBlock = {
 *   id: 'blk_001',
 *   type: ExecutionBlockType.TASK,
 *   dateKey: '2026-08-04',
 *   startMinutes: 540,
 *   endMinutes: 630,
 *   taskId: 'task_abc',
 * };
 * ```
 */
export type ExecutionBlock =
  | TaskExecutionBlock
  | CommitmentExecutionBlock
  | BreakExecutionBlock
  | FocusExecutionBlock
  | BufferExecutionBlock;
