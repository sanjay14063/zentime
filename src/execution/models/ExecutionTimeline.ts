import type { DateKey } from './common';
import type { ExecutionBlock } from './ExecutionBlock';

/**
 * Blocks and summary metrics for a single calendar day within a timeline.
 */
export interface ExecutionTimelineDay {
  /** Calendar day key (`YYYY-MM-DD`). */
  dateKey: DateKey;

  /** Blocks occurring on this day, sorted by `startMinutes` ascending. */
  blocks: ExecutionBlock[];

  /** Sum of `(endMinutes - startMinutes)` across all blocks on this day. */
  totalScheduledMinutes: number;

  /** Whether this day is "today" relative to the scheduling `asOf` timestamp. */
  isToday?: boolean;
}

/**
 * The materialized output of the execution pipeline — a multi-day schedule
 * ready for adapters to transform into UI view models.
 *
 * Contains both a day-indexed view (`days`) and a flat block list (`blocks`)
 * for consumers that prefer either shape.
 *
 * @example
 * ```ts
 * const timeline: ExecutionTimeline = {
 *   planFromDate: '2026-08-04',
 *   horizonDays: 7,
 *   generatedAt: new Date().toISOString(),
 *   days: [],
 *   blocks: [],
 * };
 * ```
 */
export interface ExecutionTimeline {
  /** First day of the planning horizon. */
  planFromDate: DateKey;

  /** Number of calendar days covered (typically 7 for weekly planning). */
  horizonDays: number;

  /** ISO-8601 timestamp when this timeline was generated. */
  generatedAt: string;

  /** Per-day breakdown with summary metrics. */
  days: ExecutionTimelineDay[];

  /** Flat, chronologically ordered list of all blocks in the horizon. */
  blocks: ExecutionBlock[];
}
