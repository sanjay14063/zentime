/**
 * Shared primitive types used across execution domain models.
 *
 * These aliases document intent and constrain valid value ranges at the
 * type level. Runtime validation lives in `validation/`.
 */

/** Local calendar date in `YYYY-MM-DD` form (user timezone). */
export type DateKey = string;

/**
 * Minutes elapsed since local midnight.
 * Valid scheduling range: `0` (00:00) through `1440` (24:00, exclusive end).
 */
export type MinutesSinceMidnight = number;

/** Cognitive / energy demand level for a task or time window. */
export type EnergyLevel = 'low' | 'medium' | 'high';

/**
 * Lifecycle state of a task within the execution engine.
 * Distinct from UI-only states — this reflects schedulability.
 */
export type ExecutionTaskStatus =
  | 'pending'
  | 'scheduled'
  | 'active'
  | 'completed'
  | 'skipped'
  | 'deferred';

/**
 * A half-open minute range on a single calendar day.
 * `endMinutes` must be greater than `startMinutes`.
 */
export interface TimeRange {
  startMinutes: MinutesSinceMidnight;
  endMinutes: MinutesSinceMidnight;
}
