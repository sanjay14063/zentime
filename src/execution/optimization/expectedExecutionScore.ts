import type { ExecutionContext } from '../models/ExecutionContext';
import type { ExecutionTimeline } from '../models/ExecutionTimeline';
import type { ScheduleShape } from './dayShape';

/** Task metadata entry used by EES (from buildTaskContext). */
export interface EESTaskContextEntry {
  id: string;
  title: string;
  priority: number;
  estimatedMinutes: number;
  projectId: string | null;
  energy: 'low' | 'medium' | 'high';
  cognitiveLoad: number;
  tags: string[];
  dependsOn: string[];
  unblockValue: number;
  dueDate?: string | null;
}

/**
 * Expected Execution Score (EES) — internal optimizer objective only.
 *
 * NOT exposed in user-facing UI.
 *
 * EES ranks whole candidate schedules by the **days** they produce. Most
 * components are day-level measurements aggregated across the horizon (see
 * {@link ./dayShape.ts}) rather than averages over individual placements, because
 * the same set of well-placed tasks can still add up to a day nobody would want
 * to live: work either side of a four-hour hole, a single task marooned on a
 * Wednesday, everything crammed against the edges of the day.
 *
 * @see EES_WEIGHTS for documented component weights
 */

/** Documented EES component weights (rewards sum to 0.95; penalties up to 0.20). */
export const EES_WEIGHTS = {
  /** Productive minutes against each day's sustainable capacity. */
  executionDensity: 0.20,
  /** Meaningful work, priority completion, chain progress, done earlier. */
  workValue: 0.15,
  /** Deadline-bearing work placed with runway before it is due. */
  deadlineProgress: 0.15,
  /** Work consolidated into coherent sessions instead of scattered. */
  sessionContinuity: 0.11,
  /** Recovery booked against what each day's focus load calls for. */
  recovery: 0.09,
  /** Achievable day starters, small unblockers, low activation energy. */
  momentum: 0.07,
  /** Gaps between sessions long enough, and marked, to be real breaks. */
  breakQuality: 0.06,
  /** Task energy matched to slot quality (peak hours for deep work). */
  energyAlignment: 0.05,
  /** Unblocking future work; valid dependency order. */
  dependency: 0.04,
  /** Placements likely to be followed — realistic duration, windows, load. */
  scheduleConfidence: 0.03,

  /** Penalty budget (subtracted from reward subtotal). */
  penalties: {
    /** Avoidable holes in a day; work starting hours late. */
    idleFragmentation: 0.05,
    /**
     * Genuine unused capacity below the sustainable target when movable work
     * exists on the plan. Does not penalize recovery or trailing idle.
     */
    capacityUnderutilization: 0.04,
    /** Marooned single tasks; work only at the day's edges. */
    isolation: 0.03,
    /** Project churn within and between sessions. */
    contextSwitching: 0.03,
    /** Planned past a day's sustainable capacity. */
    overload: 0.03,
    /** Overloaded versus empty days across the horizon. */
    imbalance: 0.01,
    /** Deep work in low-quality windows; admin wasting peak time. */
    energyMisalignment: 0.01,
  },
} as const;

export type EESComponentKind = 'reward' | 'penalty';

/** Single component contribution toward EES.totalScore. */
export interface EESBreakdownComponent {
  key: string;
  label: string;
  kind: EESComponentKind;
  /** Documented weight for this component. */
  weight: number;
  /** Raw quality signal on a 0–100 scale (penalties: higher = worse violation). */
  rawScore: number;
  /** Signed contribution: positive for rewards, negative for penalties. */
  contribution: number;
}

/** Full EES result for a candidate schedule. */
export interface ExpectedExecutionScoreResult {
  /** Normalized objective on 0–100. Higher = better schedule. */
  totalScore: number;
  breakdown: EESBreakdownComponent[];
  rewardSubtotal: number;
  penaltyTotal: number;
  /** Day-level measurements the components were derived from. */
  shape: ScheduleShape;
}

/** Context passed to {@link computeExpectedExecutionScore}. */
export interface EESContext {
  /** Task metadata map from {@link buildTaskContext}. */
  taskContext?: Map<string, EESTaskContextEntry>;
  /** Optional full execution context (peak hours, current date). */
  executionContext?: ExecutionContext;
  /** Plan start date for relative deadline scoring. */
  planFromDate?: string;
  /** Today for completion-probability heuristics. */
  currentDate?: string;
}

export type EESSchedule = ExecutionTimeline;

/** Implemented in {@link ./expectedExecutionScore.js}. */
export type { ExpectedExecutionScoreResult as EESResult };
