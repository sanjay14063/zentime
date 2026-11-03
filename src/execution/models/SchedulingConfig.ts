import type { MinutesSinceMidnight } from './common';
import type { EnergyLevel, RecoveryKind, SessionKindName } from './WorkSession';

/**
 * Shape of one session kind.
 *
 * A session is opened for a window, filled with compatible tasks, and closed
 * once it reaches `targetMinutes` — so these bounds describe how much continuous
 * work the scheduler is willing to book at once, not a fixed block size.
 */
export interface SessionKindConfig {
  /** Smallest amount of filled work that justifies opening this kind. */
  minMinutes: number;

  /** Preferred amount of work to fill in before closing the session. */
  targetMinutes: number;

  /** Never book more continuous work than this. */
  maxMinutes: number;

  /** Task energies allowed in this kind, most preferred first. */
  energies: EnergyLevel[];

  /** Cap on distinct tasks batched into one session. */
  maxTasks: number;

  /** Skip this kind in windows whose slot quality is below this (0–100). */
  minSlotQuality: number;

  /** Human-readable name used in titles and explanations. */
  label: string;
}

/** Length band for a recovery period. */
export interface RecoveryBandConfig {
  minMinutes: number;
  maxMinutes: number;
}

export interface RecoveryConfig {
  /** Short detachment break after a normal session. */
  micro: RecoveryBandConfig;

  /** Longer reset once cognitive fatigue accumulates. */
  medium: RecoveryBandConfig & {
    /** Deep sessions completed before a medium recovery is required. */
    afterDeepSessions: number;
  };

  /** Final reset for very long days. */
  long: RecoveryBandConfig & {
    /** Focus minutes accumulated before a long recovery is required. */
    afterFocusMinutes: number;
  };

  /** A session at least this long earns an explicit recovery block. */
  breakAfterSessionMinutes?: number;

  /** Shorter back-to-back sessions earn a break once focus since the last one reaches this. */
  breakAfterFocusMinutes?: number;

  /** Separation after a session that has not earned a break. */
  shortTransitionMinutes?: number;

  /** Gap between tasks batched inside one session (0 = back to back). */
  withinSessionMinutes: number;

  /** Do not emit a recovery block shorter than this. */
  minEmittedMinutes: number;

  /** Recovery is only booked when at least this much work can follow it. */
  requireFollowingWorkMinutes: number;

  /**
   * Title for an interior stretch longer than a recovery band that the
   * scheduler deliberately left open.
   */
  freeTimeTitle?: string;
}

export interface LunchConfig {
  enabled: boolean;

  /** Band the break may fall inside. */
  earliestMinutes: MinutesSinceMidnight;
  latestMinutes: MinutesSinceMidnight;

  targetMinutes: number;
  minMinutes: number;

  /** Only reserve when the window leaves at least this much room for work. */
  minSurroundingWorkMinutes: number;

  title: string;
}

export interface FillConfig {
  /** Shortest block the scheduler will emit for a task. */
  minTaskMinutes: number;

  /**
   * Grid durations are rounded onto. Must divide the session lengths in use — a
   * 25-minute session kind needs a 5-minute grid, since a 25-minute task snapped
   * onto a 15-minute grid becomes 30 and would never fit.
   */
  granularityMinutes: number;

  /** Prefer batching tasks from the project already in the session. */
  batchSameProject: boolean;

  /** Allow a final pass that ignores energy compatibility. */
  allowEnergyRelaxation: boolean;
}

export interface UtilizationConfig {
  /** Soft planning target as a fraction of a day's sustainable capacity. */
  plannedTarget: number;

  /** Absolute ceiling before burnout risk. */
  plannedMax: number;

  /** Leftover fragment longer than this but shorter than deep reads as waste. */
  maxFragmentMinutes: number;
}

/** Daily Capacity Model configuration. */
export interface CapacityConfig {
  /** Deep-work share of target workload by day type. */
  deepWorkShare: {
    heavy: number;
    normal: number;
    weekend: number;
    monday: number;
    holiday: number;
  };

  /** Maximum deep sessions worth planning per day. */
  maxDeepSessions: number;

  /** Meaningful remaining minutes before backfill continues past target. */
  meaningfulRemainingMinutes: number;

  /** Recovery time cannot exceed this fraction of available minutes. */
  maxRecoveryRatio: number;
}

/**
 * Shape preferences the optimizer scores whole days against.
 *
 * None of these are feasibility rules: a day that breaks them is still valid,
 * it just loses points when a better-shaped day was reachable.
 */
export interface DayShapeConfig {
  /**
   * An unused stretch at least this long reads as a hole in the day rather than
   * recovery, and is penalised when other work could have filled it.
   */
  maxIdleGapMinutes: number;

  /**
   * Work shorter than this, stranded between long idle stretches, reads as an
   * isolated task rather than a session.
   */
  isolatedSessionMinutes: number;

  /**
   * Fraction of the working span at each end treated as a day edge. Work that
   * sits only in these bands, with a hollow middle, is penalised.
   */
  edgeBandRatio: number;

  /** Distinct projects a day is expected to touch. */
  projectVariety: { min: number; max: number };

  /** Interior gap threshold for unused-capacity warnings. */
  interiorGapWarnMinutes?: number;

  /** Debug report threshold for unused windows. */
  unusedWindowReportMinutes?: number;
}

/**
 * Full resolved scheduling policy.
 *
 * Produced by `resolveSchedulingConfig()`, which deep-merges user overrides onto
 * defaults and clamps each kind so `min ≤ target ≤ max` holds. Every field is
 * populated, so consumers never need to default.
 */
export interface SchedulingConfig {
  session: {
    /** A session shorter than this is not worth creating. */
    minMinutes: number;

    /** Kinds are tried in this order; the first that can be filled wins. */
    order: SessionKindName[];

    /**
     * How a session chooses its start inside a window. Every feasible grid
     * position is scored — not just window edges.
     */
    startSelection: {
      seekPeakWindows: boolean;

      /** Session quality: energy fit versus raw slot quality (0–1). */
      qualityWeight: number;

      /** Reward using available time without leaving large holes. */
      densityWeight: number;

      /** Reward fragments large enough for follow-on sessions. */
      flexibilityWeight: number;

      /** Penalise placements that create long idle stretches. */
      gapPenaltyWeight: number;

      /** @deprecated Use qualityWeight. */
      energyFitWeight: number;

      /** Points the day's first session loses per hour after the earliest feasible start. */
      delayPenaltyPerHour: number;

      /** Ceiling on the first-session delay penalty. */
      maxDelayPenalty?: number;
    };

    kinds: Record<SessionKindName, SessionKindConfig>;
  };

  recovery: RecoveryConfig;
  lunch: LunchConfig;
  fill: FillConfig;
  utilization: UtilizationConfig;
  capacity: CapacityConfig;
  day: DayShapeConfig;

  /** Light day-to-day start variety so every day is not identical. */
  dayStartOffsets: number[];

  /** Active execution intensity profile — soft preference multipliers. */
  executionIntensity?: {
    level: 'BEAST' | 'PRODUCTIVE' | 'LAX';
    label: string;
    description: string;
    utilizationPreference: number;
    recoveryPreference: number;
    maxDailyWorkPreference: number;
    maxConsecutiveFocusPreference: number;
    transitionPreference: number;
    whitespacePreference: number;
    workloadConservatism: number;
    contextSwitchPenalty: number;
    futureCapacityPreference: number;
  };
}

/** Result of choosing recovery after a session. */
export interface ResolvedRecovery {
  minutes: number;
  kind: Exclude<RecoveryKind, 'lunch' | 'free'>;
}
