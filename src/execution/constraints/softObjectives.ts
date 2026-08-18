import type { DateKey, MinutesSinceMidnight } from '../models/common';

/**
 * Soft optimization objective — maximized through EES, never invalidates a schedule.
 */
export interface SoftObjectiveDefinition {
  key: string;
  label: string;
  eesKeys: string[];
  description: string;
}

/**
 * Optional task time-window fields (hard constraints when set).
 */
export interface TaskTimeWindow {
  earliestStartDate?: DateKey | null;
  latestFinishDate?: DateKey | null;
  earliestStartMinutes?: MinutesSinceMidnight | null;
  latestFinishMinutes?: MinutesSinceMidnight | null;
}
