import type { EnergyLevel } from './common';

/** Learned energy pattern for a day-of-week + time window (from check-ins). */
export interface EnergyProfile {
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  averageEnergy: EnergyLevel;
  sampleSize: number;
}

/** Learned execution performance for a day-of-week + time window (from completions). */
export interface ExecutionWindowProfile {
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  completionRate: number;
  slipRate: number;
  durationAccuracy: number;
  performanceScore: number;
  sampleSize: number;
}

/**
 * User locale and energy preferences gathered at input time.
 */
export interface ExecutionPreferences {
  /** IANA timezone identifier. */
  timezone: string;

  /** BCP-47 locale string (e.g. `'en-US'`). */
  locale?: string;

  /** Clock display preference. */
  timeFormat?: '12h' | '24h';

  /** Peak energy windows as time strings (e.g. `['09:00-12:00']`). */
  peakHourRanges: string[];

  /** Current self-reported or inferred energy level. */
  energyLevel?: EnergyLevel;

  /** Historical energy profiles (day + time window) when available. */
  energyProfiles?: EnergyProfile[];

  /** Learned execution performance by day + time window. */
  executionWindowProfiles?: ExecutionWindowProfile[];
}
