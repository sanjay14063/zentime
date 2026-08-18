import type { DateKey, MinutesSinceMidnight, TimeRange } from './common';
import type { Commitment } from './Commitment';
import type { ExecutionBlock } from './ExecutionBlock';
import type { ExecutionPreferences } from './ExecutionPreferences';
import type { ExecutionProject } from './ExecutionProject';
import type { ExecutionSettings } from './ExecutionSettings';
import type { ExecutionTask } from './ExecutionTask';
import type { ExecutionValidationResult } from './ExecutionValidation';
import type { SchedulingConfig } from './SchedulingConfig';

/**
 * User and system constraints that bound what the scheduler may produce.
 */
export interface ExecutionConstraints {
  /** Weekly scheduling target in minutes (default ~1080 = 18 h). */
  weeklyTargetMinutes: number;

  /** Optional per-day ceiling. `undefined` means no explicit daily cap. */
  dailyMaxMinutes?: number;

  /** Minimum gap inserted between adjacent flexible blocks. */
  bufferMinutes: number;

  /** Default available working window each day. */
  workingHours: TimeRange;

  /** Peak energy windows as time strings (e.g. `['09:00-12:00']`). */
  peakHourRanges: string[];

  /** When `true`, prefer retaining blocks listed in `stableBlocks`. */
  preserveStableBlocks: boolean;
}

/**
 * Complete input context for a scheduling run.
 *
 * Passed to the engine orchestrator after adapters normalize external data.
 * Every field required for a deterministic scheduling pass should live here.
 *
 * @example
 * ```ts
 * const context: ExecutionContext = {
 *   tasks: [],
 *   commitments: [],
 *   constraints: {
 *     weeklyTargetMinutes: 1080,
 *     bufferMinutes: 10,
 *     workingHours: { startMinutes: 480, endMinutes: 1200 },
 *     peakHourRanges: ['09:00-12:00'],
 *     preserveStableBlocks: true,
 *   },
 *   planFromDate: '2026-08-04',
 *   stableBlocks: [],
 *   asOf: new Date().toISOString(),
 * };
 * ```
 */
export interface ExecutionContext {
  /** Tasks eligible for scheduling in this run. */
  tasks: ExecutionTask[];

  /** External commitments that constrain available time. */
  commitments: Commitment[];

  /** Scheduling bounds and user preferences. */
  constraints: ExecutionConstraints;

  /**
   * Resolved session, recovery, and lunch policy for this run.
   *
   * Always fully populated by `resolveSchedulingConfig()`, so consumers can read
   * nested fields without defaulting. See `config/schedulingConfig.js`.
   */
  schedulingConfig: SchedulingConfig;

  /** First day of the planning horizon (`YYYY-MM-DD`). */
  planFromDate: DateKey;

  /**
   * Blocks from a prior run that should be preserved when
   * `constraints.preserveStableBlocks` is enabled.
   */
  stableBlocks: ExecutionBlock[];

  /**
   * Reference timestamp for "now" during scheduling (ISO-8601).
   * Used for due-date urgency and today-centric post-passes.
   */
  asOf: string;

  /** IANA timezone identifier when known (e.g. `'America/New_York'`). */
  timezone?: string;

  /** Project groupings referenced by tasks. */
  projects: ExecutionProject[];

  /** Locale and energy preferences at input time. */
  preferences: ExecutionPreferences;

  /** Raw user scheduling settings at input time. */
  settings: ExecutionSettings;

  /** Local calendar date derived from `asOf` in `timezone`. */
  currentDate: DateKey;

  /** Minutes since local midnight derived from `asOf` in `timezone`. */
  currentTimeMinutes: MinutesSinceMidnight;

  /** Clock instant at scheduling time. */
  currentDateTime?: PlanningInstant;

  /** Earliest instant new task blocks may begin. */
  planningStart?: PlanningInstant;

  /** Last schedulable instant in the horizon. */
  planningEnd?: PlanningInstant;

  /** Horizon length in days (default 7). */
  horizonDays?: number;

  /** Runtime diagnostics for temporal trimming/rescheduling. */
  planningDiagnostics?: PlanningDiagnostics;

  /**
   * Per-day execution windows derived from sleep commitments.
   * Omitted when no sleep anchor exists.
   */
  executionWindowsByDay?: Map<DateKey, import('./ExecutionWindow.ts').ExecutionWindow>;

  /**
   * Populated after validation runs. Omitted when context is first built.
   */
  validation?: ExecutionValidationResult;
}

/** Local date + minutes pair used for planning horizon bounds. */
export interface PlanningInstant {
  dateKey: DateKey;
  minutes: MinutesSinceMidnight;
}

/** Diagnostics emitted by temporal planning passes. */
export interface PlanningDiagnostics {
  pastFreeTimeRemovedMinutes: number;
  trimmedFreeSlots: Array<{
    dateKey: DateKey;
    beforeStart: MinutesSinceMidnight;
    beforeEnd: MinutesSinceMidnight;
    afterStart: MinutesSinceMidnight;
    afterEnd: MinutesSinceMidnight;
  }>;
  rescheduledPastTasks: number;
}
