import type { DateKey, MinutesSinceMidnight } from './common';

/** Cognitive demand tier of a task or session. */
export type EnergyLevel = 'low' | 'medium' | 'high';

/**
 * Which kind of work a session holds.
 *
 * Names are config keys (`config.session.kinds`), so a deployment may define
 * additional kinds without changing this type's meaning.
 */
export type SessionKindName = string;

/** Recovery classification emitted between sessions. */
export type RecoveryKind = 'micro' | 'medium' | 'long' | 'lunch' | 'free';

/** One task allocation inside a session. */
export interface SessionTaskAllocation {
  taskId: string;

  /** Block id assigned to this allocation on the timeline. */
  blockId: string;

  startMinutes: MinutesSinceMidnight;
  endMinutes: MinutesSinceMidnight;

  /** Zero-based index of the task's segment when a task spans sessions. */
  segmentIndex: number;

  /** Total segments the task was split into. */
  segmentTotal: number;

  energy: EnergyLevel;

  projectId?: string | null;
}

/**
 * A contiguous block of work time filled with compatible tasks.
 *
 * The scheduler plans in sessions rather than placing tasks one at a time: it
 * opens a session sized for the window, fills it with tasks that belong
 * together, then books recovery before opening the next one. This is what makes
 * a day read as alternating work and rest instead of scattered task blocks.
 */
export interface WorkSession {
  id: string;

  dateKey: DateKey;

  /** Config key of the kind this session was opened as. */
  kind: SessionKindName;

  /** Display name from the kind's config (e.g. `'Deep work'`). */
  label: string;

  /** Start of the first task in the session. */
  startMinutes: MinutesSinceMidnight;

  /** End of the last task in the session. */
  endMinutes: MinutesSinceMidnight;

  /** Dominant energy of the tasks inside, used to size recovery. */
  energy: EnergyLevel;

  /** Tasks batched into this session, in execution order. */
  tasks: SessionTaskAllocation[];

  /** Free window this session was carved from. */
  window: { startMinutes: MinutesSinceMidnight; endMinutes: MinutesSinceMidnight };

  /** Zero-based index of the session within its day. */
  indexInDay: number;

  /** Slot quality (0–100) of the time the session occupies. */
  slotQuality: number;

  /** Recovery booked immediately after this session, when any. */
  recovery?: { kind: RecoveryKind; startMinutes: MinutesSinceMidnight; endMinutes: MinutesSinceMidnight } | null;

  /**
   * `true` when energy compatibility was relaxed to place leftover work.
   * Surfaced in explanations so the user understands a less ideal grouping.
   */
  relaxed?: boolean;
}
