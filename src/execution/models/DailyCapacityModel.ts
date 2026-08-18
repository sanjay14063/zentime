import type { DateKey } from './common';

/**
 * Daily Capacity Model — the scheduler's view of how much sustainable work
 * belongs on a day.
 *
 * The objective is not to maximize occupied calendar time but to maximize
 * sustainable completed work: expected task completion, execution probability,
 * and future energy preservation.
 */
export interface DailyCapacityModel {
  dateKey: DateKey;

  /** Raw free minutes after commitments. */
  availableMinutes: number;

  /** Quality-weighted free minutes (peak hours count more). */
  effectiveAvailableMinutes: number;

  /** Minutes already consumed by fixed commitments. */
  commitmentLoadMinutes: number;

  /** Commitment minutes as a fraction of the working span. */
  commitmentLoadRatio: number;

  /** Sustainable deep-work budget for the day. */
  deepWorkCapacityMinutes: number;

  /** Sustainable admin / light-work budget for the day. */
  adminCapacityMinutes: number;

  /** Recovery time the day needs to stay sustainable (breaks, lunch, resets). */
  recoveryRequirementMinutes: number;

  /** Target productive workload — schedule until this is reached. */
  targetWorkloadMinutes: number;

  /** Absolute placement limit before burnout risk. */
  hardCeilingMinutes: number;

  /** Dynamic utilization target (0–1) for this day type. */
  utilizationTarget: number;

  /** Productive task minutes already placed on the day. */
  currentTaskLoadMinutes: number;

  /** Deep-work minutes already placed. */
  currentDeepWorkMinutes: number;

  /** Admin / light-work minutes already placed. */
  currentAdminMinutes: number;

  /** Recovery minutes already booked. */
  currentRecoveryMinutes: number;

  /** Accumulated cognitive load from placed work (0–100+). */
  cognitiveLoad: number;

  /** Room left before the sustainable target is met. */
  remainingTargetMinutes: number;

  /** Room left before the hard ceiling is hit. */
  remainingCeilingMinutes: number;

  /** Deep-work budget still available. */
  remainingDeepCapacityMinutes: number;

  /** Admin-work budget still available. */
  remainingAdminCapacityMinutes: number;

  /**
   * Legacy alias — same as remainingTargetMinutes adjusted for cognitive load.
   * Kept so existing optimizer passes keep working during migration.
   */
  remainingCapacity: number;

  /** Estimated probability of completing the planned workload (0–1). */
  executionProbability: number;

  /** How much energy is preserved for future days (0–1, higher is better). */
  energyPreservationScore: number;

  /** Peak-quality minutes available for deep work (stable across load updates). */
  peakDeepWorkMinutes?: number;

  /** @deprecated Use targetWorkloadMinutes */
  sustainableFocusCapacity: number;

  /** @deprecated Use hardCeilingMinutes */
  hardCeiling: number;

  /** @deprecated Use effectiveAvailableMinutes */
  effectiveAvailableTime: number;

  /** @deprecated Use availableMinutes */
  availableTime: number;

  /** @deprecated Use commitmentLoadMinutes */
  commitmentMinutes: number;

  /** @deprecated Use currentTaskLoadMinutes */
  plannedMinutes: number;
}
