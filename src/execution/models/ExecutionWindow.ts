import type { DateKey, MinutesSinceMidnight } from './common';

/**
 * Per-day execution window derived from sleep commitments and buffer settings.
 *
 * When no sleep commitment exists for a day, consumers fall back to
 * {@link ExecutionConstraints.workingHours}.
 */
export interface ExecutionWindow {
  dateKey: DateKey;

  /** Minutes since midnight when the user wakes (end of morning sleep segment). */
  wakeTime: MinutesSinceMidnight;

  /** Configured morning activation buffer in minutes (0 = none). */
  morningActivationBufferMinutes: number;

  /** End of the protected morning buffer (first schedulable minute when enabled). */
  morningBufferEnd: MinutesSinceMidnight;

  /** First minute focus work may be placed. */
  executionStarts: MinutesSinceMidnight;

  /** Start of the protected wind-down period. */
  windDownStart: MinutesSinceMidnight;

  /** Minutes since midnight when sleep begins (evening segment start). */
  sleepStart: MinutesSinceMidnight;

  /** Calendar visible range start (typically wakeTime). */
  visibleStart: MinutesSinceMidnight;

  /** Calendar visible range end (sleep start — wind-down and sleep blocks stay on grid). */
  visibleEnd: MinutesSinceMidnight;

  /** Whether a sleep commitment was found for this day. */
  hasSleep: boolean;
}
