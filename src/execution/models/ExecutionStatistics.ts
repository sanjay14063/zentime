/**
 * Count of blocks grouped by {@link ExecutionBlockType}.
 */
export interface ExecutionBlockTypeCounts {
  TASK: number;
  COMMITMENT: number;
  BREAK: number;
  FOCUS: number;
  BUFFER: number;
}

/**
 * Aggregate metrics describing a finalized schedule or timeline.
 *
 * Computed after optimization for dashboards, weekly review, and capacity
 * planning. Purely descriptive — does not influence scheduling decisions.
 *
 * @example
 * ```ts
 * const stats: ExecutionStatistics = {
 *   totalBlocks: 42,
 *   totalScheduledMinutes: 960,
 *   weeklyScheduledMinutes: 960,
 *   backlogTaskCount: 3,
 *   scheduledTaskCount: 12,
 *   blockTypeCounts: { TASK: 12, COMMITMENT: 5, BREAK: 8, FOCUS: 0, BUFFER: 17 },
 *   averageBlockDurationMinutes: 45,
 *   utilizationRate: 0.89,
 * };
 * ```
 */
export interface ExecutionStatistics {
  /** Total number of blocks across the planning horizon. */
  totalBlocks: number;

  /** Sum of all block durations in minutes. */
  totalScheduledMinutes: number;

  /** Minutes scheduled within the current week window. */
  weeklyScheduledMinutes: number;

  /** Tasks deferred to backlog after post-passes. */
  backlogTaskCount: number;

  /** Distinct tasks with at least one TASK block placed. */
  scheduledTaskCount: number;

  /** Block counts broken down by type. */
  blockTypeCounts: ExecutionBlockTypeCounts;

  /** Mean block duration in minutes. */
  averageBlockDurationMinutes: number;

  /**
   * Ratio of scheduled minutes to weekly target (`0`–`1`, may exceed `1`
   * before backlog enforcement trims overflow).
   */
  utilizationRate: number;
}
