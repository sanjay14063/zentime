/**
 * A project grouping tasks for batching and sequential execution rules.
 */
export interface ExecutionProject {
  /** Stable unique identifier. */
  id: string;

  /** Display name. */
  name: string;

  /**
   * How tasks within this project may be executed.
   * `sequential` blocks later tasks until earlier ones complete.
   */
  executionMode: 'independent' | 'sequential';

  /** Ordered or unordered list of member task IDs. */
  taskIds: string[];

  /** Project-level priority signal for scheduling. */
  priority?: 'low' | 'medium' | 'high';

  /** Optional project deadline (ISO date or YYYY-MM-DD). */
  deadline?: string | null;

  /** Weekly effort target in minutes — soft scheduling signal. */
  weeklyTimeTargetMinutes?: number | null;

  /** Preferred working windows — soft scheduling preferences. */
  preferredWorkingTimes?: Array<{
    dayOfWeek: number;
    startMinutes: number;
    endMinutes: number;
  }> | null;

  /** How aggressively to prioritize as deadline approaches. */
  schedulingPreference?: 'flexible' | 'deadline-focused';

  /** Whether the project is archived from active views. */
  archived?: boolean;

  /** Optional visual identity color (hex). Not used by the scheduler. */
  color?: string | null;
}
