import type { ExecutionBlock } from '../models/ExecutionBlock';
import type { MinutesSinceMidnight } from '../models/common';
import type { SchedulingConfig } from '../models/SchedulingConfig';

/** A run of task blocks with no meaningful gap between them. */
export interface DayShapeSession {
  startMinutes: MinutesSinceMidnight;
  endMinutes: MinutesSinceMidnight;
  /** Work minutes inside the session, excluding internal gaps. */
  minutes: number;
  blocks: ExecutionBlock[];
}

/** An unused stretch sitting between two runs of work. */
export interface DayShapeIdleGap {
  startMinutes: MinutesSinceMidnight;
  endMinutes: MinutesSinceMidnight;
  minutes: number;
  /** Minutes beyond the longest legitimate recovery — the part that is a hole. */
  excessMinutes: number;
  /** True when work booked on another day is short enough to fit here. */
  avoidable: boolean;
}

/**
 * Day-level scores on a 0–100 scale.
 *
 * `null` means the day cannot express an opinion — an empty day has neither good
 * nor bad continuity — and such days are skipped when aggregating rather than
 * counted as zero.
 */
export interface DayShapeScores {
  /** Productive minutes against the day's sustainable capacity. */
  density: number | null;
  /** Work consolidated into as few sessions as its length allows. */
  continuity: number | null;
  /** Distinct projects against the configured ideal spread. */
  variety: number | null;
  /** Gaps between sessions long enough, and marked, to be real recovery. */
  breakQuality: number | null;
  /** Recovery booked against what the day's focus load calls for. */
  recovery: number | null;
  /** Penalty: avoidable holes in the day. Higher is worse. */
  idle: number | null;
  /** Penalty: marooned tasks and work only at the day's edges. Higher is worse. */
  isolation: number | null;
  /** Penalty: project churn within and between sessions. Higher is worse. */
  contextSwitching: number | null;
  /** Penalty: planned past the day's sustainable capacity. Higher is worse. */
  overload: number | null;
  /**
   * Penalty: genuine unused capacity below the sustainable target when more
   * work on the plan could fit. Does not penalize trailing idle or recovery.
   */
  capacityUtilization: number | null;
}

/** Everything the optimizer knows about one day of a candidate schedule. */
export interface DayShape {
  dateKey: string;

  /** The day has enough free time for its shape to be worth judging. */
  scorable: boolean;
  hasWork: boolean;

  productiveMinutes: number;
  /** Working-hours minutes not held by commitments. */
  availableMinutes: number;
  /** Available minutes weighted by how good the user's windows are. */
  effectiveAvailableMinutes: number;
  commitmentMinutes: number;
  recoveryMinutes: number;

  idleMinutes: number;
  /** Unused time before the day's first task. */
  leadingIdleMinutes: number;
  /** Unused time after the day's last task — finishing early, not a fault. */
  trailingIdleMinutes: number;
  /** Unused time between runs of work. */
  interiorIdleMinutes: number;
  /** Interior idle that work on another day could have filled. */
  avoidableIdleMinutes: number;

  sustainableTargetMinutes: number;
  hardCeilingMinutes: number;
  /** Productive ÷ available, unweighted. */
  utilization: number;

  sessions: DayShapeSession[];
  sessionCount: number;
  deepSessions: number;
  taskCount: number;
  firstWorkStart: MinutesSinceMidnight | null;
  lastWorkEnd: MinutesSinceMidnight | null;

  idleGaps: DayShapeIdleGap[];
  largestIdleGapMinutes: number;
  /** Short sessions with a long empty stretch on both sides. */
  isolatedSessionCount: number;
  /** The day holds one short session and had room for more. */
  loneSmallDay: boolean;
  /** Work at both ends of the day with nothing in the middle. */
  edgeClustered: boolean;
  /** The hollow middle is a commitment, so the shape was not a choice. */
  edgeClusteringForced: boolean;
  /** Some task booked elsewhere would fit in this day's largest gap. */
  couldFitMoreWork: boolean;

  /** This day's own first session is movable and fits in leading idle time. */
  firstSessionCouldStartEarlier: boolean;

  themes: string[];
  projectIds: string[];
  projectCount: number;
  /** Weighted share of adjacent task pairs that change project. */
  contextSwitchRatio: number;
  expectedRecoveryMinutes: number;

  scores: DayShapeScores;
}

/** Day-level view of a whole candidate schedule. */
export interface ScheduleShape {
  config: SchedulingConfig;
  days: DayShape[];
  activeDays: number;
  scorableDays: number;
  productiveMinutes: number;
  availableMinutes: number;
  sustainableTargetMinutes: number;
  recoveryMinutes: number;
  /** Productive minutes against total sustainable capacity across the horizon. */
  density: number;
}
