/**
 * User-configurable scheduling settings gathered at input time.
 * Mapped into {@link ExecutionConstraints} during context building.
 */
export interface ExecutionSettings {
  /** Weekly scheduling target in minutes. */
  weeklyTargetMinutes: number;

  /** Working day start time (`HH:mm`). */
  workingHoursStart: string;

  /** Working day end time (`HH:mm`). */
  workingHoursEnd: string;

  /** Minimum gap between flexible blocks. */
  bufferMinutes: number;

  /** Optional per-day ceiling in minutes. */
  dailyMaxMinutes?: number;

  /** Whether to preserve prior stable block allocations. */
  preserveStableBlocks: boolean;

  /** Minutes of protected time after wake before focus work (0, 15, 30, 45, or 60). */
  morningBufferMinutes?: number;

  /** Alias for {@link morningBufferMinutes}. */
  morningActivationBufferMinutes?: number;

  /** Minutes of protected wind-down before sleep (default 60). */
  windDownMinutes?: number;

  /** When false, focus work may start immediately at wake. */
  enableMorningBuffer?: boolean;

  /** When false, scheduling may continue until sleep begins. */
  enableWindDown?: boolean;

  /** How aggressively to use available capacity (BEAST | PRODUCTIVE | LAX). */
  executionIntensity?: 'BEAST' | 'PRODUCTIVE' | 'LAX';
}
