import type { DateKey, EnergyLevel, ExecutionTaskStatus } from './common';
import type { DurationConfidence, DurationSourceType } from './DurationMeta';

/**
 * A task normalized for scheduling inside the Execution Engine.
 *
 * `ExecutionTask` is the canonical representation after adapters transform
 * Firestore / app task documents. It contains only fields the pipeline
 * needs for slot placement, scoring, and backlog decisions.
 *
 * @example
 * ```ts
 * const task: ExecutionTask = {
 *   id: 'task_abc',
 *   title: 'Write project proposal',
 *   estimatedMinutes: 90,
 *   priority: 4,
 *   projectId: 'proj_xyz',
 *   energy: 'high',
 *   dueDate: '2026-08-10',
 *   status: 'pending',
 * };
 * ```
 */
export interface ExecutionTask {
  /** Stable unique identifier (Firestore document ID or UUID). */
  id: string;

  /** Human-readable task title shown in timeline outputs. */
  title: string;

  /** Estimated effort in minutes used for slot sizing (midpoint of estimate range). */
  estimatedMinutes: number;

  /** Lower bound of heuristic estimate range. Omitted for legacy tasks. */
  estimatedMinMinutes?: number;

  /** Upper bound of heuristic estimate range. */
  estimatedMaxMinutes?: number;

  /** Explainability lines from the duration estimator. */
  durationReasoning?: string[];

  /**
   * How the duration was determined: USER, HEURISTIC, DEFAULT, or HISTORY (future).
   */
  durationSource: DurationSourceType;

  /** How strictly the scheduler should treat `estimatedMinutes`. */
  durationConfidence: DurationConfidence;

  /** User-assigned priority on a 1 (lowest) – 5 (highest) scale. */
  priority: number;

  /** Owning project ID, or `null` for inbox / unscoped tasks. */
  projectId: string | null;

  /** Expected cognitive demand — used for energy-fit scoring. */
  energy: EnergyLevel;

  /** Optional due date (`YYYY-MM-DD`). `null` means no explicit deadline. */
  dueDate: DateKey | null;

  /** Current schedulability / execution state. */
  status: ExecutionTaskStatus;

  /**
   * Composite urgency signal (0–100), typically adapter-normalized from the
   * legacy Priority Engine. Higher values increase deadline pressure in scoring.
   */
  urgencyScore?: number;

  /**
   * Cognitive load estimate (0–100). High-load tasks should not be stacked
   * consecutively without breaks or buffers.
   */
  cognitiveLoadScore?: number;

  /**
   * Procrastination risk (0–100). May influence placement earlier in the day
   * or pairing with easier tasks.
   */
  procrastinationScore?: number;

  /**
   * When `status === 'deferred'`, explains why the task landed in backlog
   * (e.g. `'weekly_cap_exceeded'`, `'no_available_slot'`).
   */
  backlogReason?: string | null;

  /** Optional labels for batching / filtering strategies. */
  tags?: string[];

  /** ISO-8601 creation timestamp (audit / stability heuristics). */
  createdAt?: string;

  /** ISO-8601 last update timestamp. */
  updatedAt?: string;

  /**
   * Explicit task dependency IDs (must complete before this task).
   * Validated by the dependency integrity pass.
   */
  dependsOn?: string[];

  /**
   * When `true`, the task cannot be scheduled yet (sequential project
   * order or unmet dependency). Task remains in the context.
   */
  isBlocked?: boolean;

  /** Task ID blocking this one, when `isBlocked === true`. */
  blockedByTaskId?: string | null;

  /** Display title of the blocking task. */
  blockedByTitle?: string | null;

  /** Human-readable reason the task is blocked. */
  blockedReason?: string | null;

  /**
   * @deprecated All tasks receive an estimated duration at normalization time.
   * Kept for backward compatibility with legacy UI checks.
   */
  needsDuration?: boolean;

  /** Hard constraint — cannot schedule before this date. */
  earliestStartDate?: DateKey | null;

  /** Hard constraint — must finish by end of this date. */
  latestFinishDate?: DateKey | null;

  /** Hard constraint — on scheduled day, not before this time (minutes since midnight). */
  earliestStartMinutes?: number | null;

  /** Hard constraint — on scheduled day, must end by this time. */
  latestFinishMinutes?: number | null;

  /** Persisted estimate at schedule/completion time — not used by the scheduler. */
  estimateSource?: string;

  /** Persisted confidence for the stored estimate. */
  estimateConfidence?: DurationConfidence;

  /** Actual minutes worked when completed; null if never started. */
  actualDuration?: number | null;

  /** ISO scheduled window from the latest timeline snapshot. */
  scheduledStart?: string | null;
  scheduledEnd?: string | null;

  /** ISO timestamps for actual execution window. */
  actualStart?: string | null;
  actualEnd?: string | null;
  completedAt?: string | null;

  /** Stored analytics: actualDuration - estimatedDuration. */
  estimationErrorMinutes?: number | null;
}
