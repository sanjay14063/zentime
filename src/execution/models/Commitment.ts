import type { DateKey, MinutesSinceMidnight } from './common';

/**
 * Recurrence pattern for repeating commitments.
 * Mirrors timetable recurrence concepts without coupling to RRULE strings yet.
 */
export type CommitmentRecurrence = 'none' | 'daily' | 'weekly' | 'custom';

/**
 * An immovable or semi-movable calendar obligation that constrains scheduling.
 *
 * Commitments represent external anchors: classes, meetings, workouts, etc.
 * The engine treats `isHard === true` blocks as unavailable time when placing
 * flexible task blocks.
 *
 * @example
 * ```ts
 * const commitment: Commitment = {
 *   id: 'cmt_001',
 *   title: 'Team standup',
 *   dateKey: '2026-08-04',
 *   startMinutes: 600,
 *   endMinutes: 630,
 *   isHard: true,
 *   category: 'work',
 * };
 * ```
 */
export interface Commitment {
  /** Stable unique identifier. */
  id: string;

  /** Display title for timeline and calendar surfaces. */
  title: string;

  /** Calendar day this commitment occurs on. */
  dateKey: DateKey;

  /** Start time as minutes since local midnight. */
  startMinutes: MinutesSinceMidnight;

  /** End time as minutes since local midnight (exclusive). */
  endMinutes: MinutesSinceMidnight;

  /**
   * When `true`, the commitment cannot be moved or overlapped by flexible
   * blocks. When `false`, the engine may treat it as a soft preference.
   */
  isHard: boolean;

  /**
   * How the scheduler may treat this commitment when it collides with
   * calendar events or other work: `'fixed'`, `'preferred'`, or `'flexible'`.
   * Derived from `rigidityLevel` / source; calendar events are always `'fixed'`.
   */
  conflictPolicy?: 'fixed' | 'preferred' | 'flexible';

  /** Semantic category (e.g. `'school'`, `'workout'`, `'work'`). */
  category?: string;

  /** Recurrence pattern if this commitment repeats. */
  recurrence?: CommitmentRecurrence;

  /** Optional free-text description. */
  description?: string;

  /** Optional display color (hex). */
  color?: string;

  /**
   * Shared identifier for all segments of a commitment that crosses midnight.
   *
   * Overnight commitments are normalized into one segment per calendar day
   * (e.g. `23:00–24:00` + `00:00–08:00`) so that every consumer — scheduler,
   * free-time finder, renderer — can reason in single-day minute ranges.
   * `undefined` for same-day commitments.
   */
  overnightGroupId?: string;

  /** Zero-based index of this segment within its overnight group. */
  segmentIndex?: number;

  /** Total number of segments in this overnight group. */
  segmentTotal?: number;

  /** `true` when this segment runs to midnight and resumes the next day. */
  continuesNextDay?: boolean;

  /** `true` when this segment starts at midnight, continuing the previous day. */
  continuedFromPreviousDay?: boolean;
}
