import type { ExecutionExplanation } from './ExecutionExplanation';
import type { TaskPriorityScore } from './TaskPriorityScore';

import type { DurationConfidence, DurationSourceType } from './DurationMeta';

/** @deprecated Use DurationSourceType */
export type LegacyDurationSource = 'user' | 'missing';

/** Duration provenance for explanations and debug output. */
export type DurationSource = DurationSourceType | LegacyDurationSource;

/**
 * Scheduling outcome for a task.
 */
export type TaskScheduleStatus =
  | 'scheduled'
  | 'unscheduled'
  | 'blocked'
  | 'deferred';

/**
 * A single factor that influenced placement.
 */
export interface SchedulingFactor {
  code: string;
  message: string;
}

/**
 * Rich debug view for a scheduled task — derived from the final timeline.
 */
export interface TaskScheduleDebug {
  finalScore: {
    priority: number | null;
    priorityConfidence: number | null;
    timelineExecutionScore: number | null;
    placementScore: number;
    slotQuality: number | null;
  };
  session: {
    kind: string | null;
    label: string | null;
    startMinutes: number;
    endMinutes: number;
    startLabel: string;
    endLabel: string;
    positionInSession: number | null;
    taskCount: number;
    peers: string[];
    recoveryAfter: { kind: string; minutes: number } | null;
  };
  whyDay: string[];
  whyTime: string[];
  alternatives: Array<{
    dateKey: string;
    startMinutes: number;
    endMinutes: number;
    startLabel: string;
    endLabel: string;
    score: number;
    chosen: boolean;
    rejectReason?: string;
    breakdown: Record<string, number>;
  }>;
  rejected: Array<{ label: string; score: number; reason: string }>;
  optimizer: {
    changed: boolean;
    baseline: {
      dateKey: string;
      startMinutes: number;
      endMinutes: number;
      startLabel: string;
    } | null;
    final: {
      dateKey: string;
      startMinutes: number;
      endMinutes: number;
      startLabel: string;
    };
    adjustments: string[];
    globalPasses: string[];
  };
  recoveryConstraints: string[];
  confidence: number;
  duration: {
    minutes: number;
    source: DurationSourceType;
    sourceLabel: string;
    confidence: DurationConfidence;
    confidenceLabel: string;
  };
}

/**
 * Debug view for an unscheduled task — candidate windows and rejection analysis.
 */
export interface TaskUnscheduledDebug {
  durationMinutes: number;
  energy: string;
  summary: string;
  candidates: Array<{
    dateKey: string;
    windowStartMinutes: number;
    windowEndMinutes: number;
    windowStartLabel: string;
    windowEndLabel: string;
    windowMinutes: number;
    feasible: boolean;
    rejectionType?: 'HARD' | 'SOFT' | 'RECOVERY';
    reason?: string;
    penalty?: number;
    score?: number;
    sessionKind?: string;
    checks: Array<{ label: string; passed: boolean; detail?: string }>;
  }>;
  bestFeasible: {
    dateKey: string;
    windowStartMinutes: number;
    windowEndMinutes: number;
    windowStartLabel: string;
    windowEndLabel: string;
    windowMinutes: number;
    feasible: boolean;
    label: string;
    score?: number;
    sessionKind?: string;
    reason?: string;
    checks?: Array<{ label: string; passed: boolean; detail?: string }>;
  } | null;
  primaryReason: {
    type: 'HARD' | 'SOFT' | 'RECOVERY';
    code: string;
    message: string;
  };
}

/**
 * Full explainability record for one task's scheduling outcome.
 */
export interface TaskScheduleExplanation {
  taskId: string;
  blockId?: string;
  title: string;
  status: TaskScheduleStatus;
  /** Short bullet reasons shown in UI ("Scheduled because:"). */
  schedulingReasons: string[];
  /** Stable codes for tooling/i18n. */
  schedulingReasonCodes: string[];
  /** One-line human summary for legacy `why` fields. */
  summary: string;
  scoreBreakdown?: TaskPriorityScore;
  confidence: number;
  blockedReason?: string;
  durationSource: DurationSource;
  durationConfidence: DurationConfidence;
  durationMinutes: number;
  /** Final placement on the optimized timeline. */
  placement?: {
    dateKey: string;
    startMinutes: number;
    endMinutes: number;
    windowMinutes: number;
    windowStartMinutes?: number;
    windowEndMinutes?: number;
    segmentIndex?: number;
    segmentTotal?: number;
    slotQuality?: number;
    previousBlock?: { id: string; type: string; title: string | null; startMinutes: number; endMinutes: number } | null;
    nextBlock?: { id: string; type: string; title: string | null; startMinutes: number; endMinutes: number } | null;
    factors: SchedulingFactor[];
  };
  /** DEV-oriented structured debug derived from the final optimized timeline. */
  debug?: TaskScheduleDebug;
  /** DEV-oriented diagnostics when a task could not be placed. */
  unscheduledDebug?: TaskUnscheduledDebug;
  explanations: ExecutionExplanation[];
}
